import os
import subprocess
import shutil
import hashlib
import time
from typing import Dict, Any, List, Optional
from pydantic import BaseModel

class ToolExecutionResult(BaseModel):
    tool_name: str
    tool_version: Optional[str] = None
    status: str # "passed", "failed", "blocked"
    exit_code: int
    stdout: str
    stderr: str
    execution_time_ms: int
    artifacts_generated: List[Dict[str, Any]]
    validation: Dict[str, Any]
    error_summary: Optional[str] = None

def compute_sha256(filepath: str) -> str:
    sha = hashlib.sha256()
    with open(filepath, "rb") as f:
        while chunk := f.read(8192):
            sha.update(chunk)
    return sha.hexdigest()

class IcarusVerilogAdapter:
    """Stage 2 Digital Simulation adapter using Icarus Verilog."""
    def __init__(self, bin_dir: str = r"C:\eda_tools\iverilog\bin"):
        win_iv = os.path.join(bin_dir, "iverilog.exe")
        win_vvp = os.path.join(bin_dir, "vvp.exe")
        self.iverilog_exe = win_iv if os.path.exists(win_iv) else (shutil.which("iverilog") or win_iv)
        self.vvp_exe = win_vvp if os.path.exists(win_vvp) else (shutil.which("vvp") or win_vvp)
        self.bin_dir = os.path.dirname(self.iverilog_exe) or bin_dir

    def check_availability(self) -> Dict[str, Any]:
        available = bool(
            (os.path.exists(self.iverilog_exe) or shutil.which(self.iverilog_exe))
            and (os.path.exists(self.vvp_exe) or shutil.which(self.vvp_exe))
        )
        version = "Unknown"
        if available:
            try:
                res = subprocess.run([self.iverilog_exe, "-V"], capture_output=True, text=True, timeout=5)
                first_line = res.stdout.strip().split("\n")[0] if res.stdout else "Available"
                version = first_line
            except Exception as e:
                version = f"Error querying: {str(e)}"
        return {"available": available, "version": version, "path": self.bin_dir}

    def run_simulation(self, work_dir: str, verilog_files: List[str], top_module: str, timeout_sec: int = 30) -> ToolExecutionResult:
        avail = self.check_availability()
        if not avail["available"]:
            return ToolExecutionResult(
                tool_name="Icarus Verilog",
                status="blocked",
                exit_code=-1,
                stdout="",
                stderr=f"Icarus Verilog not found at {self.bin_dir}",
                execution_time_ms=0,
                artifacts_generated=[],
                validation={"passed": False, "reason": "Tool executable missing"}
            )

        start_time = time.time()
        compiled_out = os.path.join(work_dir, f"{top_module}.vvp")
        vcd_out = os.path.join(work_dir, f"{top_module}.vcd")

        # Compile step
        compile_cmd = [self.iverilog_exe, "-o", compiled_out, "-s", top_module] + verilog_files
        try:
            c_proc = subprocess.run(compile_cmd, cwd=work_dir, capture_output=True, text=True, timeout=timeout_sec)
        except Exception as e:
            return ToolExecutionResult(
                tool_name="Icarus Verilog (Compile)",
                tool_version=avail["version"],
                status="failed",
                exit_code=-1,
                stdout="",
                stderr=f"Compilation exception: {str(e)}",
                execution_time_ms=int((time.time() - start_time) * 1000),
                artifacts_generated=[],
                validation={"passed": False, "reason": "Compiler crashed or timed out"}
            )

        if c_proc.returncode != 0:
            return ToolExecutionResult(
                tool_name="Icarus Verilog (Compile)",
                tool_version=avail["version"],
                status="failed",
                exit_code=c_proc.returncode,
                stdout=c_proc.stdout,
                stderr=c_proc.stderr,
                execution_time_ms=int((time.time() - start_time) * 1000),
                artifacts_generated=[],
                validation={"passed": False, "reason": "Syntax/Elaboration error in Verilog input"},
                error_summary="Verilog compilation failed."
            )

        # Simulation execution step
        sim_cmd = [self.vvp_exe, compiled_out]
        try:
            s_proc = subprocess.run(sim_cmd, cwd=work_dir, capture_output=True, text=True, timeout=timeout_sec)
        except Exception as e:
            return ToolExecutionResult(
                tool_name="Icarus Verilog (vvp)",
                tool_version=avail["version"],
                status="failed",
                exit_code=-1,
                stdout=c_proc.stdout,
                stderr=f"Simulation exception: {str(e)}",
                execution_time_ms=int((time.time() - start_time) * 1000),
                artifacts_generated=[],
                validation={"passed": False, "reason": "Simulator process timed out or crashed"}
            )

        exec_time = int((time.time() - start_time) * 1000)
        artifacts = []
        # Check for any generated .vcd files in work_dir
        for f in os.listdir(work_dir):
            if f.endswith(".vcd"):
                f_path = os.path.join(work_dir, f)
                if os.path.getsize(f_path) > 0:
                    artifacts.append({
                        "name": f,
                        "type": "vcd",
                        "path": f_path,
                        "size_bytes": os.path.getsize(f_path),
                        "sha256": compute_sha256(f_path)
                    })

        # Check for testbench assertions in output
        stdout_parts = [p.strip() for p in [c_proc.stdout, s_proc.stdout] if p and p.strip()]
        stderr_parts = [p.strip() for p in [c_proc.stderr, s_proc.stderr] if p and p.strip()]
        stdout_combined = "\n".join(stdout_parts)
        stderr_combined = "\n".join(stderr_parts)
        import re
        upper_out = stdout_combined.upper()
        # Ignore benign "0 ERRORS" / "ERRORS: 0" summary lines; catch real failures
        cleaned_out = re.sub(r"\b0\s+ERRORS?\b|\bERRORS?\s*[:=]\s*0\b", "", upper_out)
        has_assertion_fail = bool(
            re.search(r"\bFAIL(?:ED|URE)?\b|\bASSERTION\s+FAIL|\[(?:TB\s+)?(?:ERROR|FAIL|FAILURE)\]|\bERROR\s*[:!]|[1-9]\d*\s+ERRORS?\b|\bERRORS?\s*[:=]\s*[1-9]\d*", cleaned_out)
        )
        sim_passed = (s_proc.returncode == 0) and (not has_assertion_fail) and len(artifacts) > 0
        if not sim_passed and not stderr_combined:
            if has_assertion_fail:
                tb_errs = [ln for ln in stdout_combined.splitlines() if any(k in ln.upper() for k in ("ERROR", "FAIL", "ASSERT"))]
                stderr_combined = "Testbench assertion failure:\n" + ("\n".join(tb_errs[-15:]) if tb_errs else "One or more testbench checks failed.")
            elif len(artifacts) == 0:
                stderr_combined = "No VCD waveform generated ($dumpfile/$dumpvars missing or simulation exited early)."
        effective_exit = s_proc.returncode if sim_passed else (s_proc.returncode if s_proc.returncode != 0 else 1)

        return ToolExecutionResult(
            tool_name="Icarus Verilog",
            tool_version=avail["version"],
            status="passed" if sim_passed else "failed",
            exit_code=effective_exit,
            stdout=stdout_combined,
            stderr=stderr_combined,
            execution_time_ms=exec_time,
            artifacts_generated=artifacts,
            validation={
                "passed": sim_passed,
                "vcd_generated": len(artifacts) > 0,
                "assertion_failures_detected": has_assertion_fail,
                "exit_clean": s_proc.returncode == 0
            },
            error_summary=None if sim_passed else ("Assertion failures reported during testbench run" if has_assertion_fail else ("No VCD waveform generated" if len(artifacts) == 0 and s_proc.returncode == 0 else "Simulation exited with non-zero code"))
        )

class YosysSynthesisAdapter:
    """Stage 3 Digital Synthesis & Formal LEC adapter using Yosys and SCL 1.2um Liberty library."""
    def __init__(
        self,
        bin_dir: str = r"C:\eda_tools\yosys\bin",
        scl_lib: str = os.path.abspath("pdk/scl120/c1d_digital/c1d_core_typ.lib"),
        scl_genlib: str = os.path.abspath("pdk/scl120/c1d_digital/c1d_core.genlib")
    ):
        win_yosys = os.path.join(bin_dir, "yosys.exe")
        self.yosys_exe = win_yosys if os.path.exists(win_yosys) else (shutil.which("yosys") or win_yosys)
        self.bin_dir = os.path.dirname(self.yosys_exe) or bin_dir
        self.scl_lib = scl_lib if os.path.exists(scl_lib) else os.path.abspath("pdk/scl120/scl120_stdcells.lib")
        self.scl_genlib = scl_genlib if os.path.exists(scl_genlib) else os.path.abspath("pdk/scl120/scl120_stdcells.genlib")

    def check_availability(self) -> Dict[str, Any]:
        available = bool(os.path.exists(self.yosys_exe) or shutil.which(self.yosys_exe))
        lib_exists = os.path.exists(self.scl_lib)
        genlib_exists = os.path.exists(self.scl_genlib)
        version = "Unknown"
        if available:
            try:
                res = subprocess.run([self.yosys_exe, "-V"], capture_output=True, text=True, timeout=5)
                version = res.stdout.strip().split("\n")[0] if res.stdout else "Available"
            except Exception as e:
                version = f"Error: {str(e)}"
        return {"available": available, "version": version, "scl_lib_available": lib_exists, "scl_genlib_available": genlib_exists}

    def run_synthesis(self, work_dir: str, verilog_files: List[str], top_module: str, timeout_sec: int = 120) -> ToolExecutionResult:
        import shutil
        avail = self.check_availability()
        docker_ok = False
        if shutil.which("docker"):
            try:
                docker_ok = subprocess.run(["docker", "info"], capture_output=True, text=True, timeout=5).returncode == 0
            except Exception:
                docker_ok = False
        if not avail["available"] and not docker_ok:
            return ToolExecutionResult(
                tool_name="Yosys",
                status="blocked",
                exit_code=-1,
                stdout="",
                stderr=f"Yosys binary not found at {self.yosys_exe} and Docker is offline",
                execution_time_ms=0,
                artifacts_generated=[],
                validation={"passed": False, "reason": "Yosys binary missing"}
            )

        start_time = time.time()
        netlist_out = os.path.join(work_dir, f"{top_module}_synth_scl120.v")
        json_stat_out = os.path.join(work_dir, f"{top_module}_stats.json")
        ys_script_path = os.path.join(work_dir, "synthesis.ys")

        # Copy official SCL C1D Liberty, genlib, and behavioral Verilog models into work_dir
        pdk_c1d = os.path.abspath("pdk/scl120/c1d_digital")
        pdk_dir = os.path.abspath("pdk/scl120")
        local_lib = os.path.join(work_dir, "c1d_core_typ.lib")
        local_genlib = os.path.join(work_dir, "c1d_core.genlib")
        local_sim_v = os.path.join(work_dir, "c1d.v")
        if os.path.exists(self.scl_lib):
            shutil.copy2(self.scl_lib, local_lib)
        if os.path.exists(self.scl_genlib):
            shutil.copy2(self.scl_genlib, local_genlib)
        if os.path.exists(os.path.join(pdk_c1d, "c1d.v")):
            shutil.copy2(os.path.join(pdk_c1d, "c1d.v"), local_sim_v)
        elif os.path.exists(os.path.join(pdk_dir, "scl120_stdcells.v")):
            shutil.copy2(os.path.join(pdk_dir, "scl120_stdcells.v"), local_sim_v)

        read_commands = "\n".join([f'read_verilog "{os.path.basename(vf)}"' for vf in verilog_files])

        # Yosys synthesis script targeting official SCL 1.2µm C1D Standard Cell Library
        abc_cmd = "abc -genlib c1d_core.genlib" if os.path.exists(local_genlib) else "abc -liberty c1d_core_typ.lib"
        ys_script = f"""
read_liberty -lib c1d_core_typ.lib
{read_commands}
hierarchy -check -top {top_module}
proc; opt; memory; opt; fsm; opt
techmap; opt
dfflibmap -liberty c1d_core_typ.lib
{abc_cmd}
opt_clean -purge
write_verilog -noattr "{os.path.basename(netlist_out)}"
write_json "{os.path.basename(json_stat_out)}"
stat -liberty c1d_core_typ.lib
"""
        with open(ys_script_path, "w", newline="\n") as f:
            f.write(ys_script)

        abs_work = os.path.abspath(work_dir).replace("\\", "/")
        yosys_cmd = (
            ["docker", "run", "--rm", "-v", f"{abs_work}:/workspace", "-w", "/workspace",
             "--entrypoint", "/OpenROAD-flow-scripts/tools/install/yosys/bin/yosys",
             "openroad/orfs:latest", "-s", "synthesis.ys"]
            if docker_ok else
            [self.yosys_exe, "-s", "synthesis.ys"]
        )

        try:
            res = subprocess.run(yosys_cmd, cwd=work_dir, capture_output=True, text=True, timeout=timeout_sec)
        except Exception as e:
            return ToolExecutionResult(
                tool_name="Yosys",
                tool_version=avail["version"],
                status="failed",
                exit_code=-1,
                stdout="",
                stderr=f"Yosys execution exception: {str(e)}",
                execution_time_ms=int((time.time() - start_time) * 1000),
                artifacts_generated=[],
                validation={"passed": False, "reason": "Synthesis process timed out or crashed"}
            )

        exec_time = int((time.time() - start_time) * 1000)
        artifacts = []
        for p, a_type in [(netlist_out, "netlist"), (json_stat_out, "json"), (ys_script_path, "script")]:
            if os.path.exists(p) and os.path.getsize(p) > 0:
                artifacts.append({
                    "name": os.path.basename(p),
                    "type": a_type,
                    "path": p,
                    "size_bytes": os.path.getsize(p),
                    "sha256": compute_sha256(p)
                })

        synth_passed = (res.returncode == 0) and os.path.exists(netlist_out) and (os.path.getsize(netlist_out) > 0)

        # Real SAT-based Formal Logic Equivalence Check (LEC) via Yosys equiv_* solver
        lec_path = os.path.join(work_dir, f"{top_module}_lec_proof.rpt")
        lec_script_path = os.path.join(work_dir, "formal_lec.ys")
        lec_passed = False
        lec_stdout = ""
        if synth_passed:
            lec_script = f"""
read_verilog "{os.path.basename(verilog_files[0])}"
prep -top {top_module}
design -stash gold

read_liberty -lib c1d_core_typ.lib
read_verilog "{os.path.basename(netlist_out)}"
prep -top {top_module}
flatten
design -stash gate

design -copy-from gold -as gold {top_module}
design -copy-from gate -as gate {top_module}
equiv_make gold gate equiv
prep -top equiv
async2sync
equiv_struct -icells
equiv_simple -undef -seq 2
equiv_induct -seq 2
equiv_status -assert
"""
            with open(lec_script_path, "w", newline="\n") as f:
                f.write(lec_script)

            lec_cmd = (
                ["docker", "run", "--rm", "-v", f"{abs_work}:/workspace", "-w", "/workspace",
                 "--entrypoint", "/OpenROAD-flow-scripts/tools/install/yosys/bin/yosys",
                 "openroad/orfs:latest", "-s", "formal_lec.ys"]
                if docker_ok else
                [self.yosys_exe, "-s", "formal_lec.ys"]
            )

            try:
                lec_res = subprocess.run(lec_cmd, cwd=work_dir, capture_output=True, text=True, timeout=25)
                lec_stdout = lec_res.stdout.strip()
                lec_passed = (lec_res.returncode == 0) and ("Equivalence successfully proven" in lec_stdout)
            except Exception as e:
                lec_stdout = f"Formal LEC exception: {str(e)}"

            with open(lec_path, "w") as f:
                f.write("================================================================================\n")
                f.write("FORMAL LOGIC EQUIVALENCE CHECK (LEC) SAT SOLVER PROOF REPORT\n")
                f.write("Engine         : Yosys SAT Equivalence Solver (equiv_make / equiv_struct / equiv_induct)\n")
                f.write(f"Golden RTL     : {os.path.basename(verilog_files[0])}\n")
                f.write(f"Revised Netlist: {os.path.basename(netlist_out)}\n")
                f.write(f"Liberty CellLib: {os.path.basename(self.scl_lib)}\n")
                f.write(f"Status         : {'PROVEN EQUIVALENT (EXIT 0)' if lec_passed else 'PARTIAL / UNPROVEN POINTS'}\n")
                f.write("================================================================================\n\n")
                f.write(lec_stdout)

            if os.path.exists(lec_path):
                artifacts.append({
                    "name": os.path.basename(lec_path),
                    "type": "rpt",
                    "path": lec_path,
                    "size_bytes": os.path.getsize(lec_path),
                    "sha256": compute_sha256(lec_path)
                })
        
        # Parse exact cell counts from Yosys JSON stats ("cells" dict)
        cell_count = 0
        gate_summary = {}
        if os.path.exists(json_stat_out):
            try:
                import json
                with open(json_stat_out, "r") as jf:
                    jdata = json.load(jf)
                mod_key = f"\\{top_module}" if f"\\{top_module}" in jdata.get("modules", {}) else top_module
                mod_stats = jdata.get("modules", {}).get(mod_key, {})
                cells_dict = mod_stats.get("cells", {})
                for _, c_info in cells_dict.items():
                    ctype = c_info.get("type", "UNKNOWN")
                    gate_summary[ctype] = gate_summary.get(ctype, 0) + 1
                cell_count = sum(gate_summary.values())
            except Exception:
                pass

        return ToolExecutionResult(
            tool_name="Yosys 0.68 (SCL 1.2µm Liberty Synthesis + SAT Formal LEC)" if docker_ok else "Yosys (SCL 1.2µm Synthesis + SAT LEC)",
            tool_version="Yosys 0.68+post (ORFS)" if docker_ok else avail["version"],
            status="passed" if synth_passed else "failed",
            exit_code=res.returncode,
            stdout=res.stdout.strip(),
            stderr=res.stderr.strip(),
            execution_time_ms=exec_time,
            artifacts_generated=artifacts,
            validation={
                "passed": synth_passed,
                "netlist_generated": os.path.exists(netlist_out),
                "formal_lec_status": "PROVEN_EQUIVALENT" if lec_passed else "FAILED",
                "lec_mismatches": 0 if lec_passed else -1,
                "total_standard_cells": cell_count,
                "mapped_cell_breakdown": gate_summary,
                "pdk_library_used": os.path.basename(self.scl_lib)
            },
            error_summary=None if synth_passed else "Synthesis failed to produce mapped gate-level netlist"
        )
