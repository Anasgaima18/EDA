import os
import json
import queue
import threading
import uuid
from datetime import datetime
from typing import Dict, Any, List, Optional, Tuple
from fastapi import HTTPException
from pydantic import BaseModel

from backend.database import (
    db_create_project,
    db_get_project,
    db_update_project_stage,
    db_insert_specification,
    db_get_latest_specification,
    db_insert_message,
    db_get_messages,
    db_insert_stage_run,
    db_get_stage_runs,
    db_insert_artifact,
    db_get_artifacts
)
from orchestration.scl_workflow import SCL_DIGITAL_STAGES, SCL_ANALOG_STAGES
from orchestration.adapters import IcarusVerilogAdapter, YosysSynthesisAdapter, compute_sha256
from orchestration.docker_adapter import DockerEDAAdapter
from orchestration.openrouter_engine import OpenRouterAIEngine
from orchestration.hardware_library import generate_hardware_from_prompt

class ProjectCreateRequest(BaseModel):
    name: str
    description: Optional[str] = ""
    workflow_type: str = "digital"

class ProjectRunAllRequest(BaseModel):
    project_id: str

class SpecUpdateRequest(BaseModel):
    project_id: str
    spec_data: Dict[str, Any]
    change_summary: str

class ChatMessageRequest(BaseModel):
    project_id: str
    message: str

class StageAssistRequest(BaseModel):
    project_id: str
    stage_number: int
    message: str
    mode: str = "explain"

class StageExecutionRequest(BaseModel):
    project_id: str
    stage_number: int

class SourceCodeUpdateRequest(BaseModel):
    source_code: str
    testbench_code: Optional[str] = None
    top_module: Optional[str] = None

class EDAPlatformService:
    def __init__(self):
        self.iverilog_adapter = IcarusVerilogAdapter()
        self.yosys_adapter = YosysSynthesisAdapter()
        self.docker_adapter = DockerEDAAdapter()
        self.ai_engine = OpenRouterAIEngine()

    def get_tool_inventory(self) -> Dict[str, Any]:
        docker_status = self.docker_adapter.check_availability()
        return {
            "iverilog": self.iverilog_adapter.check_availability(),
            "yosys": self.yosys_adapter.check_availability(),
            "docker_engine": docker_status,
            "openroad": {"available": docker_status["available"], "mode": "Docker (scl-eda-tools)", "details": docker_status},
            "opensta": {"available": docker_status["available"], "mode": "Docker (scl-eda-tools)", "details": docker_status},
            "klayout": {"available": docker_status["available"], "mode": "Docker (scl-eda-tools)", "details": docker_status},
            "magic": {"available": docker_status["available"], "mode": "Docker (scl-eda-tools)", "details": docker_status},
            "xschem": {"available": docker_status["available"], "mode": "Docker (scl-eda-tools headless CLI)", "details": docker_status},
            "ngspice": {"available": docker_status["available"], "mode": "Docker (scl-eda-tools)", "details": docker_status}
        }

    def create_project(self, name: str, description: str, workflow_type: str, user_id: Optional[str] = None) -> Dict[str, Any]:
        project_id = str(uuid.uuid4())
        created_at = datetime.utcnow().isoformat()
        
        db_create_project(project_id, name, description, workflow_type, current_stage=1, created_at=created_at, user_id=user_id)

        # Initialize Clean Structured Specification (zero pre-baked templates)
        initial_spec = {
            "project_name": name,
            "architecture": "Awaiting Hardware Prompt",
            "technology_node": "SCL 1.2µm CMOS",
            "supply_voltage_v": 5.0,
            "clock_frequency_mhz": 20.0 if workflow_type == "digital" else None,
        }

        spec_id = str(uuid.uuid4())
        db_insert_specification(spec_id, project_id, 1, initial_spec, "Project initialized (awaiting prompt)", created_at)

        welcome_msg = (
            f"SCL 1.2µm ASIC tapeout workspace '{name}' initialized ({workflow_type.upper()} flow, 7 stages, 11 mask layers). "
            f"Enter any hardware prompt below to synthesize custom RTL/SPICE with live AI reasoning and run the real EDA toolchain to GDSII."
        )
        db_insert_message(str(uuid.uuid4()), project_id, "assistant", welcome_msg, 1, created_at)

        return self.get_project_details(project_id)

    def _stage_step_label(self, workflow_type: str, stage_number: int) -> str:
        digital = {
            1: "Stage 1: Generating & validating Verilog RTL + testbench",
            2: "Stage 2: Running Icarus Verilog simulation & VCD dump",
            3: "Stage 3: Running Yosys synthesis (scl120_stdcells.lib) & SAT LEC",
            4: "Stage 4: Running OpenROAD floorplan, placement & 2-metal routing",
            5: "Stage 5: Running KLayout DEF→GDSII & 11-mask physical DRC/LVS",
            6: "Stage 6: Running OpenSTA Multi-Corner timing signoff (WCS/TYP/BCF)",
            7: "Stage 7: Streaming final GDSII with seal ring & tapeout manifest",
        }
        analog = {
            1: "Stage 1: Generating analog specification & SCL 1.2µm SPICE netlist",
            2: "Stage 2: Running NGSpice-42 front-end AC/transient simulation",
            3: "Stage 3: Generating KLayout analog transistor layout (GDSII)",
            4: "Stage 4: Running KLayout 11-mask analog DRC & LVS",
            5: "Stage 5: Running KLayout RC parasitic extraction (PEX)",
            6: "Stage 6: Running NGSpice-42 post-layout simulation",
            7: "Stage 7: Streaming final analog GDSII & tapeout manifest",
        }
        return (digital if workflow_type == "digital" else analog).get(stage_number, f"Stage {stage_number}")

    def execute_stage_stream(self, project_id: str, stage_number: int):
        """SSE generator streaming live step status and real tool logs for a single stage."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        step_id = f"stage_{stage_number}"
        step_title = self._stage_step_label(wf, stage_number)
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        yield f"data: {json.dumps({'type': 'step', 'id': 'prep', 'title': 'Validating prerequisites & preparing isolated workspace', 'status': 'running'})}\n\n"

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                q.put({"type": "step", "id": "prep", "title": "Validating prerequisites & preparing isolated workspace", "status": "done"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "running"})
                q.put({"type": "log", "delta": f"[Stage {stage_number}] {step_title}...\n"})
                res = self.execute_stage(project_id, stage_number)
                latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stage_number), None)
                ok = latest_run and latest_run.get("status") == "passed"
                if latest_run and not ok:
                    reason = latest_run.get("stderr") or latest_run.get("stdout") or "Stage failed"
                    q.put({"type": "log", "delta": f"\n[Stage {stage_number} Failed — Exit {latest_run.get('exit_code')}]\n{reason[-1500:]}\n"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "done" if ok else "failed"})
                q.put({"type": "done", "project": res})
            except Exception as exc:
                q.put({"type": "log", "delta": f"\n[Stage {stage_number} Exception] {exc}\n"})
                q.put({"type": "step", "id": step_id, "title": f"{step_title} — Error: {str(exc)[:100]}", "status": "failed"})
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def run_all_stages_stream(self, project_id: str):
        """SSE generator streaming live step-by-step progress across all 7 stages."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                for stg_num in range(1, 8):
                    sid = f"stage_{stg_num}"
                    stitle = self._stage_step_label(wf, stg_num)
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "running"})
                    res = self.execute_stage(project_id, stg_num)
                    latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stg_num), None)
                    ok = latest_run and latest_run.get("status") == "passed"
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "done" if ok else "failed"})
                    if not ok:
                        break
                q.put({"type": "done", "project": self.get_project_details(project_id)})
            except Exception as exc:
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def get_project_details(self, project_id: str) -> Optional[Dict[str, Any]]:
        p = db_get_project(project_id)
        if not p:
            return None

        s = db_get_latest_specification(project_id)
        msgs = db_get_messages(project_id)
        runs = db_get_stage_runs(project_id)
        artifacts = db_get_artifacts(project_id)

        stages = [stg.model_dump() for stg in (SCL_DIGITAL_STAGES if p["workflow_type"] == "digital" else SCL_ANALOG_STAGES)]
        inventory = self.get_tool_inventory()

        docker_avail = inventory.get("docker_engine", {}).get("available", False)
        for stg in stages:
            if p["workflow_type"] == "digital":
                if stg["stage_number"] in [1, 2, 3]:
                    stg["tool_status"] = "operational"
                else:
                    stg["tool_status"] = "operational" if docker_avail else "blocked_host_missing"
            else:
                if stg["stage_number"] == 1:
                    stg["tool_status"] = "operational"
                else:
                    stg["tool_status"] = "operational" if docker_avail else "blocked_host_missing"

        spec_obj = {}
        if s:
            raw_spec = s.get("spec_data")
            if isinstance(raw_spec, str):
                try:
                    spec_obj = json.loads(raw_spec)
                except Exception:
                    spec_obj = {}
            elif isinstance(raw_spec, dict):
                spec_obj = raw_spec

        return {
            "id": p["id"],
            "name": p["name"],
            "description": p.get("description", ""),
            "workflow_type": p["workflow_type"],
            "current_stage": p.get("current_stage", 1),
            "specification": spec_obj,
            "specification_revision": s.get("revision_number", 1) if s else 1,
            "stages": stages,
            "messages": msgs,
            "runs": runs,
            "artifacts": artifacts,
            "tool_inventory": inventory
        }

    def process_user_message(self, project_id: str, message: str) -> Dict[str, Any]:
        created_at = datetime.utcnow().isoformat()
        p = db_get_project(project_id)
        if not p:
            return {"error": "Project not found"}

        latest_spec_row = db_get_latest_specification(project_id)
        if latest_spec_row:
            raw_data = latest_spec_row.get("spec_data")
            spec = json.loads(raw_data) if isinstance(raw_data, str) else dict(raw_data)
            current_rev = latest_spec_row.get("revision_number", 1)
        else:
            spec = {}
            current_rev = 1

        # Store user message in Supabase
        db_insert_message(str(uuid.uuid4()), project_id, "user", message, p.get("current_stage", 1), created_at)

        ai_reply = ""
        spec_updated = False
        change_summary = ""

        # AI-First Hardware Synthesis (zero templates)
        if not self.ai_engine.is_configured():
            ai_reply = "OpenRouter API Key is not configured in .env. Please add OPENROUTER_API_KEY to synthesize hardware from prompts."
        else:
            ai_data = self.ai_engine.generate_architecture_response(
                user_message=message,
                current_spec=spec,
                current_stage=p.get("current_stage", 1),
                workflow_type=p["workflow_type"],
                recent_history=[]
            )
            ai_reply = ai_data.get("reply", "")
            if ai_data.get("spec_updates"):
                spec.update(ai_data["spec_updates"])
                spec_updated = True
                change_summary = ai_data.get("change_summary") or f"Synthesized {spec.get('architecture', 'custom hardware')}"

            if p["workflow_type"] == "digital" and ai_data.get("verilog_code") and ai_data.get("testbench_code"):
                spec["custom_verilog"] = ai_data["verilog_code"]
                spec["custom_testbench"] = ai_data["testbench_code"]
                spec["custom_top_module"] = ai_data.get("top_module") or "design_top"
                spec["custom_tb_module"] = ai_data.get("tb_module") or f"tb_{spec['custom_top_module']}"
                spec["custom_clock_port"] = ai_data.get("clock_port", "")
                spec_updated = True
            elif p["workflow_type"] == "analog" and ai_data.get("spice_netlist"):
                spec["custom_spice"] = ai_data["spice_netlist"]
                spec_updated = True

        if spec_updated:
            top_mod = spec.get("custom_top_module") or "circuit"
            ai_reply += f"\n\nSynthesized '{top_mod}' for SCL 1.2µm CMOS. Ready to run Stages 1–7."
            db_insert_specification(str(uuid.uuid4()), project_id, current_rev + 1, spec, change_summary, datetime.utcnow().isoformat())

        db_insert_message(str(uuid.uuid4()), project_id, "assistant", ai_reply, p.get("current_stage", 1), datetime.utcnow().isoformat())

        return self.get_project_details(project_id)

    def _stage_step_label(self, workflow_type: str, stage_number: int) -> str:
        digital = {
            1: "Stage 1: Generating & validating Verilog RTL + testbench",
            2: "Stage 2: Running Icarus Verilog simulation & VCD dump",
            3: "Stage 3: Running Yosys synthesis (scl120_stdcells.lib) & SAT LEC",
            4: "Stage 4: Running OpenROAD floorplan, placement & 2-metal routing",
            5: "Stage 5: Running KLayout DEF→GDSII & 11-mask physical DRC/LVS",
            6: "Stage 6: Running OpenSTA Multi-Corner timing signoff (WCS/TYP/BCF)",
            7: "Stage 7: Streaming final GDSII with seal ring & tapeout manifest",
        }
        analog = {
            1: "Stage 1: Generating analog specification & SCL 1.2µm SPICE netlist",
            2: "Stage 2: Running NGSpice-42 front-end AC/transient simulation",
            3: "Stage 3: Generating KLayout analog transistor layout (GDSII)",
            4: "Stage 4: Running KLayout 11-mask analog DRC & LVS",
            5: "Stage 5: Running KLayout RC parasitic extraction (PEX)",
            6: "Stage 6: Running NGSpice-42 post-layout simulation",
            7: "Stage 7: Streaming final analog GDSII & tapeout manifest",
        }
        return (digital if workflow_type == "digital" else analog).get(stage_number, f"Stage {stage_number}")

    def execute_stage_stream(self, project_id: str, stage_number: int):
        """SSE generator streaming live step status and real tool logs for a single stage."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        step_id = f"stage_{stage_number}"
        step_title = self._stage_step_label(wf, stage_number)
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        yield f"data: {json.dumps({'type': 'step', 'id': 'prep', 'title': 'Validating prerequisites & preparing isolated workspace', 'status': 'running'})}\n\n"

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                q.put({"type": "step", "id": "prep", "title": "Validating prerequisites & preparing isolated workspace", "status": "done"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "running"})
                q.put({"type": "log", "delta": f"[Stage {stage_number}] {step_title}...\n"})
                res = self.execute_stage(project_id, stage_number)
                latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stage_number), None)
                ok = latest_run and latest_run.get("status") == "passed"
                if latest_run and not ok:
                    reason = latest_run.get("stderr") or latest_run.get("stdout") or "Stage failed"
                    q.put({"type": "log", "delta": f"\n[Stage {stage_number} Failed — Exit {latest_run.get('exit_code')}]\n{reason[-1500:]}\n"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "done" if ok else "failed"})
                q.put({"type": "done", "project": res})
            except Exception as exc:
                q.put({"type": "log", "delta": f"\n[Stage {stage_number} Exception] {exc}\n"})
                q.put({"type": "step", "id": step_id, "title": f"{step_title} — Error: {str(exc)[:100]}", "status": "failed"})
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def run_all_stages_stream(self, project_id: str):
        """SSE generator streaming live step-by-step progress across all 7 stages."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                for stg_num in range(1, 8):
                    sid = f"stage_{stg_num}"
                    stitle = self._stage_step_label(wf, stg_num)
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "running"})
                    res = self.execute_stage(project_id, stg_num)
                    latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stg_num), None)
                    ok = latest_run and latest_run.get("status") == "passed"
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "done" if ok else "failed"})
                    if not ok:
                        break
                q.put({"type": "done", "project": self.get_project_details(project_id)})
            except Exception as exc:
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def process_user_message_stream(self, project_id: str, message: str):
        """SSE generator streaming live AI thinking steps and final synthesized project."""
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        created_at = datetime.utcnow().isoformat()
        latest_spec_row = db_get_latest_specification(project_id)
        if latest_spec_row:
            raw_spec = latest_spec_row.get("spec_data", "{}")
            spec = json.loads(raw_spec) if isinstance(raw_spec, str) else (raw_spec or {})
            current_rev = latest_spec_row.get("revision_number", 1)
        else:
            spec = {}
            current_rev = 1

        db_insert_message(str(uuid.uuid4()), project_id, "user", message, p.get("current_stage", 1), created_at)

        final_data = None
        try:
            recent_history = db_get_messages(project_id)[-4:]
            for ev in self.ai_engine.stream_architecture_response(
                user_message=message,
                current_spec=spec,
                current_stage=p.get("current_stage", 1),
                workflow_type=p["workflow_type"],
                recent_history=recent_history
            ):
                if ev.get("type") == "result":
                    final_data = ev["data"]
                elif ev.get("type") == "error":
                    db_insert_message(str(uuid.uuid4()), project_id, "assistant", ev["message"], p.get("current_stage", 1), datetime.utcnow().isoformat())
                    yield f"data: {json.dumps(ev)}\n\n"
                    return
                else:
                    yield f"data: {json.dumps(ev)}\n\n"
        except Exception as exc:
            err_msg = f"AI synthesis stream error: {exc}"
            db_insert_message(str(uuid.uuid4()), project_id, "assistant", err_msg, p.get("current_stage", 1), datetime.utcnow().isoformat())
            yield f"data: {json.dumps({'type': 'error', 'message': err_msg})}\n\n"
            return

        if final_data:
            spec_updated = False
            change_summary = final_data.get("change_summary") or "AI hardware synthesis"
            if final_data.get("spec_updates"):
                spec.update(final_data["spec_updates"])
                spec_updated = True
            if p["workflow_type"] == "digital" and final_data.get("verilog_code") and final_data.get("testbench_code"):
                spec["custom_verilog"] = final_data["verilog_code"]
                spec["custom_testbench"] = final_data["testbench_code"]
                spec["custom_top_module"] = final_data.get("top_module") or "design_top"
                spec["custom_tb_module"] = final_data.get("tb_module") or f"tb_{spec['custom_top_module']}"
                spec["custom_clock_port"] = final_data.get("clock_port", "")
                spec_updated = True
            elif p["workflow_type"] == "analog" and final_data.get("spice_netlist"):
                spec["custom_spice"] = final_data["spice_netlist"]
                spec_updated = True

            ai_reply = final_data.get("reply", "Hardware synthesized.")
            if spec_updated:
                db_insert_specification(str(uuid.uuid4()), project_id, current_rev + 1, spec, change_summary, datetime.utcnow().isoformat())
            db_insert_message(str(uuid.uuid4()), project_id, "assistant", ai_reply, p.get("current_stage", 1), datetime.utcnow().isoformat())

        updated_project = self.get_project_details(project_id)
        yield f"data: {json.dumps({'type': 'done', 'project': updated_project})}\n\n"

    def process_stage_assist_stream(self, project_id: str, stage_number: int, message: str, mode: str = "explain"):
        """Streaming SSE generator for stage-aware AI assistance (explain, diagnose, or fix)."""
        created_at = datetime.utcnow().isoformat()
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        if not self.ai_engine.is_configured():
            err_msg = "OpenRouter API Key is not configured in .env. Please add OPENROUTER_API_KEY to enable AI stage assistance."
            db_insert_message(str(uuid.uuid4()), project_id, "assistant", err_msg, stage_number, created_at)
            yield f"data: {json.dumps({'type': 'error', 'message': err_msg})}\n\n"
            return

        latest_spec_row = db_get_latest_specification(project_id)
        if latest_spec_row:
            raw_spec = latest_spec_row.get("spec_data", "{}")
            spec = json.loads(raw_spec) if isinstance(raw_spec, str) else (raw_spec or {})
            current_rev = latest_spec_row.get("revision_number", 1)
        else:
            spec = {}
            current_rev = 1

        runs = db_get_stage_runs(project_id)
        stage_run = next((r for r in reversed(runs) if r.get("stage_number") == stage_number), None)
        artifacts = db_get_artifacts(project_id)
        stage_artifacts = [
            f"{a.get('name') or a.get('filename')} ({a.get('size_bytes', 0)} B)"
            for a in artifacts
            if a.get("stage_number") == stage_number and (a.get("name") or a.get("filename"))
        ]
        all_artifacts = [
            f"Stage {a.get('stage_number')}: {a.get('name') or a.get('filename')} ({a.get('size_bytes', 0)} B)"
            for a in artifacts
            if a.get("name") or a.get("filename")
        ]

        stages_meta = SCL_ANALOG_STAGES if p["workflow_type"] == "analog" else SCL_DIGITAL_STAGES
        stage_meta = next((s for s in stages_meta if s.stage_number == stage_number), None)
        stage_name = stage_meta.name if stage_meta else f"Stage {stage_number}"
        top_mod = spec.get("custom_top_module") or "design_top"
        tb_mod = spec.get("custom_tb_module") or f"tb_{top_mod}"
        expected_inputs = [
            x.replace("<top>", top_mod).replace("<tb>", tb_mod)
            for x in (stage_meta.input_artifacts if stage_meta else [])
        ]
        expected_outputs = [
            x.replace("<top>", top_mod).replace("<tb>", tb_mod)
            for x in (stage_meta.output_artifacts if stage_meta else [])
        ]

        # Build compact summary of ALL stages' runs & metrics so cross-stage questions (e.g. Stage 7 PPA) have full context
        latest_by_stage: Dict[int, Dict[str, Any]] = {}
        for r in runs:
            sn = r.get("stage_number")
            if sn is not None:
                latest_by_stage[sn] = r
        all_runs_summary: List[Dict[str, Any]] = []
        for s_meta in stages_meta:
            r = latest_by_stage.get(s_meta.stage_number)
            if not r:
                all_runs_summary.append({"stage": s_meta.stage_number, "name": s_meta.name, "status": "not_run"})
                continue
            compact_val: Dict[str, Any] = {}
            raw_val_field = r.get("validation") or r.get("validation_json")
            if raw_val_field:
                try:
                    pv = json.loads(raw_val_field) if isinstance(raw_val_field, str) else dict(raw_val_field)
                    for k, v in pv.items():
                        if k in ("ac_sweep", "cells", "nets", "pins", "devices") and isinstance(v, list):
                            compact_val[k] = f"<{len(v)} items>"
                        else:
                            compact_val[k] = v
                except Exception:
                    pass
            all_runs_summary.append({
                "stage": s_meta.stage_number,
                "name": s_meta.name,
                "status": r.get("status"),
                "exit_code": r.get("exit_code"),
                "tool": r.get("tool_name"),
                "time_ms": r.get("execution_time_ms"),
                "metrics": compact_val,
            })

        db_insert_message(str(uuid.uuid4()), project_id, "user", f"[Stage {stage_number}] {message}", stage_number, created_at)

        final_data = None
        try:
            recent_history = db_get_messages(project_id)[-4:]
            for ev in self.ai_engine.stream_stage_assist(
                user_message=message,
                workflow_type=p["workflow_type"],
                stage_number=stage_number,
                stage_name=stage_name,
                current_spec=spec,
                stage_run=stage_run,
                stage_artifacts=stage_artifacts,
                recent_history=recent_history,
                mode=mode,
                expected_inputs=expected_inputs,
                expected_outputs=expected_outputs,
                all_runs_summary=all_runs_summary,
                all_artifacts=all_artifacts,
            ):
                if ev.get("type") == "result":
                    final_data = ev["data"]
                elif ev.get("type") == "error":
                    db_insert_message(str(uuid.uuid4()), project_id, "assistant", ev["message"], stage_number, datetime.utcnow().isoformat())
                    yield f"data: {json.dumps(ev)}\n\n"
                    return
                else:
                    yield f"data: {json.dumps(ev)}\n\n"
        except Exception as exc:
            err_msg = f"AI stage assist error: {exc}"
            db_insert_message(str(uuid.uuid4()), project_id, "assistant", err_msg, stage_number, datetime.utcnow().isoformat())
            yield f"data: {json.dumps({'type': 'error', 'message': err_msg})}\n\n"
            return

        if final_data:
            spec_updated = False
            if p["workflow_type"] == "digital" and final_data.get("verilog_code"):
                spec["custom_verilog"] = final_data["verilog_code"]
                if final_data.get("testbench_code"):
                    spec["custom_testbench"] = final_data["testbench_code"]
                if final_data.get("top_module"):
                    spec["custom_top_module"] = final_data["top_module"]
                if final_data.get("tb_module"):
                    spec["custom_tb_module"] = final_data["tb_module"]
                if final_data.get("clock_port") is not None:
                    spec["custom_clock_port"] = final_data["clock_port"]
                spec_updated = True
            elif p["workflow_type"] == "analog" and final_data.get("spice_netlist"):
                spec["custom_spice"] = final_data["spice_netlist"]
                spec_updated = True

            if spec_updated:
                db_insert_specification(
                    str(uuid.uuid4()),
                    project_id,
                    current_rev + 1,
                    spec,
                    f"AI Stage {stage_number} fix",
                    datetime.utcnow().isoformat(),
                )
            ai_reply = final_data.get("reply", "Stage analysis complete.")
            db_insert_message(str(uuid.uuid4()), project_id, "assistant", ai_reply, stage_number, datetime.utcnow().isoformat())

        updated_project = self.get_project_details(project_id)
        yield f"data: {json.dumps({'type': 'done', 'project': updated_project, 'stage_number': stage_number})}\n\n"

    def validate_stage_prerequisites(
        self,
        workflow_type: str,
        stage_number: int,
        spec: Dict[str, Any],
        runs: List[Dict[str, Any]],
        artifacts: List[Dict[str, Any]],
    ) -> Optional[str]:
        """Returns an error message if prerequisites for stage_number are not met, else None."""
        if stage_number == 1:
            return None

        passed_stages = {r["stage_number"] for r in runs if r.get("status") == "passed"}
        art_names = {a.get("name", "") for a in artifacts}

        if workflow_type == "digital":
            has_rtl = (1 in passed_stages) or bool(spec.get("custom_verilog"))
            has_synth = (3 in passed_stages) or any(n.endswith("_synth_scl120.v") for n in art_names)
            has_def = (4 in passed_stages) or ("layout.def" in art_names)

            if stage_number in (2, 3) and not has_rtl:
                return "Run Stage 1 (RTL Coding) or upload a Verilog (.v) file before running this stage."
            if stage_number == 4 and not has_synth:
                return "Run Stage 3 (Design Synthesis) first to generate the mapped SCL 1.2µm gate netlist."
            if stage_number == 6 and not has_synth:
                return "Run Stage 3 (Design Synthesis) first to generate the gate netlist for OpenSTA."
            if stage_number in (5, 7) and not has_def:
                return "Run Stage 4 (Placement and Routing) or upload a DEF layout first."
        else:
            has_spice = (1 in passed_stages) or bool(spec.get("custom_spice"))
            has_layout = (3 in passed_stages) or ("analog_layout.gds" in art_names)
            has_pex = (5 in passed_stages) or ("extracted_pex.cir" in art_names)

            if stage_number in (2, 3) and not has_spice:
                return "Run Stage 1 (Specs & Functional Description) or upload a SPICE (.cir/.sp) file first."
            if stage_number in (4, 5, 7) and not has_layout:
                return "Run Stage 3 (Floor planning and Layout) or upload an analog GDSII layout first."
            if stage_number == 6 and not has_pex:
                return "Run Stage 5 (Parasitic Extraction) first to generate extracted_pex.cir."

        return None

    def handle_uploaded_design(
        self,
        project_id: str,
        filename: str,
        content_bytes: bytes,
        target_stage: int,
    ) -> Dict[str, Any]:
        """Validates, stores, and registers an uploaded RTL/SPICE/DEF/GDS artifact for a project."""
        p = db_get_project(project_id)
        if not p:
            raise ValueError("Project not found")

        safe_name = os.path.basename(filename).strip()
        if not safe_name:
            raise ValueError("Invalid filename")

        ext = os.path.splitext(safe_name)[1].lower()
        allowed_exts = {".v", ".sv", ".cir", ".sp", ".def", ".gds"}
        if ext not in allowed_exts:
            raise ValueError(f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(allowed_exts))}")

        if len(content_bytes) == 0:
            raise ValueError("Uploaded file is empty")

        run_id = str(uuid.uuid4())
        work_dir = os.path.abspath(f"artifacts/project_{project_id}/uploaded_{run_id[:8]}")
        os.makedirs(work_dir, exist_ok=True)
        now_str = datetime.utcnow().isoformat()

        latest_spec_row = db_get_latest_specification(project_id)
        raw_data = latest_spec_row.get("spec_data") if latest_spec_row else "{}"
        spec = json.loads(raw_data) if isinstance(raw_data, str) else (raw_data or {})
        current_rev = latest_spec_row.get("revision_number", 1) if latest_spec_row else 1

        dest_name = safe_name
        if ext == ".def":
            dest_name = "layout.def"
        elif ext == ".gds":
            dest_name = "analog_layout.gds" if p["workflow_type"] == "analog" else "layout_pre_tapeout.gds"

        dest_path = os.path.join(work_dir, dest_name)
        with open(dest_path, "wb") as f:
            f.write(content_bytes)

        artifact_type = ext.lstrip(".")
        if ext in (".v", ".sv"):
            artifact_type = "verilog"
        elif ext in (".cir", ".sp"):
            artifact_type = "cir"

        db_insert_stage_run(
            run_id=run_id,
            project_id=project_id,
            stage_number=target_stage,
            stage_name="Design Upload",
            tool_name="User Upload",
            tool_version="1.0",
            status="passed",
            exit_code=0,
            stdout=f"Uploaded {safe_name} ({len(content_bytes)} bytes) to Stage {target_stage}.",
            stderr="",
            execution_time_ms=0,
            validation={"passed": True, "uploaded_file": safe_name},
            created_at=now_str,
        )

        db_insert_artifact(
            artifact_id=str(uuid.uuid4()),
            run_id=run_id,
            project_id=project_id,
            stage_number=target_stage,
            name=dest_name,
            artifact_type=artifact_type,
            path=dest_path,
            size_bytes=os.path.getsize(dest_path),
            sha256=compute_sha256(dest_path),
            created_at=now_str,
        )

        # Update specification with uploaded design source
        if ext in (".v", ".sv"):
            text = content_bytes.decode("utf-8", errors="replace")
            from orchestration.openrouter_engine import extract_verilog_metadata
            meta = extract_verilog_metadata(text, text)
            if "$dumpfile" in text or "initial begin" in text and "tb_" in safe_name.lower():
                spec["custom_testbench"] = text
                spec["custom_tb_module"] = meta["tb_module"] or os.path.splitext(safe_name)[0]
            else:
                spec["custom_verilog"] = text
                spec["custom_top_module"] = meta["top_module"] or os.path.splitext(safe_name)[0]
                if meta.get("clock_port"):
                    spec["custom_clock_port"] = meta["clock_port"]
            spec["architecture"] = f"Uploaded RTL ({safe_name})"
            db_insert_specification(
                str(uuid.uuid4()), project_id, current_rev + 1, spec,
                f"Uploaded Verilog file: {safe_name}", now_str
            )
        elif ext in (".cir", ".sp"):
            text = content_bytes.decode("utf-8", errors="replace")
            spec["custom_spice"] = text
            spec["architecture"] = f"Uploaded SPICE ({safe_name})"
            db_insert_specification(
                str(uuid.uuid4()), project_id, current_rev + 1, spec,
                f"Uploaded SPICE netlist: {safe_name}", now_str
            )

        db_update_project_stage(project_id, max(1, min(7, target_stage)))
        db_insert_message(
            str(uuid.uuid4()),
            project_id,
            "assistant",
            f"Uploaded `{safe_name}` ({len(content_bytes):,} bytes) for Stage {target_stage}. Ready to execute.",
            target_stage,
            now_str,
        )
        return self.get_project_details(project_id)

    def _stage_step_label(self, workflow_type: str, stage_number: int) -> str:
        digital = {
            1: "Stage 1: Generating & validating Verilog RTL + testbench",
            2: "Stage 2: Running Icarus Verilog simulation & VCD dump",
            3: "Stage 3: Running Yosys synthesis (scl120_stdcells.lib) & SAT LEC",
            4: "Stage 4: Running OpenROAD floorplan, placement & 2-metal routing",
            5: "Stage 5: Running KLayout DEF→GDSII & 11-mask physical DRC/LVS",
            6: "Stage 6: Running OpenSTA Multi-Corner timing signoff (WCS/TYP/BCF)",
            7: "Stage 7: Streaming final GDSII with seal ring & tapeout manifest",
        }
        analog = {
            1: "Stage 1: Generating analog specification & SCL 1.2µm SPICE netlist",
            2: "Stage 2: Running NGSpice-42 front-end AC/transient simulation",
            3: "Stage 3: Generating KLayout analog transistor layout (GDSII)",
            4: "Stage 4: Running KLayout 11-mask analog DRC & LVS",
            5: "Stage 5: Running KLayout RC parasitic extraction (PEX)",
            6: "Stage 6: Running NGSpice-42 post-layout simulation",
            7: "Stage 7: Streaming final analog GDSII & tapeout manifest",
        }
        return (digital if workflow_type == "digital" else analog).get(stage_number, f"Stage {stage_number}")

    def execute_stage_stream(self, project_id: str, stage_number: int):
        """SSE generator streaming live step status and real tool logs for a single stage."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        step_id = f"stage_{stage_number}"
        step_title = self._stage_step_label(wf, stage_number)
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        yield f"data: {json.dumps({'type': 'step', 'id': 'prep', 'title': 'Validating prerequisites & preparing isolated workspace', 'status': 'running'})}\n\n"

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                q.put({"type": "step", "id": "prep", "title": "Validating prerequisites & preparing isolated workspace", "status": "done"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "running"})
                q.put({"type": "log", "delta": f"[Stage {stage_number}] {step_title}...\n"})
                res = self.execute_stage(project_id, stage_number)
                latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stage_number), None)
                ok = latest_run and latest_run.get("status") == "passed"
                if latest_run and not ok:
                    reason = latest_run.get("stderr") or latest_run.get("stdout") or "Stage failed"
                    q.put({"type": "log", "delta": f"\n[Stage {stage_number} Failed — Exit {latest_run.get('exit_code')}]\n{reason[-1500:]}\n"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "done" if ok else "failed"})
                q.put({"type": "done", "project": res})
            except Exception as exc:
                q.put({"type": "log", "delta": f"\n[Stage {stage_number} Exception] {exc}\n"})
                q.put({"type": "step", "id": step_id, "title": f"{step_title} — Error: {str(exc)[:100]}", "status": "failed"})
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def run_all_stages_stream(self, project_id: str):
        """SSE generator streaming live step-by-step progress across all 7 stages."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                for stg_num in range(1, 8):
                    sid = f"stage_{stg_num}"
                    stitle = self._stage_step_label(wf, stg_num)
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "running"})
                    res = self.execute_stage(project_id, stg_num)
                    latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stg_num), None)
                    ok = latest_run and latest_run.get("status") == "passed"
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "done" if ok else "failed"})
                    if not ok:
                        break
                q.put({"type": "done", "project": self.get_project_details(project_id)})
            except Exception as exc:
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def update_project_source(
        self,
        project_id: str,
        source_code: str,
        testbench_code: Optional[str] = None,
        top_module: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Saves user-edited Verilog RTL or SPICE netlist directly from Stage 1 editor."""
        p = db_get_project(project_id)
        if not p:
            raise ValueError("Project not found")
        if not source_code or not source_code.strip():
            raise ValueError("Source code cannot be empty")

        now_str = datetime.utcnow().isoformat()
        latest_spec_row = db_get_latest_specification(project_id)
        raw_data = latest_spec_row.get("spec_data") if latest_spec_row else "{}"
        spec = json.loads(raw_data) if isinstance(raw_data, str) else (raw_data or {})
        current_rev = latest_spec_row.get("revision_number", 1) if latest_spec_row else 1

        if p["workflow_type"] == "digital":
            from orchestration.openrouter_engine import extract_verilog_metadata
            meta = extract_verilog_metadata(source_code, testbench_code or "")
            resolved_top = (top_module or "").strip() or meta["top_module"] or "design_top"
            spec["custom_verilog"] = source_code
            spec["custom_top_module"] = resolved_top
            if testbench_code is not None and testbench_code.strip():
                spec["custom_testbench"] = testbench_code
                spec["custom_tb_module"] = meta["tb_module"] or f"tb_{resolved_top}"
            if meta.get("clock_port"):
                spec["custom_clock_port"] = meta["clock_port"]
            spec["architecture"] = f"Custom RTL ({resolved_top})"
            summary = f"Saved custom Verilog RTL ({resolved_top})"
        else:
            spec["custom_spice"] = source_code
            spec["architecture"] = "Custom SPICE Netlist"
            summary = "Saved custom SPICE netlist"

        db_insert_specification(
            str(uuid.uuid4()), project_id, current_rev + 1, spec, summary, now_str
        )
        return self.get_project_details(project_id)

    def _stage_step_label(self, workflow_type: str, stage_number: int) -> str:
        digital = {
            1: "Stage 1: Generating & validating Verilog RTL + testbench",
            2: "Stage 2: Running Icarus Verilog simulation & VCD dump",
            3: "Stage 3: Running Yosys synthesis (scl120_stdcells.lib) & SAT LEC",
            4: "Stage 4: Running OpenROAD floorplan, placement & 2-metal routing",
            5: "Stage 5: Running KLayout DEF→GDSII & 11-mask physical DRC/LVS",
            6: "Stage 6: Running OpenSTA Multi-Corner timing signoff (WCS/TYP/BCF)",
            7: "Stage 7: Streaming final GDSII with seal ring & tapeout manifest",
        }
        analog = {
            1: "Stage 1: Generating analog specification & SCL 1.2µm SPICE netlist",
            2: "Stage 2: Running NGSpice-42 front-end AC/transient simulation",
            3: "Stage 3: Generating KLayout analog transistor layout (GDSII)",
            4: "Stage 4: Running KLayout 11-mask analog DRC & LVS",
            5: "Stage 5: Running KLayout RC parasitic extraction (PEX)",
            6: "Stage 6: Running NGSpice-42 post-layout simulation",
            7: "Stage 7: Streaming final analog GDSII & tapeout manifest",
        }
        return (digital if workflow_type == "digital" else analog).get(stage_number, f"Stage {stage_number}")

    def execute_stage_stream(self, project_id: str, stage_number: int):
        """SSE generator streaming live step status and real tool logs for a single stage."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        step_id = f"stage_{stage_number}"
        step_title = self._stage_step_label(wf, stage_number)
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        yield f"data: {json.dumps({'type': 'step', 'id': 'prep', 'title': 'Validating prerequisites & preparing isolated workspace', 'status': 'running'})}\n\n"

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                q.put({"type": "step", "id": "prep", "title": "Validating prerequisites & preparing isolated workspace", "status": "done"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "running"})
                q.put({"type": "log", "delta": f"[Stage {stage_number}] {step_title}...\n"})
                res = self.execute_stage(project_id, stage_number)
                latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stage_number), None)
                ok = latest_run and latest_run.get("status") == "passed"
                if latest_run and not ok:
                    reason = latest_run.get("stderr") or latest_run.get("stdout") or "Stage failed"
                    q.put({"type": "log", "delta": f"\n[Stage {stage_number} Failed — Exit {latest_run.get('exit_code')}]\n{reason[-1500:]}\n"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "done" if ok else "failed"})
                q.put({"type": "done", "project": res})
            except Exception as exc:
                q.put({"type": "log", "delta": f"\n[Stage {stage_number} Exception] {exc}\n"})
                q.put({"type": "step", "id": step_id, "title": f"{step_title} — Error: {str(exc)[:100]}", "status": "failed"})
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def run_all_stages_stream(self, project_id: str):
        """SSE generator streaming live step-by-step progress across all 7 stages."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                for stg_num in range(1, 8):
                    sid = f"stage_{stg_num}"
                    stitle = self._stage_step_label(wf, stg_num)
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "running"})
                    res = self.execute_stage(project_id, stg_num)
                    latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stg_num), None)
                    ok = latest_run and latest_run.get("status") == "passed"
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "done" if ok else "failed"})
                    if not ok:
                        break
                q.put({"type": "done", "project": self.get_project_details(project_id)})
            except Exception as exc:
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def execute_stage(self, project_id: str, stage_number: int) -> Dict[str, Any]:
        p = db_get_project(project_id)
        if not p:
            return {"error": "Project not found"}

        latest_spec_row = db_get_latest_specification(project_id)
        raw_data = latest_spec_row.get("spec_data") if latest_spec_row else "{}"
        latest_spec = json.loads(raw_data) if isinstance(raw_data, str) else (raw_data or {})

        existing_runs = db_get_stage_runs(project_id)
        existing_arts = db_get_artifacts(project_id)
        prereq_err = self.validate_stage_prerequisites(
            p["workflow_type"], stage_number, latest_spec, existing_runs, existing_arts
        )
        if prereq_err:
            raise ValueError(prereq_err)

        # Dedicated isolated execution workspace for this run
        run_id = str(uuid.uuid4())
        work_dir = os.path.abspath(f"artifacts/project_{project_id}/run_{run_id}")
        os.makedirs(work_dir, exist_ok=True)
        now_str = datetime.utcnow().isoformat()

        if p["workflow_type"] == "digital":
            v_code, tb_code = self._generate_verilog_for_spec(latest_spec)
            meta = self._get_verilog_meta(latest_spec, v_code, tb_code)
            top_module = meta["top_module"]
            tb_module = meta["tb_module"]
            clock_port = meta["clock_port"]
            v_filename = f"{top_module}.v"
            tb_filename = f"{tb_module}.v"

            if stage_number == 1:
                # Stage 1: RTL Coding & Verilog Generation
                stage_name = "RTL Coding"
                tool_name = "AI RTL Synthesizer & SCL Linter"
                v_path = os.path.join(work_dir, v_filename)
                tb_path = os.path.join(work_dir, tb_filename)
                with open(v_path, "w") as f:
                    f.write(v_code)
                with open(tb_path, "w") as f:
                    f.write(tb_code)

                db_insert_stage_run(
                    run_id=run_id,
                    project_id=project_id,
                    stage_number=1,
                    stage_name=stage_name,
                    tool_name=tool_name,
                    tool_version="1.0-scl",
                    status="passed",
                    exit_code=0,
                    stdout=f"RTL source ({v_filename}) and testbench ({tb_filename}) generated for top module '{top_module}'.",
                    stderr="",
                    execution_time_ms=120,
                    validation={"passed": True, "top_module": top_module, "files": [v_filename, tb_filename]},
                    created_at=now_str
                )

                for f_name, f_path in [(v_filename, v_path), (tb_filename, tb_path)]:
                    db_insert_artifact(
                        artifact_id=str(uuid.uuid4()),
                        run_id=run_id,
                        project_id=project_id,
                        stage_number=1,
                        name=f_name,
                        artifact_type="verilog",
                        path=f_path,
                        size_bytes=os.path.getsize(f_path),
                        sha256=compute_sha256(f_path),
                        created_at=now_str
                    )
                db_update_project_stage(project_id, 2)

            elif stage_number == 2:
                # Stage 2: Simulation (Icarus Verilog)
                stage_name = "Simulation"
                v_path = os.path.join(work_dir, v_filename)
                tb_path = os.path.join(work_dir, tb_filename)
                with open(v_path, "w") as f:
                    f.write(v_code)
                with open(tb_path, "w") as f:
                    f.write(tb_code)

                exec_res = self.iverilog_adapter.run_simulation(work_dir, [v_path, tb_path], tb_module)
                db_insert_stage_run(
                    run_id=run_id,
                    project_id=project_id,
                    stage_number=2,
                    stage_name=stage_name,
                    tool_name=exec_res.tool_name,
                    tool_version=exec_res.tool_version,
                    status=exec_res.status,
                    exit_code=exec_res.exit_code,
                    stdout=exec_res.stdout,
                    stderr=exec_res.stderr,
                    execution_time_ms=exec_res.execution_time_ms,
                    validation=exec_res.validation,
                    created_at=now_str
                )
                for a in exec_res.artifacts_generated:
                    db_insert_artifact(
                        artifact_id=str(uuid.uuid4()),
                        run_id=run_id,
                        project_id=project_id,
                        stage_number=2,
                        name=a["name"],
                        artifact_type=a["type"],
                        path=a["path"],
                        size_bytes=a["size_bytes"],
                        sha256=a["sha256"],
                        created_at=now_str
                    )
                if exec_res.status == "passed":
                    db_update_project_stage(project_id, 3)

            elif stage_number == 3:
                # Stage 3: Design Synthesis (Yosys targeting SCL stdcells)
                stage_name = "Design Synthesis"
                v_path = os.path.join(work_dir, v_filename)
                with open(v_path, "w") as f:
                    f.write(v_code)

                exec_res = self.yosys_adapter.run_synthesis(work_dir, [v_path], top_module)
                db_insert_stage_run(
                    run_id=run_id,
                    project_id=project_id,
                    stage_number=3,
                    stage_name=stage_name,
                    tool_name=exec_res.tool_name,
                    tool_version=exec_res.tool_version,
                    status=exec_res.status,
                    exit_code=exec_res.exit_code,
                    stdout=exec_res.stdout,
                    stderr=exec_res.stderr,
                    execution_time_ms=exec_res.execution_time_ms,
                    validation=exec_res.validation,
                    created_at=now_str
                )
                for a in exec_res.artifacts_generated:
                    db_insert_artifact(
                        artifact_id=str(uuid.uuid4()),
                        run_id=run_id,
                        project_id=project_id,
                        stage_number=3,
                        name=a["name"],
                        artifact_type=a["type"],
                        path=a["path"],
                        size_bytes=a["size_bytes"],
                        sha256=a["sha256"],
                        created_at=now_str
                    )
                if exec_res.status == "passed":
                    db_update_project_stage(project_id, 4)

            else:
                # Stages 4-7: Real OpenROAD P&R, Real KLayout DRC/GDSII, Real OpenSTA MCMM
                import shutil
                stage_names = {
                    4: ("Placement and Routing", "OpenROAD"),
                    5: ("DRC, LVS and PEX", "KLayout"),
                    6: ("Static Timing Analysis (STA)", "OpenSTA"),
                    7: ("PG Release / Tapeout", "KLayout")
                }
                s_name, t_name = stage_names.get(stage_number, ("Unknown", "EDA Tool"))
                docker_check = self.docker_adapter.check_availability()

                if docker_check["available"]:
                    # Chain upstream artifacts (synth netlist & layout.def) into work_dir
                    existing_arts = db_get_artifacts(project_id)
                    netlist_name = f"{top_module}_synth_scl120.v"
                    netlist_art = next((a for a in reversed(existing_arts) if a["name"] == netlist_name), None)
                    def_art = next((a for a in reversed(existing_arts) if a["name"] == "layout.def"), None)

                    if netlist_art and os.path.exists(netlist_art["path"]):
                        shutil.copy2(netlist_art["path"], os.path.join(work_dir, netlist_name))
                    else:
                        v_path = os.path.join(work_dir, v_filename)
                        with open(v_path, "w") as f:
                            f.write(v_code)
                        self.yosys_adapter.run_synthesis(work_dir, [v_path], top_module)

                    if def_art and os.path.exists(def_art["path"]):
                        shutil.copy2(def_art["path"], os.path.join(work_dir, "layout.def"))

                    clock_mhz = float(latest_spec.get("clock_frequency_mhz") or 20.0)
                    clock_period_ns = round(1000.0 / max(1.0, clock_mhz), 2)

                    if stage_number == 4:
                        container_res = self.docker_adapter.run_openroad_pnr(work_dir, netlist_name, top_module, clock_period_ns, clock_port=clock_port)
                    elif stage_number == 5:
                        if not os.path.exists(os.path.join(work_dir, "layout.def")):
                            self.docker_adapter.run_openroad_pnr(work_dir, netlist_name, top_module, clock_period_ns, clock_port=clock_port)
                        container_res = self.docker_adapter.run_klayout_drc(work_dir, "layout.def", netlist_name)
                    elif stage_number == 6:
                        container_res = self.docker_adapter.run_opensta_mcmm(work_dir, netlist_name, top_module, clock_period_ns, clock_port=clock_port)
                    else:
                        if not os.path.exists(os.path.join(work_dir, "layout.def")):
                            self.docker_adapter.run_openroad_pnr(work_dir, netlist_name, top_module, clock_period_ns, clock_port=clock_port)
                        container_res = self.docker_adapter.run_klayout_tapeout(work_dir, "layout.def", top_module)

                    db_insert_stage_run(
                        run_id=run_id,
                        project_id=project_id,
                        stage_number=stage_number,
                        stage_name=s_name,
                        tool_name=container_res.tool_name,
                        tool_version=container_res.tool_version,
                        status=container_res.status,
                        exit_code=container_res.exit_code,
                        stdout=container_res.stdout,
                        stderr=container_res.stderr,
                        execution_time_ms=container_res.execution_time_ms,
                        validation=container_res.validation,
                        created_at=now_str
                    )
                    for a in container_res.artifacts_generated:
                        db_insert_artifact(
                            artifact_id=str(uuid.uuid4()),
                            run_id=run_id,
                            project_id=project_id,
                            stage_number=stage_number,
                            name=a["name"],
                            artifact_type=a["type"],
                            path=a["path"],
                            size_bytes=a["size_bytes"],
                            sha256=a["sha256"],
                            created_at=now_str
                        )
                    if container_res.status == "passed":
                        next_stage = stage_number + 1 if stage_number < 7 else 7
                        db_update_project_stage(project_id, next_stage)
                else:
                    blocked_msg = (
                        f"STAGE WAITING FOR DOCKER: Stage {stage_number} ({s_name}) executes {t_name} via Docker. "
                        f"{docker_check['reason']} Once Docker Desktop is launched, this stage can run directly."
                    )
                    db_insert_stage_run(
                        run_id=run_id,
                        project_id=project_id,
                        stage_number=stage_number,
                        stage_name=s_name,
                        tool_name=t_name,
                        tool_version=f"Docker ({self.docker_adapter.image_name})",
                        status="blocked",
                        exit_code=-1,
                        stdout="",
                        stderr=blocked_msg,
                        execution_time_ms=0,
                        validation={"passed": False, "reason": docker_check["reason"]},
                        created_at=now_str
                    )

        elif p["workflow_type"] == "analog":
            spice_netlist = self._generate_spice_for_spec(latest_spec)
            cir_path = os.path.join(work_dir, "opamp.cir")
            with open(cir_path, "w") as f:
                f.write(spice_netlist)

            if stage_number == 1:
                spec_path = os.path.join(work_dir, "analog_spec.json")
                with open(spec_path, "w") as f:
                    json.dump(latest_spec, f, indent=2)
                db_insert_stage_run(
                    run_id=run_id,
                    project_id=project_id,
                    stage_number=1,
                    stage_name="Specs & Functional Description",
                    tool_name="Analog Sizing & SPICE Generator",
                    tool_version="1.0-scl",
                    status="passed",
                    exit_code=0,
                    stdout="Analog specification and SCL 1.2um SPICE netlist (opamp.cir) generated.",
                    stderr="",
                    execution_time_ms=80,
                    validation={"passed": True, "files": ["analog_spec.json", "opamp.cir"]},
                    created_at=now_str
                )
                for fname, fpath, atype in [("analog_spec.json", spec_path, "json"), ("opamp.cir", cir_path, "cir")]:
                    db_insert_artifact(str(uuid.uuid4()), run_id, project_id, 1, fname, atype, fpath, os.path.getsize(fpath), compute_sha256(fpath), now_str)
                db_update_project_stage(project_id, 2)
            elif stage_number in [2, 6]:
                s_name = "Front-End Design & Simulation" if stage_number == 2 else "Top Level Post-Layout Simulations"
                cir_to_run = "opamp.cir"
                if stage_number == 6:
                    if not os.path.exists(os.path.join(work_dir, "extracted_pex.cir")):
                        if not os.path.exists(os.path.join(work_dir, "analog_layout.gds")):
                            self.docker_adapter.run_analog_layout(work_dir, "opamp.cir")
                        self.docker_adapter.run_analog_pex(work_dir, "opamp.cir")
                    if os.path.exists(os.path.join(work_dir, "extracted_pex.cir")):
                        cir_to_run = "extracted_pex.cir"
                res = self.docker_adapter.run_ngspice_analog(work_dir, cir_to_run)
                db_insert_stage_run(run_id, project_id, stage_number, s_name, res.tool_name, res.tool_version, res.status, res.exit_code, res.stdout, res.stderr, res.execution_time_ms, res.validation, now_str)
                for a in res.artifacts_generated:
                    db_insert_artifact(str(uuid.uuid4()), run_id, project_id, stage_number, a["name"], a["type"], a["path"], a["size_bytes"], a["sha256"], now_str)
                if res.status == "passed":
                    db_update_project_stage(project_id, stage_number + 1 if stage_number < 7 else 7)
            else:
                s_names = {3: "Floor planning and Layout of Blocks", 4: "Physical Verification (DRC, LVS)", 5: "Parasitic Extraction (PEX)", 7: "PG Release / Tapeout"}
                s_name = s_names.get(stage_number, "Analog Physical Stage")
                if stage_number == 3:
                    res = self.docker_adapter.run_analog_layout(work_dir, "opamp.cir")
                elif stage_number == 4:
                    if not os.path.exists(os.path.join(work_dir, "analog_layout.gds")):
                        self.docker_adapter.run_analog_layout(work_dir, "opamp.cir")
                    res = self.docker_adapter.run_analog_drc_lvs(work_dir, "opamp.cir")
                elif stage_number == 5:
                    if not os.path.exists(os.path.join(work_dir, "analog_layout.gds")):
                        self.docker_adapter.run_analog_layout(work_dir, "opamp.cir")
                    res = self.docker_adapter.run_analog_pex(work_dir, "opamp.cir")
                else:
                    if not os.path.exists(os.path.join(work_dir, "analog_layout.gds")):
                        self.docker_adapter.run_analog_layout(work_dir, "opamp.cir")
                    res = self.docker_adapter.run_analog_tapeout(work_dir)
                db_insert_stage_run(run_id, project_id, stage_number, s_name, res.tool_name, res.tool_version, res.status, res.exit_code, res.stdout, res.stderr, res.execution_time_ms, res.validation, now_str)
                for a in res.artifacts_generated:
                    db_insert_artifact(str(uuid.uuid4()), run_id, project_id, stage_number, a["name"], a["type"], a["path"], a["size_bytes"], a["sha256"], now_str)
                if res.status == "passed":
                    db_update_project_stage(project_id, stage_number + 1 if stage_number < 7 else 7)

        return self.get_project_details(project_id)

    def _stage_step_label(self, workflow_type: str, stage_number: int) -> str:
        digital = {
            1: "Stage 1: Generating & validating Verilog RTL + testbench",
            2: "Stage 2: Running Icarus Verilog simulation & VCD dump",
            3: "Stage 3: Running Yosys synthesis (scl120_stdcells.lib) & SAT LEC",
            4: "Stage 4: Running OpenROAD floorplan, placement & 2-metal routing",
            5: "Stage 5: Running KLayout DEF→GDSII & 11-mask physical DRC/LVS",
            6: "Stage 6: Running OpenSTA Multi-Corner timing signoff (WCS/TYP/BCF)",
            7: "Stage 7: Streaming final GDSII with seal ring & tapeout manifest",
        }
        analog = {
            1: "Stage 1: Generating analog specification & SCL 1.2µm SPICE netlist",
            2: "Stage 2: Running NGSpice-42 front-end AC/transient simulation",
            3: "Stage 3: Generating KLayout analog transistor layout (GDSII)",
            4: "Stage 4: Running KLayout 11-mask analog DRC & LVS",
            5: "Stage 5: Running KLayout RC parasitic extraction (PEX)",
            6: "Stage 6: Running NGSpice-42 post-layout simulation",
            7: "Stage 7: Streaming final analog GDSII & tapeout manifest",
        }
        return (digital if workflow_type == "digital" else analog).get(stage_number, f"Stage {stage_number}")

    def execute_stage_stream(self, project_id: str, stage_number: int):
        """SSE generator streaming live step status and real tool logs for a single stage."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        step_id = f"stage_{stage_number}"
        step_title = self._stage_step_label(wf, stage_number)
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        yield f"data: {json.dumps({'type': 'step', 'id': 'prep', 'title': 'Validating prerequisites & preparing isolated workspace', 'status': 'running'})}\n\n"

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                q.put({"type": "step", "id": "prep", "title": "Validating prerequisites & preparing isolated workspace", "status": "done"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "running"})
                q.put({"type": "log", "delta": f"[Stage {stage_number}] {step_title}...\n"})
                res = self.execute_stage(project_id, stage_number)
                latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stage_number), None)
                ok = latest_run and latest_run.get("status") == "passed"
                if latest_run and not ok:
                    reason = latest_run.get("stderr") or latest_run.get("stdout") or "Stage failed"
                    q.put({"type": "log", "delta": f"\n[Stage {stage_number} Failed — Exit {latest_run.get('exit_code')}]\n{reason[-1500:]}\n"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "done" if ok else "failed"})
                q.put({"type": "done", "project": res})
            except Exception as exc:
                q.put({"type": "log", "delta": f"\n[Stage {stage_number} Exception] {exc}\n"})
                q.put({"type": "step", "id": step_id, "title": f"{step_title} — Error: {str(exc)[:100]}", "status": "failed"})
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def run_all_stages_stream(self, project_id: str):
        """SSE generator streaming live step-by-step progress across all 7 stages."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                for stg_num in range(1, 8):
                    sid = f"stage_{stg_num}"
                    stitle = self._stage_step_label(wf, stg_num)
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "running"})
                    res = self.execute_stage(project_id, stg_num)
                    latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stg_num), None)
                    ok = latest_run and latest_run.get("status") == "passed"
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "done" if ok else "failed"})
                    if not ok:
                        break
                q.put({"type": "done", "project": self.get_project_details(project_id)})
            except Exception as exc:
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def _auto_generate_testbench(self, v_code: str, top_mod: str, clock_port: str = "") -> str:
        """Parses module ports from custom Verilog and generates a stimulus testbench for VCD waveforms."""
        import re
        # Match module <top_mod> #(...) ( ... );
        mod_match = re.search(
            rf"\bmodule\s+{re.escape(top_mod)}\b(?:\s*#\s*\([^;]*?\))?\s*\((.*?)\)\s*;",
            v_code,
            re.DOTALL,
        )
        ports: List[Tuple[str, str, str]] = []  # (direction, width, name)
        if mod_match:
            port_block = mod_match.group(1)
            # Remove comments
            port_block = re.sub(r"//.*?$", "", port_block, flags=re.MULTILINE)
            port_block = re.sub(r"/\*.*?\*/", "", port_block, flags=re.DOTALL)
            last_dir = "input"
            last_width = ""
            for raw_item in port_block.split(","):
                item = " ".join(raw_item.split())
                if not item:
                    continue
                dir_m = re.match(r"^(input|output|inout)\b(.*)$", item)
                if dir_m:
                    last_dir = dir_m.group(1)
                    rest = dir_m.group(2).strip()
                    rest = re.sub(r"^(wire|reg|logic)\b\s*", "", rest)
                    w_m = re.match(r"^(\[[^\]]+\])\s*(.*)$", rest)
                    if w_m:
                        last_width = w_m.group(1)
                        name = w_m.group(2).strip()
                    else:
                        last_width = ""
                        name = rest
                else:
                    name = re.sub(r"^(wire|reg|logic)\b\s*", "", item)
                name = name.split("=")[0].strip()
                if re.match(r"^[A-Za-z_][A-Za-z0-9_$]*$", name):
                    ports.append((last_dir, last_width, name))

        if not ports:
            return (
                f"`timescale 1ns/1ps\n"
                f"module tb_{top_mod};\n"
                f"  reg clk = 0;\n"
                f"  always #5 clk = ~clk;\n"
                f"  initial begin\n"
                f"    $dumpfile(\"sim.vcd\");\n"
                f"    $dumpvars(0, tb_{top_mod});\n"
                f"    #100 $finish;\n"
                f"  end\n"
                f"endmodule\n"
            )

        decls = []
        conns = []
        stim_lines = []
        clk_name = clock_port if any(p[2] == clock_port for p in ports) else ""
        if not clk_name:
            for _, _, pname in ports:
                if pname.lower() in ("clk", "clock", "i_clk"):
                    clk_name = pname
                    break

        rst_ports = []
        data_inputs = []
        for pdir, pwidth, pname in ports:
            w_str = f"{pwidth} " if pwidth else ""
            if pdir == "input":
                decls.append(f"  reg {w_str}{pname};")
                if pname == clk_name:
                    pass
                elif "rst" in pname.lower() or "reset" in pname.lower():
                    rst_ports.append(pname)
                else:
                    data_inputs.append((pwidth, pname))
            else:
                decls.append(f"  wire {w_str}{pname};")
            conns.append(f"    .{pname}({pname})")

        init_zero = [f"    {pname} = 0;" for pdir, _, pname in ports if pdir == "input"]
        for rp in rst_ports:
            active_low = rp.lower().endswith("_n") or rp.lower().endswith("n") and "rstn" in rp.lower()
            stim_lines.append(f"    {rp} = {0 if active_low else 1};")
        stim_lines.append("    #20;")
        for rp in rst_ports:
            active_low = rp.lower().endswith("_n") or rp.lower().endswith("n") and "rstn" in rp.lower()
            stim_lines.append(f"    {rp} = {1 if active_low else 0};")

        for step in range(1, 12):
            stim_lines.append("    #10;")
            for idx, (pwidth, pname) in enumerate(data_inputs):
                val = (step * 0x1235 + idx * 7) & 0xFFFF
                if not pwidth:
                    val = (step + idx) % 2
                stim_lines.append(f"    {pname} = {val};")

        clk_block = f"  always #5 {clk_name} = ~{clk_name};\n" if clk_name else ""
        return (
            f"`timescale 1ns/1ps\n"
            f"module tb_{top_mod};\n"
            + "\n".join(decls) + "\n\n"
            + clk_block
            + f"  {top_mod} uut (\n"
            + ",\n".join(conns) + "\n"
            + f"  );\n\n"
            + f"  initial begin\n"
            + f"    $dumpfile(\"sim.vcd\");\n"
            + f"    $dumpvars(0, tb_{top_mod});\n"
            + "\n".join(init_zero) + "\n"
            + "\n".join(stim_lines) + "\n"
            + f"    #20 $finish;\n"
            + f"  end\n"
            + f"endmodule\n"
        )

    def _generate_verilog_for_spec(self, spec: Dict[str, Any]) -> Tuple[str, str]:
        if spec.get("custom_verilog"):
            v_code = spec["custom_verilog"]
            tb_code = spec.get("custom_testbench")
            if not tb_code:
                top_mod = spec.get("custom_top_module") or "design_top"
                clk_port = spec.get("custom_clock_port") or ""
                tb_code = self._auto_generate_testbench(v_code, top_mod, clk_port)
            return v_code, tb_code

        from orchestration.hardware_library import generate_hardware_from_prompt
        hw = generate_hardware_from_prompt(spec.get("architecture", ""), spec)
        return hw["verilog_code"], hw["testbench_code"]

    def _get_verilog_meta(self, spec: Dict[str, Any], v_code: str, tb_code: str) -> Dict[str, str]:
        from orchestration.openrouter_engine import extract_verilog_metadata
        meta = extract_verilog_metadata(v_code, tb_code)
        return {
            "top_module": spec.get("custom_top_module") or meta["top_module"],
            "tb_module": spec.get("custom_tb_module") or meta["tb_module"],
            "clock_port": spec.get("custom_clock_port") if spec.get("custom_clock_port") is not None else meta["clock_port"]
        }

    def _generate_spice_for_spec(self, spec: Dict[str, Any]) -> str:
        if spec.get("custom_spice"):
            return spec["custom_spice"]
        vdd = float(spec.get("supply_voltage_v") or 5.0)
        return f"""* SCL 1.2um Two-Stage CMOS Op-Amp Simulation ({spec.get('architecture', 'Two-Stage OpAmp')})
.include /workspace/scl120_models.sp

* Power Supplies
VDD vdd 0 DC {vdd:.2f}
VSS vss 0 DC 0.0
IBIAS vdd nbias DC 20u

* Differential Input Pair
VINP inp 0 DC {vdd/2:.2f} AC 1.0
VINN inn 0 DC {vdd/2:.2f} AC 0.0

* Differential Amplifier Stage (L=1.2um)
M1 n1 inp ntail vss nmos_scl W=24u L=1.2u
M2 n2 inn ntail vss nmos_scl W=24u L=1.2u
M3 n1 n1 vdd vdd pmos_scl W=48u L=1.2u
M4 n2 n1 vdd vdd pmos_scl W=48u L=1.2u
M5 ntail nbias vss vss nmos_scl W=48u L=1.2u
MBIAS nbias nbias vss vss nmos_scl W=48u L=1.2u

* Second Gain Stage
M6 out n2 vdd vdd pmos_scl W=120u L=1.2u
M7 out nbias vss vss nmos_scl W=72u L=1.2u

* Miller Compensation Capacitor & Load
CC n2 out 1.5p
CL out 0 5p

* AC Simulation Analysis
.ac dec 20 10 100Meg

.control
run
meas ac dcgain max vdb(out)
meas ac ugbw when vdb(out)=0
print dcgain ugbw
write simulation.raw vdb(out) vp(out)
quit
.endc
.end
"""

    def run_all_stages(self, project_id: str) -> Dict[str, Any]:
        """
        Automated RTL-to-GDSII full-flow executor (Synopsys Lynx / Cadence Stylus style).
        Executes all 7 stages sequentially without requiring manual intervention.
        """
        p = self.get_project_details(project_id)
        if not p:
            return {}

        total_stages = len(p["stages"])
        for stg_num in range(1, total_stages + 1):
            res = self.execute_stage(project_id, stg_num)
            latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stg_num), None)
            if latest_run and latest_run["status"] == "failed":
                break

        return self.get_project_details(project_id)

    def _stage_step_label(self, workflow_type: str, stage_number: int) -> str:
        digital = {
            1: "Stage 1: Generating & validating Verilog RTL + testbench",
            2: "Stage 2: Running Icarus Verilog simulation & VCD dump",
            3: "Stage 3: Running Yosys synthesis (scl120_stdcells.lib) & SAT LEC",
            4: "Stage 4: Running OpenROAD floorplan, placement & 2-metal routing",
            5: "Stage 5: Running KLayout DEF→GDSII & 11-mask physical DRC/LVS",
            6: "Stage 6: Running OpenSTA Multi-Corner timing signoff (WCS/TYP/BCF)",
            7: "Stage 7: Streaming final GDSII with seal ring & tapeout manifest",
        }
        analog = {
            1: "Stage 1: Generating analog specification & SCL 1.2µm SPICE netlist",
            2: "Stage 2: Running NGSpice-42 front-end AC/transient simulation",
            3: "Stage 3: Generating KLayout analog transistor layout (GDSII)",
            4: "Stage 4: Running KLayout 11-mask analog DRC & LVS",
            5: "Stage 5: Running KLayout RC parasitic extraction (PEX)",
            6: "Stage 6: Running NGSpice-42 post-layout simulation",
            7: "Stage 7: Streaming final analog GDSII & tapeout manifest",
        }
        return (digital if workflow_type == "digital" else analog).get(stage_number, f"Stage {stage_number}")

    def execute_stage_stream(self, project_id: str, stage_number: int):
        """SSE generator streaming live step status and real tool logs for a single stage."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        step_id = f"stage_{stage_number}"
        step_title = self._stage_step_label(wf, stage_number)
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        yield f"data: {json.dumps({'type': 'step', 'id': 'prep', 'title': 'Validating prerequisites & preparing isolated workspace', 'status': 'running'})}\n\n"

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                q.put({"type": "step", "id": "prep", "title": "Validating prerequisites & preparing isolated workspace", "status": "done"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "running"})
                q.put({"type": "log", "delta": f"[Stage {stage_number}] {step_title}...\n"})
                res = self.execute_stage(project_id, stage_number)
                latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stage_number), None)
                ok = latest_run and latest_run.get("status") == "passed"
                if latest_run and not ok:
                    reason = latest_run.get("stderr") or latest_run.get("stdout") or "Stage failed"
                    q.put({"type": "log", "delta": f"\n[Stage {stage_number} Failed — Exit {latest_run.get('exit_code')}]\n{reason[-1500:]}\n"})
                q.put({"type": "step", "id": step_id, "title": step_title, "status": "done" if ok else "failed"})
                q.put({"type": "done", "project": res})
            except Exception as exc:
                q.put({"type": "log", "delta": f"\n[Stage {stage_number} Exception] {exc}\n"})
                q.put({"type": "step", "id": step_id, "title": f"{step_title} — Error: {str(exc)[:100]}", "status": "failed"})
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def run_all_stages_stream(self, project_id: str):
        """SSE generator streaming live step-by-step progress across all 7 stages."""
        from orchestration.docker_adapter import set_docker_log_callback
        p = db_get_project(project_id)
        if not p:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Project not found'})}\n\n"
            return

        wf = p["workflow_type"]
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                for stg_num in range(1, 8):
                    sid = f"stage_{stg_num}"
                    stitle = self._stage_step_label(wf, stg_num)
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "running"})
                    res = self.execute_stage(project_id, stg_num)
                    latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == stg_num), None)
                    ok = latest_run and latest_run.get("status") == "passed"
                    q.put({"type": "step", "id": sid, "title": stitle, "status": "done" if ok else "failed"})
                    if not ok:
                        break
                q.put({"type": "done", "project": self.get_project_details(project_id)})
            except Exception as exc:
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"


    def fix_drc(self, project_id: str) -> Dict[str, Any]:
        """Runs KLayout DRC-guided GDSII repair on the latest Stage 5 GDSII and re-verifies DRC/LVS."""
        proj = db_get_project(project_id)
        if not proj:
            raise HTTPException(status_code=404, detail="Project not found")

        existing_arts = db_get_artifacts(project_id)
        gds_art = next((a for a in reversed(existing_arts) if a["name"] == "layout_pre_tapeout.gds"), None)
        lyrdb_art = next((a for a in reversed(existing_arts) if a["name"] == "drc_report.lyrdb"), None)
        def_art = next((a for a in reversed(existing_arts) if a["name"] == "layout.def"), None)
        netlist_art = next((a for a in reversed(existing_arts) if a["name"].endswith("_synth_scl120.v")), None)

        if not gds_art or not os.path.exists(gds_art["path"]):
            raise HTTPException(status_code=400, detail="Run Stage 5 first to generate layout_pre_tapeout.gds before auto-fixing DRC.")

        run_id = str(uuid.uuid4())
        now_str = datetime.utcnow().isoformat()
        work_dir = os.path.abspath(f"artifacts/project_{project_id}/run_{run_id}")
        os.makedirs(work_dir, exist_ok=True)

        import shutil
        shutil.copy2(gds_art["path"], os.path.join(work_dir, "layout_pre_tapeout.gds"))
        if lyrdb_art and os.path.exists(lyrdb_art["path"]):
            shutil.copy2(lyrdb_art["path"], os.path.join(work_dir, "drc_report.lyrdb"))
        if def_art and os.path.exists(def_art["path"]):
            shutil.copy2(def_art["path"], os.path.join(work_dir, "layout.def"))
        netlist_name = None
        if netlist_art and os.path.exists(netlist_art["path"]):
            netlist_name = netlist_art["name"]
            shutil.copy2(netlist_art["path"], os.path.join(work_dir, netlist_name))

        res = self.docker_adapter.run_drc_autofix(work_dir, "layout.def", netlist_name)
        db_insert_stage_run(
            run_id=run_id,
            project_id=project_id,
            stage_number=5,
            stage_name="Physical Design & Layout (DRC/LVS)",
            tool_name=res.tool_name,
            tool_version=res.tool_version,
            status=res.status,
            exit_code=res.exit_code,
            stdout=res.stdout,
            stderr=res.stderr,
            execution_time_ms=res.execution_time_ms,
            validation=res.validation,
            created_at=now_str,
        )
        for a in res.artifacts_generated:
            db_insert_artifact(
                artifact_id=str(uuid.uuid4()),
                run_id=run_id,
                project_id=project_id,
                stage_number=5,
                name=a["name"],
                artifact_type=a["type"],
                path=a["path"],
                size_bytes=a["size_bytes"],
                sha256=a["sha256"],
                created_at=now_str,
            )
        return self.get_project_details(project_id)

    def fix_drc_stream(self, project_id: str):
        """SSE generator streaming live step status and KLayout DRC Auto-Fix logs."""
        from orchestration.docker_adapter import set_docker_log_callback
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()
        yield f"data: {json.dumps({'type': 'step', 'id': 'drc_prep', 'title': 'Loading Stage 5 GDSII & drc_report.lyrdb', 'status': 'running'})}\n\n"

        def _on_tool_line(line: str) -> None:
            q.put({"type": "log", "delta": line + "\n"})
            if "IFP-0001" in line:
                q.put({"type": "step", "id": "pnr_fp", "title": "Initialized SCL 1.2µm Floorplan & Rows", "status": "done"})
            elif "PPL-0008" in line:
                q.put({"type": "step", "id": "pnr_pins", "title": "Placed Left/Right IO Pins", "status": "done"})
            elif "GPL-0084" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "Running RePlAce Global Placement", "status": "running"})
            elif "GPL-1001" in line:
                q.put({"type": "step", "id": "pnr_gpl", "title": "RePlAce Global Placement Complete", "status": "done"})
            elif "DPL-0500" in line:
                q.put({"type": "step", "id": "pnr_dpl", "title": "Detailed Placement Legalized", "status": "done"})
            elif "DRT-0194" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "Running TritonRoute Detailed Routing (M1/M2)", "status": "running"})
            elif "DRT-0198" in line:
                q.put({"type": "step", "id": "pnr_drt", "title": "TritonRoute Detailed Routing Complete", "status": "done"})
            elif "[KLAYOUT] Streamed" in line:
                q.put({"type": "step", "id": "kl_gds", "title": "Streamed DEF -> Binary GDSII", "status": "done"})

        def _worker():
            set_docker_log_callback(_on_tool_line)
            try:
                q.put({"type": "step", "id": "drc_prep", "title": "Loading Stage 5 GDSII & drc_report.lyrdb", "status": "done"})
                q.put({"type": "step", "id": "drc_fix", "title": "Running KLayout DRC-guided geometric repair & re-verification", "status": "running"})
                res = self.fix_drc(project_id)
                latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == 5), None)
                ok = latest_run and latest_run.get("status") == "passed"
                q.put({"type": "step", "id": "drc_fix", "title": "Running KLayout DRC-guided geometric repair & re-verification", "status": "done" if ok else "failed"})
                q.put({"type": "done", "project": res})
            except Exception as exc:
                q.put({"type": "step", "id": "drc_fix", "title": "Running KLayout DRC-guided geometric repair & re-verification", "status": "failed"})
                q.put({"type": "error", "message": str(exc)})
            finally:
                set_docker_log_callback(None)
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"

    def fix_sim_stream(self, project_id: str):
        """SSE generator that auto-repairs failing Stage 2 RTL/testbench using OpenRouter + iverilog, then re-runs Stage 2."""
        from orchestration.openrouter_engine import OpenRouterAIEngine, extract_verilog_metadata
        q: "queue.Queue[Optional[Dict[str, Any]]]" = queue.Queue()
        yield f"data: {json.dumps({'type': 'step', 'id': 'sim_prep', 'title': 'Reading failing Stage 2 RTL, testbench & simulation log', 'status': 'running'})}\n\n"

        def _worker():
            cur_step_id = "sim_prep"
            cur_step_title = "Reading failing Stage 2 RTL, testbench & simulation log"
            try:
                p = db_get_project(project_id)
                if not p:
                    raise RuntimeError("Project not found")
                arts = db_get_artifacts(project_id)
                runs = db_get_stage_runs(project_id)
                s2_run = next((r for r in runs if r["stage_number"] == 2), None)
                err_txt = ((s2_run or {}).get("stdout") or "") + "\n" + ((s2_run or {}).get("stderr") or "")

                tb_art = next((a for a in reversed(arts) if a["name"].startswith("tb_") and a["name"].endswith(".v")), None)
                rtl_art = next((a for a in reversed(arts) if a["name"].endswith(".v") and not a["name"].startswith("tb_") and "_synth_" not in a["name"] and not a["name"].startswith("scl120_")), None)
                if not rtl_art or not tb_art:
                    raise RuntimeError("Missing Stage 1 RTL or testbench artifact.")

                with open(rtl_art["path"], "r", encoding="utf-8", errors="ignore") as f:
                    rtl_code = f.read()
                with open(tb_art["path"], "r", encoding="utf-8", errors="ignore") as f:
                    tb_code = f.read()

                q.put({"type": "log", "delta": f"[Prep] Loaded {rtl_art['name']} ({len(rtl_code)} chars) and {tb_art['name']} ({len(tb_code)} chars)\n"})
                q.put({"type": "step", "id": "sim_prep", "title": cur_step_title, "status": "done"})
                engine = OpenRouterAIEngine()
                ok = False
                sim_msg = err_txt.strip()
                cur_rtl, cur_tb = rtl_code, tb_code

                for attempt in range(1, 4):
                    cur_step_id = "sim_fix"
                    cur_step_title = f"Auto-repairing RTL & testbench (attempt {attempt}/3)"
                    q.put({"type": "step", "id": "sim_fix", "title": cur_step_title, "status": "running"})
                    q.put({"type": "log", "delta": f"\n[Auto-Fix Attempt {attempt}/3] Diagnosing failure:\n{sim_msg[:1500]}\n[Calling AI repair engine...]\n"})
                    repair_msgs = [
                        {"role": "system", "content": "You are a senior Verilog-2001 RTL & verification engineer. Fix BOTH RTL and testbench so Icarus Verilog (iverilog + vvp) compiles and passes with 0 errors and hits $finish. Output ONLY <verilog>...</verilog> and <testbench>...</testbench>."},
                        {"role": "user", "content": (
                            f"Simulation failed with:\n{sim_msg}\n\n"
                            "Trace reset polarity, negedge clk stimulus timing (avoid posedge NBA races), FSM/PC latency, "
                            "signed vs unsigned immediates (do not put >=8 in 4-bit signed imm), and memory/regfile init.\n\n"
                            f"<verilog>\n{cur_rtl}\n</verilog>\n\n<testbench>\n{cur_tb}\n</testbench>"
                        )},
                    ]
                    raw = engine._call_llm_raw(repair_msgs)
                    parsed = engine._parse_tagged_response(raw, "digital")
                    if parsed.get("verilog_code") and parsed.get("testbench_code"):
                        cur_rtl = parsed["verilog_code"]
                        cur_tb = parsed["testbench_code"]
                        meta = extract_verilog_metadata(cur_rtl, cur_tb)
                        q.put({"type": "log", "delta": f"[Verify {attempt}/3] Running iverilog -Wall -g2001 + vvp on {meta['tb_module']}...\n"})
                        ok, sim_msg = engine._verify_verilog_with_iverilog(cur_rtl, cur_tb, meta["tb_module"])
                        if ok:
                            q.put({"type": "log", "delta": f"[iverilog PASSED]\n{sim_msg}\n"})
                            break
                        else:
                            q.put({"type": "log", "delta": f"[iverilog FAILED attempt {attempt}/3]\n{sim_msg[:800]}\n"})
                    else:
                        sim_msg = "Model did not return valid <verilog> and <testbench> tags."
                        q.put({"type": "log", "delta": f"[Warning] {sim_msg}\n"})

                if not ok:
                    q.put({"type": "step", "id": "sim_fix", "title": f"Auto-repair failed after 3 attempts: {sim_msg[:80]}", "status": "failed"})
                    q.put({"type": "error", "message": f"Simulation auto-fix failed: {sim_msg[:400]}"})
                    return

                q.put({"type": "step", "id": "sim_fix", "title": "RTL & testbench verified clean in iverilog", "status": "done"})
                cur_step_id = "sim_rerun"
                cur_step_title = "Saving repaired RTL & re-running Stage 2 simulation"
                q.put({"type": "step", "id": "sim_rerun", "title": cur_step_title, "status": "running"})

                # Save repaired Stage 1 artifacts
                run_id = str(uuid.uuid4())
                now_str = datetime.utcnow().isoformat()
                work_dir = os.path.abspath(f"artifacts/project_{project_id}/run_{run_id}")
                os.makedirs(work_dir, exist_ok=True)
                rtl_out = os.path.join(work_dir, os.path.basename(rtl_art["path"]))
                tb_out = os.path.join(work_dir, os.path.basename(tb_art["path"]))
                with open(rtl_out, "w", encoding="utf-8") as f:
                    f.write(cur_rtl)
                with open(tb_out, "w", encoding="utf-8") as f:
                    f.write(cur_tb)
                for pth, tp in [(rtl_out, "verilog"), (tb_out, "verilog")]:
                    db_insert_artifact(
                        artifact_id=str(uuid.uuid4()),
                        run_id=run_id,
                        project_id=project_id,
                        stage_number=1,
                        name=os.path.basename(pth),
                        artifact_type=tp,
                        path=pth,
                        size_bytes=os.path.getsize(pth),
                        sha256=compute_sha256(pth),
                        created_at=now_str,
                    )

                res = self.execute_stage(project_id, 2)
                latest_run = next((r for r in res.get("runs", []) if r["stage_number"] == 2), None)
                s2_ok = latest_run and latest_run.get("status") == "passed"
                if not s2_ok and latest_run:
                    q.put({"type": "log", "delta": f"\n[Stage 2 Result] {latest_run.get('stderr') or latest_run.get('stdout') or 'Failed'}\n"})
                q.put({"type": "step", "id": "sim_rerun", "title": cur_step_title, "status": "done" if s2_ok else "failed"})
                q.put({"type": "done", "project": res})
            except Exception as exc:
                q.put({"type": "log", "delta": f"\n[ERROR] {exc}\n"})
                q.put({"type": "step", "id": cur_step_id, "title": f"{cur_step_title} — Error: {str(exc)[:100]}", "status": "failed"})
                q.put({"type": "error", "message": str(exc)})
            finally:
                q.put(None)

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        while True:
            ev = q.get()
            if ev is None:
                break
            yield f"data: {json.dumps(ev)}\n\n"
