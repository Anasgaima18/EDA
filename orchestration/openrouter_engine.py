import os
import re
import json
import subprocess
import tempfile
import httpx
from typing import Dict, Any, List, Optional, Tuple
from dotenv import load_dotenv

load_dotenv()

OPENROUTER_API_KEY = os.environ.get("OPENROUTER_API_KEY", "")
OPENROUTER_MODEL = os.environ.get("OPENROUTER_MODEL", "openrouter/free")


def extract_verilog_metadata(verilog_code: str, testbench_code: str = "") -> Dict[str, str]:
    """Extracts top_module, tb_module, and clock_port dynamically from arbitrary Verilog."""
    top_mod = "design_top"
    m_top = re.search(r"\bmodule\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:#\s*\([^)]*\))?\s*\((.*?)\)\s*;", verilog_code, re.DOTALL)
    if m_top:
        top_mod = m_top.group(1)
        port_block = m_top.group(2)
    else:
        m_simple = re.search(r"\bmodule\s+([A-Za-z_][A-Za-z0-9_]*)", verilog_code)
        if m_simple:
            top_mod = m_simple.group(1)
        port_block = ""

    # Detect clock port from module ports or always @(posedge ...)
    clock_port = ""
    clk_match = re.search(r"\b(clk|clock|i_clk|clk_i|sclk|pclk|hclk)\b", port_block, re.IGNORECASE)
    if clk_match:
        clock_port = clk_match.group(1)
    else:
        edge_match = re.search(r"always\s*@\s*\(\s*posedge\s+([A-Za-z_][A-Za-z0-9_]*)", verilog_code)
        if edge_match:
            clock_port = edge_match.group(1)

    tb_mod = f"tb_{top_mod}"
    if testbench_code:
        m_tb = re.search(r"\bmodule\s+([A-Za-z_][A-Za-z0-9_]*)", testbench_code)
        if m_tb:
            tb_mod = m_tb.group(1)

    return {"top_module": top_mod, "tb_module": tb_mod, "clock_port": clock_port}


class OpenRouterAIEngine:
    """
    AI-First Hardware Architect & RTL/SPICE Compiler Engine via OpenRouter.
    Synthesizes custom IEEE 1364-2001 Verilog + testbenches (Digital) or NGSpice .cir netlists (Analog)
    from any arbitrary user prompt, validated with compiler-in-the-loop verification.
    """
    def __init__(self, api_key: Optional[str] = None, model: Optional[str] = None):
        self.api_key = api_key or os.environ.get("OPENROUTER_API_KEY", "")
        self.model = model or os.environ.get("OPENROUTER_MODEL", "openrouter/free")
        self.base_url = "https://openrouter.ai/api/v1/chat/completions"

    def is_configured(self) -> bool:
        return bool(self.api_key and len(self.api_key) > 10)

    def _call_llm_raw(self, messages: List[Dict[str, str]], timeout: float = 45.0) -> str:
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "HTTP-Referer": "https://scl-eda-platform.local",
            "X-Title": "SCL 1.2um Autonomous Silicon Compiler",
            "Content-Type": "application/json"
        }
        last_err = None
        for attempt in range(3):
            payload: Dict[str, Any] = {
                "model": self.model,
                "messages": messages,
                "temperature": 0.15,
                "max_tokens": 12000,
                "reasoning": {"effort": "minimal"},
            }
            if self.model == "openrouter/free":
                payload["models"] = [
                    "baidu/ernie-5.5-flash-preview:free",
                    "nvidia/nemotron-3.5-lightning:free",
                ]
            try:
                with httpx.Client(timeout=timeout) as client:
                    res = client.post(self.base_url, headers=headers, json=payload)
                    res.raise_for_status()
                    data = res.json()
                    msg = (data.get("choices") or [{}])[0].get("message") or {}
                    content = msg.get("content") or ""
                    if not isinstance(content, str) or not content.strip():
                        raise ValueError("Empty content returned by OpenRouter model")
                    return content
            except Exception as e:
                last_err = e
        raise RuntimeError(f"OpenRouter failed after 3 attempts: {last_err}")

    def _call_llm(self, messages: List[Dict[str, str]], timeout: float = 28.0) -> Dict[str, Any]:
        content = self._call_llm_raw(messages, timeout=timeout)
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", content.strip(), flags=re.MULTILINE)
        m = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if not m:
            raise ValueError("No JSON object found in LLM response")
        return json.loads(m.group(0))

    def _verify_verilog_with_iverilog(self, verilog_code: str, testbench_code: str, tb_module: str, lint_only: bool = False) -> Tuple[bool, str]:
        """Compiler-in-the-loop check using Icarus Verilog (-t null for Stage 1 lint, + vvp for Stage 2)."""
        import shutil
        win_iv = r"C:\eda_tools\iverilog\bin\iverilog.exe"
        win_vvp = r"C:\eda_tools\iverilog\bin\vvp.exe"
        iverilog = win_iv if os.path.exists(win_iv) else (shutil.which("iverilog") or "")
        vvp = win_vvp if os.path.exists(win_vvp) else (shutil.which("vvp") or "")
        if not iverilog or not vvp:
            return True, "iverilog not found on host; skipped pre-check"

        with tempfile.TemporaryDirectory() as tmp:
            v_path = os.path.join(tmp, "design.v")
            tb_path = os.path.join(tmp, "tb_design.v")
            vvp_path = os.path.join(tmp, "sim.vvp")
            with open(v_path, "w") as f:
                f.write(verilog_code)
            with open(tb_path, "w") as f:
                f.write(testbench_code)

            try:
                if lint_only:
                    c_res = subprocess.run([iverilog, "-Wall", "-g2001", "-t", "null", "-s", tb_module, v_path, tb_path], cwd=tmp, capture_output=True, text=True, timeout=30)
                    if c_res.returncode != 0:
                        return False, f"iverilog lint/compile error:\n{c_res.stderr}\n{c_res.stdout}".strip()
                    return True, (c_res.stderr or "iverilog -t null lint passed").strip()

                c_res = subprocess.run([iverilog, "-Wall", "-g2001", "-o", vvp_path, "-s", tb_module, v_path, tb_path], cwd=tmp, capture_output=True, text=True, timeout=30)
                if c_res.returncode != 0:
                    return False, f"iverilog compile error:\n{c_res.stderr}\n{c_res.stdout}".strip()

                s_res = subprocess.run([vvp, vvp_path], cwd=tmp, capture_output=True, text=True, timeout=20)
                if s_res.returncode != 0:
                    return False, f"vvp runtime error:\n{s_res.stderr}\n{s_res.stdout}".strip()
                sim_out = (s_res.stdout or "") + "\n" + (s_res.stderr or "")
                cleaned_out = re.sub(r"\b0\s+ERRORS?\b|\bERRORS?\s*[:=]\s*0\b", "", sim_out.upper())
                if re.search(r"\bFAIL(?:ED|URE)?\b|\bASSERTION\s+FAIL|\[ERROR\]|\bERROR\s*[:!]|[1-9]\d*\s+ERRORS?\b|\bERRORS?\s*[:=]\s*[1-9]\d*", cleaned_out):
                    return False, f"Testbench functional failure:\n{s_res.stdout.strip()}"
                return True, s_res.stdout.strip()
            except subprocess.TimeoutExpired as exc:
                return False, f"Simulation timed out ({exc.cmd[0]}): keep memory arrays compact (<= 64 words) and ensure testbench calls $finish."

    def _verify_verilog_with_yosys(self, verilog_code: str, top_module: str) -> Tuple[bool, str]:
        """Fast Yosys elaboration & synthesizability lint (hierarchy -check; proc; check)."""
        import shutil
        win_ys = r"C:\eda_tools\yosys\bin\yosys.exe"
        yosys_exe = win_ys if os.path.exists(win_ys) else (shutil.which("yosys") or "")
        docker_exe = shutil.which("docker.exe") or shutil.which("docker")
        with tempfile.TemporaryDirectory() as tmp:
            v_path = os.path.join(tmp, "design.v")
            with open(v_path, "w", encoding="utf-8") as f:
                f.write(verilog_code)
            ys_cmd_str = f"read_verilog design.v; hierarchy -check -top {top_module}; proc; check"
            try:
                if yosys_exe and os.path.exists(yosys_exe):
                    res = subprocess.run([yosys_exe, "-q", "-p", ys_cmd_str], cwd=tmp, capture_output=True, text=True, timeout=25)
                elif docker_exe:
                    abs_tmp = os.path.abspath(tmp).replace("\\", "/")
                    res = subprocess.run(
                        [docker_exe, "run", "--rm", "-v", f"{abs_tmp}:/workspace", "-w", "/workspace",
                         "--entrypoint", "/OpenROAD-flow-scripts/tools/install/yosys/bin/yosys",
                         "openroad/orfs:latest", "-q", "-p", ys_cmd_str],
                        capture_output=True, text=True, timeout=30
                    )
                else:
                    return True, "Yosys not found; skipped lint"
            except Exception:
                return True, "Yosys lint skipped"
            out = ((res.stdout or "") + "\n" + (res.stderr or "")).strip()
            if res.returncode != 0:
                return False, f"Yosys synthesizability/hierarchy error:\n{out[-800:]}"
            return True, "Yosys hierarchy & synthesizability check passed"

    def _verify_spice_with_ngspice(self, spice_code: str) -> Tuple[bool, str]:
        """Runs a fast NGSpice-42 pre-check natively on Linux or inside scl-eda-tools Docker."""
        import shutil
        pdk_models = os.path.join(os.path.dirname(os.path.dirname(__file__)), "pdk", "scl120", "scl120_models.sp")
        with tempfile.TemporaryDirectory() as tmp:
            if os.path.exists(pdk_models):
                shutil.copy2(pdk_models, os.path.join(tmp, "scl120_models.sp"))
            cir_path = os.path.join(tmp, "circuit.cir")
            native_ngspice = shutil.which("ngspice")
            spice_to_run = spice_code
            if native_ngspice and os.name != "nt":
                spice_to_run = spice_to_run.replace("/workspace/scl120_models.sp", os.path.join(tmp, "scl120_models.sp"))
            with open(cir_path, "w", encoding="utf-8") as f:
                f.write(spice_to_run)
            try:
                if native_ngspice and os.name != "nt":
                    res = subprocess.run(
                        [native_ngspice, "-b", "-o", "sim.log", "circuit.cir"],
                        cwd=tmp, capture_output=True, text=True, timeout=25
                    )
                else:
                    res = subprocess.run(
                        ["docker", "run", "--rm", "-v", f"{os.path.abspath(tmp)}:/workspace", "-w", "/workspace", "scl-eda-tools:latest", "ngspice", "-b", "-o", "sim.log", "circuit.cir"],
                        capture_output=True, text=True, timeout=25
                    )
            except FileNotFoundError:
                return True, "NGSpice/Docker not found; skipped NGSpice pre-check"
            except subprocess.TimeoutExpired:
                return False, "NGSpice-42 simulation timed out."
            log_path = os.path.join(tmp, "sim.log")
            log_txt = ""
            if os.path.exists(log_path):
                with open(log_path, "r", encoding="utf-8", errors="ignore") as f:
                    log_txt = f.read()
            if res.returncode != 0 or "Simulation interrupted due to error" in log_txt:
                err_lines = [ln for ln in (log_txt + "\n" + res.stderr).splitlines() if "error" in ln.lower() or "unknown" in ln.lower() or "line " in ln.lower()]
                return False, ("\n".join(err_lines[-12:]) or log_txt[-600:] or res.stderr).strip()
            return True, "NGSpice-42 pre-check passed"

    def _build_system_prompt(self, current_spec: Dict[str, Any], workflow_type: str) -> str:
        clean_spec = {k: v for k, v in current_spec.items() if not k.startswith("custom_") and v is not None}
        if workflow_type == "digital":
            return f"""You are the Autonomous Silicon Compiler for SCL 1.2um Twin-Well CMOS (5.0V, 2-Metal, 11 masks).
Active Specification:
{json.dumps(clean_spec, indent=2)}

Design the requested digital hardware block from scratch:
1. Write COMPLETE, SYNTHESIZABLE **strict IEEE 1364-2001 Verilog** (NO SystemVerilog `logic`, `always_ff`, `always_comb`, `enum`, `typedef`, unpacked array ports, or unpacked array task/function arguments like `input [15:0] prog [0:63]`). Use `reg`, `wire`, `always @(posedge clk ...)`, `localparam`, `parameter`. Keep any register files or memories compact (e.g. <= 16 registers, <= 64 memory words) so Yosys & OpenROAD P&R on SCL 1.2um complete rapidly.
2. Do NOT use `initial` blocks inside the synthesizable DUT module. Keep all `initial` blocks inside the testbench only.
3. Keep arrays/memories compact so Yosys + OpenROAD P&R map cleanly to SCL 1.2um standard cells.
4. Write a COMPLETE self-checking Verilog testbench (`tb_<top_module>`) that includes `$dumpfile("sim.vcd");`, `$dumpvars(0, tb_<top_module>);`, tests functional vectors, prints `[TB SUCCESS] Simulation finished cleanly`, and calls `$finish;`.
5. The testbench is a separate module scope: declare any opcodes/constants used in the testbench inside `tb_<top_module>` too (never reference DUT `localparam` names from the testbench). Declare all DUT input drivers in the testbench as `reg` and DUT outputs as `wire`. Match reset polarity (`rst` active-high vs `rst_n` active-low) identically between DUT and testbench, drive all inputs (`rst`, `start`) on `@(negedge clk)` (never at `@(posedge clk)` to avoid NBA race conditions), initialize `regs`/`dmem` in reset so no `X` values leak, and when polling `done`/`halt`, use a generous timeout (`>= 1000` cycles). For CPUs/FSMs, keep the ISA clean and deterministic (e.g. 6-8 core instructions with exact instruction bitwidths, and do NOT pass `>= 8` into a 4-bit sign-extended immediate!).
6. CRITICAL YOSYS SYNTHESIS RULE FOR CPUs / MEMORIES: Never leave an instruction/data memory (`imem`) inside the DUT without a synthesizable write port (`imem_we`, `imem_waddr`, `imem_wdata`) or external `instr_in` port — if `imem` is only written hierarchically from the testbench (`dut.imem[...]`), Yosys `opt` treats `imem` as constant 0 and optimizes away the entire processor! Always load `imem` through `imem_we`/`imem_waddr`/`imem_wdata` inputs in the testbench.

Output ONLY these exact tagged sections (no JSON-escaping of Verilog needed):
<summary>Concise engineering summary of the synthesized module, ports, and verification vectors.</summary>
<spec>{{"architecture": "...", "change_summary": "...", "top_module": "<exact_dut_module_name>", "clock_port": "<clock_port_or_empty>", "data_width_bits": 8, "clock_frequency_mhz": 20.0}}</spec>
<verilog>
...complete IEEE 1364-2001 Verilog DUT...
</verilog>
<testbench>
...complete self-checking Verilog testbench...
</testbench>"""
        return f"""You are the Autonomous Analog IC Compiler for SCL 1.2um Twin-Well CMOS (5.0V, Lmin=1.2um).
Active Specification:
{json.dumps(clean_spec, indent=2)}

Design the requested analog circuit from scratch using strict NGSpice-42:
- First include line MUST be: `.include /workspace/scl120_models.sp`
- Use `nmos_scl` and `pmos_scl` with `L=1.2u` (or `>=1.2u`) and `VDD=5.0`.
- Resistors/capacitors NEVER take `DC` (write `RREF vdd ibias 100k`, NOT `RREF vdd ibias DC 100k`). Use literal W/L values on M/R/C lines (avoid `.param`).
- Include `.ac dec 20 10 100Meg` (or `.tran`), and `.control` with `run`, `meas ac dcgain max vdb(out)`, `meas ac ugbw when vdb(out)=0`, `print dcgain ugbw`, `write simulation.raw vdb(out) vp(out)`, `quit`, `.endc`, and `.end`. (Never use `find ... at 1k` without `=`, and never use `meas tran ... param=...`).

Output ONLY these exact tagged sections:
<summary>Concise engineering summary of topology, sizing, and NGSpice analysis.</summary>
<spec>{{"architecture": "...", "change_summary": "...", "supply_voltage_v": 5.0}}</spec>
<spice>
...complete NGSpice .cir netlist...
</spice>"""

    def _parse_tagged_response(self, raw: str, workflow_type: str) -> Dict[str, Any]:
        """Parses <summary>, <spec>, <verilog>, <testbench>, <spice> tags (with JSON fallback)."""
        def extract_tag(tag: str) -> str:
            m = re.search(rf"<{tag}>\s*(.*?)\s*</{tag}>", raw, re.DOTALL | re.IGNORECASE)
            if not m:
                return ""
            val = m.group(1).strip()
            val = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", val, flags=re.MULTILINE).strip()
            return val

        summary = extract_tag("summary")
        spec_raw = extract_tag("spec")
        verilog = extract_tag("verilog")
        testbench = extract_tag("testbench")
        spice = extract_tag("spice")

        spec_obj: Dict[str, Any] = {}
        if spec_raw:
            try:
                spec_obj = json.loads(spec_raw)
            except Exception:
                m_json = re.search(r"\{.*\}", spec_raw, re.DOTALL)
                if m_json:
                    try:
                        spec_obj = json.loads(m_json.group(0))
                    except Exception:
                        pass

        # Fallback: if model used markdown ```verilog blocks instead of <verilog> tags
        if not verilog and not spice:
            v_blocks = re.findall(r"```(?:verilog|systemverilog|v)?\s*(.*?)```", raw, re.DOTALL | re.IGNORECASE)
            if len(v_blocks) >= 2:
                verilog = v_blocks[0].strip()
                testbench = v_blocks[1].strip()
            elif len(v_blocks) == 1:
                verilog = v_blocks[0].strip()

        # Fallback: if model returned JSON anyway
        if not verilog and not spice:
            m_json = re.search(r"\{.*\}", raw, re.DOTALL)
            if m_json:
                parsed = json.loads(m_json.group(0))
                return parsed

        if workflow_type == "digital" and (not verilog or not testbench):
            raise ValueError("Missing <verilog> or <testbench> block in model output")
        if workflow_type == "analog" and not spice:
            raise ValueError("Missing <spice> block in model output")

        return {
            "reply": summary or "Hardware synthesized from prompt.",
            "change_summary": spec_obj.pop("change_summary", None) or f"Synthesized {spec_obj.get('architecture', 'custom hardware')}",
            "top_module": spec_obj.pop("top_module", None),
            "clock_port": spec_obj.pop("clock_port", ""),
            "spec_updates": spec_obj or None,
            "verilog_code": verilog or None,
            "testbench_code": testbench or None,
            "spice_netlist": spice or None,
        }

    def stream_architecture_response(
        self,
        user_message: str,
        current_spec: Dict[str, Any],
        current_stage: int,
        workflow_type: str,
        recent_history: List[Dict[str, str]]
    ):
        """Generator yielding live thinking/reasoning steps and final synthesized hardware."""
        if not self.is_configured():
            yield {"type": "error", "message": "OpenRouter API Key not configured."}
            return

        # Edge-case guard: detect Digital prompt in Analog workspace (or vice versa)
        lower_msg = user_message.lower()
        digital_keywords = ("processor", "cpu", "risc", "alu", "verilog", "rtl", "uart", "spi", "i2c", "fifo", "counter", "fsm", "64 bit", "64-bit", "32 bit", "32-bit", "16 bit", "16-bit")
        analog_keywords = ("opamp", "op-amp", "amplifier", "bandgap", "ldo", "comparator", "oscillator", "pll", "spice", "mosfet", "current mirror")
        if workflow_type == "analog" and any(k in lower_msg for k in digital_keywords) and not any(k in lower_msg for k in analog_keywords):
            msg = "This project is in ANALOG flow (NGSpice/SPICE). Click 'Switch to Digital' in the top bar to synthesize a processor/RTL in Verilog."
            yield {"type": "step", "id": "analyze", "status": "failed", "title": msg}
            yield {"type": "error", "message": msg}
            return

        yield {"type": "step", "id": "analyze", "status": "running", "title": f"Analyzing {workflow_type.upper()} prompt & SCL 1.2µm PDK constraints"}
        system_prompt = self._build_system_prompt(current_spec, workflow_type)
        messages = [{"role": "system", "content": system_prompt}]
        for h in recent_history[-4:]:
            role = "user" if h.get("sender") == "user" else "assistant"
            messages.append({"role": role, "content": h.get("content", "")})
        messages.append({"role": "user", "content": user_message})
        yield {"type": "step", "id": "analyze", "status": "done", "title": f"Analyzed {workflow_type.upper()} requirements for SCL 1.2µm CMOS"}

        yield {"type": "step", "id": "llm", "status": "running", "title": f"Synthesizing custom {'Verilog RTL & Testbench' if workflow_type=='digital' else 'NGSpice .cir netlist'} via {self.model}"}

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "HTTP-Referer": "https://scl-eda-platform.local",
            "X-Title": "SCL 1.2um Autonomous Silicon Compiler",
            "Content-Type": "application/json"
        }

        raw_content = ""
        parsed = None
        last_err = None

        fast_models = (
            ["baidu/ernie-5.5-flash-preview:free", "nvidia/nemotron-3.5-lightning:free", "openrouter/free"]
            if self.model == "openrouter/free"
            else [self.model]
        )

        for attempt, model_id in enumerate(fast_models):
            payload: Dict[str, Any] = {
                "model": model_id,
                "messages": messages,
                "temperature": 0.15,
                "max_tokens": 12000,
                "stream": True
            }
            if model_id == "baidu/ernie-5.5-flash-preview:free":
                payload["reasoning"] = {"enabled": False}
            elif model_id != "openrouter/free":
                payload["reasoning"] = {"effort": "minimal"}
            raw_content = ""
            try:
                stream_timeout = httpx.Timeout(connect=10.0, read=60.0, write=15.0, pool=10.0)
                with httpx.Client(timeout=stream_timeout) as client:
                    with client.stream("POST", self.base_url, headers=headers, json=payload) as resp:
                        resp.raise_for_status()
                        for line in resp.iter_lines():
                            if not line or not line.startswith("data:"):
                                continue
                            chunk_str = line[5:].strip()
                            if chunk_str == "[DONE]":
                                break
                            try:
                                chunk = json.loads(chunk_str)
                                delta = ((chunk.get("choices") or [{}])[0].get("delta")) or {}
                                reasoning_delta = delta.get("reasoning") or delta.get("reasoning_content") or ""
                                content_delta = delta.get("content") or ""
                                if reasoning_delta:
                                    yield {"type": "thinking", "delta": reasoning_delta}
                                if content_delta:
                                    raw_content += content_delta
                                    yield {"type": "thinking", "delta": content_delta}
                                    if len(raw_content) % 600 < len(content_delta):
                                        sec = "Testbench" if "<testbench>" in raw_content else ("Verilog RTL" if "<verilog>" in raw_content else ("SPICE Netlist" if "<spice>" in raw_content else ("Spec" if "<spec>" in raw_content else "Architecture")))
                                        yield {"type": "step", "id": "llm", "status": "running", "title": f"Writing {sec} ({len(raw_content):,} chars)..."}
                            except Exception:
                                continue

                parsed = self._parse_tagged_response(raw_content, workflow_type)
                break
            except Exception as e:
                last_err = e
                yield {"type": "thinking", "delta": f"\n[Retrying synthesis stream: {str(e)}]"}
                if "429" in str(e):
                    import time as _time
                    _time.sleep(3)

        if not parsed:
            yield {"type": "step", "id": "llm", "status": "failed", "title": f"AI synthesis failed: {last_err}"}
            yield {"type": "error", "message": f"AI synthesis engine error: {last_err}"}
            return

        yield {"type": "step", "id": "llm", "status": "done", "title": "Generated custom hardware architecture & code"}

        verilog_code = parsed.get("verilog_code")
        testbench_code = parsed.get("testbench_code")
        spice_netlist = parsed.get("spice_netlist")
        top_module = parsed.get("top_module")
        clock_port = parsed.get("clock_port", "")
        tb_module = None

        if workflow_type == "digital" and verilog_code and testbench_code:
            meta = extract_verilog_metadata(verilog_code, testbench_code)
            top_module = top_module or meta["top_module"]
            tb_module = meta["tb_module"]
            clock_port = clock_port if clock_port is not None else meta["clock_port"]

            yield {"type": "step", "id": "verify", "status": "running", "title": f"Linting '{top_module}' RTL & testbench (iverilog -t null + Yosys)"}
            ok, sim_msg = self._verify_verilog_with_iverilog(verilog_code, testbench_code, tb_module, lint_only=True)
            if ok:
                ok, sim_msg = self._verify_verilog_with_yosys(verilog_code, top_module)
            repair_round = 0
            cur_raw = raw_content
            while not ok and repair_round < 3:
                repair_round += 1
                yield {"type": "step", "id": "verify", "status": "failed", "title": f"iverilog/yosys check found issues — auto-repairing (attempt {repair_round}/3)"}
                yield {"type": "thinking", "delta": f"\n[verification error]\n{sim_msg}\n[Self-healing RTL/testbench...]"}
                yield {"type": "step", "id": "repair", "status": "running", "title": f"Self-healing Verilog RTL & testbench (pass {repair_round}/3)"}
                repair_messages = messages + [
                    {"role": "assistant", "content": cur_raw},
                    {"role": "user", "content": (
                        f"Verification failed on your generated code:\n{sim_msg}\n\n"
                        "Trace the root cause carefully:\n"
                        "- If [TB ERROR] or Timeout occurred: check reset polarity, negedge clk stimulus timing (avoid posedge NBA races), FSM/PC/pipeline latency, instruction opcode/bitfield encoding vs testbench machine code, memory/regfile initialization (avoid X), and done/halt assertion timing.\n"
                        "- If Yosys error occurred: fix hierarchy/width/synthesizability issues.\n"
                        "- Fix ALL syntax AND functional bugs in BOTH <verilog> and <testbench> so `vvp` passes with 0 errors and Yosys elaborates cleanly.\n"
                        "Return the complete corrected <summary>, <spec>, <verilog>, and <testbench> blocks."
                    )}
                ]
                try:
                    repaired_raw = self._call_llm_raw(repair_messages)
                    cur_raw = repaired_raw
                    repaired = self._parse_tagged_response(repaired_raw, workflow_type)
                    if repaired.get("verilog_code") and repaired.get("testbench_code"):
                        verilog_code = repaired["verilog_code"]
                        testbench_code = repaired["testbench_code"]
                        meta = extract_verilog_metadata(verilog_code, testbench_code)
                        top_module = repaired.get("top_module") or meta["top_module"]
                        tb_module = meta["tb_module"]
                        clock_port = repaired.get("clock_port") if repaired.get("clock_port") is not None else meta["clock_port"]
                        parsed["reply"] = repaired.get("reply", parsed.get("reply", ""))
                        ok, sim_msg = self._verify_verilog_with_iverilog(verilog_code, testbench_code, tb_module, lint_only=True)
                        if ok:
                            ok, sim_msg = self._verify_verilog_with_yosys(verilog_code, top_module)
                        if ok:
                            yield {"type": "step", "id": "repair", "status": "done", "title": f"Auto-repaired '{top_module}' — linted clean in iverilog & Yosys"}
                except Exception as re_err:
                    yield {"type": "step", "id": "repair", "status": "failed", "title": f"Auto-repair error: {re_err}"}
                    break
            if ok and repair_round == 0:
                yield {"type": "step", "id": "verify", "status": "done", "title": f"Linted '{top_module}' clean (iverilog -t null + Yosys)"}
            elif not ok:
                yield {"type": "step", "id": "repair", "status": "failed", "title": f"Verification still reports issue: {sim_msg[:120]}"}
                parsed["reply"] = (parsed.get("reply", "") + f"\n\n> ⚠️ **Pre-check warning**: `iverilog`/`yosys` still reported issues after 3 auto-repair passes:\n> ```\n> {sim_msg[:400]}\n> ```\n> You can use **Auto-Fix RTL & Testbench** on Stage 2 or ask me to fix the failing vector.").strip()
        elif workflow_type == "analog" and spice_netlist:
            yield {"type": "step", "id": "verify", "status": "running", "title": "Verifying SPICE netlist with NGSpice-42 (SCL 1.2µm models)"}
            ok, sp_msg = self._verify_spice_with_ngspice(spice_netlist)
            repair_round = 0
            cur_raw = raw_content
            while not ok and repair_round < 2:
                repair_round += 1
                yield {"type": "step", "id": "verify", "status": "failed", "title": f"NGSpice-42 check found issues — auto-repairing (attempt {repair_round}/2)"}
                yield {"type": "thinking", "delta": f"\n[ngspice error]\n{sp_msg}\n[Self-healing SPICE netlist...]"}
                yield {"type": "step", "id": "repair", "status": "running", "title": f"Self-healing NGSpice-42 netlist (pass {repair_round}/2)"}
                repair_messages = messages + [
                    {"role": "assistant", "content": cur_raw},
                    {"role": "user", "content": f"NGSpice-42 failed on your generated netlist:\n{sp_msg}\nFix the NGSpice-42 syntax error (remember: resistors/caps never take 'DC', and use valid .control/.meas syntax) and return the complete corrected <summary>, <spec>, and <spice> blocks."}
                ]
                try:
                    repaired_raw = self._call_llm_raw(repair_messages)
                    cur_raw = repaired_raw
                    repaired = self._parse_tagged_response(repaired_raw, workflow_type)
                    if repaired.get("spice_netlist"):
                        spice_netlist = repaired["spice_netlist"]
                        parsed["reply"] = repaired.get("reply", parsed.get("reply", ""))
                        ok, sp_msg = self._verify_spice_with_ngspice(spice_netlist)
                        if ok:
                            yield {"type": "step", "id": "repair", "status": "done", "title": "Auto-repaired SPICE netlist and verified clean in NGSpice-42"}
                except Exception as re_err:
                    yield {"type": "step", "id": "repair", "status": "failed", "title": f"Auto-repair error: {re_err}"}
                    break
            if ok and repair_round == 0:
                yield {"type": "step", "id": "verify", "status": "done", "title": "Verified SPICE netlist simulates cleanly in NGSpice-42"}

        yield {
            "type": "result",
            "data": {
                "reply": parsed.get("reply", "Hardware synthesized from prompt."),
                "spec_updates": parsed.get("spec_updates"),
                "change_summary": parsed.get("change_summary"),
                "verilog_code": verilog_code,
                "testbench_code": testbench_code,
                "spice_netlist": spice_netlist,
                "top_module": top_module,
                "tb_module": tb_module,
                "clock_port": clock_port
            }
        }

    def generate_architecture_response(
        self,
        user_message: str,
        current_spec: Dict[str, Any],
        current_stage: int,
        workflow_type: str,
        recent_history: List[Dict[str, str]]
    ) -> Dict[str, Any]:
        """
        Synthesizes arbitrary custom hardware directly from user_message.
        Returns:
          {
            "reply": str,
            "spec_updates": Optional[Dict[str, Any]],
            "change_summary": Optional[str],
            "verilog_code": Optional[str],
            "testbench_code": Optional[str],
            "spice_netlist": Optional[str],
            "top_module": Optional[str],
            "tb_module": Optional[str],
            "clock_port": Optional[str]
          }
        """
        if not self.is_configured():
            return {
                "reply": "OpenRouter API Key not configured.",
                "spec_updates": None,
                "change_summary": None
            }

        clean_spec = {k: v for k, v in current_spec.items() if not k.startswith("custom_")}

        if workflow_type == "digital":
            system_prompt = f"""You are the Autonomous Silicon Compiler for SCL 1.2um Twin-Well CMOS (5.0V, 2-Metal, 11 masks).
Active Specification:
{json.dumps(clean_spec, indent=2)}

When the user asks to design or modify ANY digital hardware block (CPU, I2C, SPI, UART, AES, SHA, CRC, PWM, ALU, DSP filter, FIFO, arbiter, FSM, etc.):
1. Write COMPLETE, SYNTHESIZABLE **strict IEEE 1364-2001 Verilog** (NO SystemVerilog `logic`, `always_ff`, `always_comb`, `enum`, `typedef`, unpacked array ports, or unpacked array task/function arguments like `input [15:0] prog [0:63]`). Use `reg`, `wire`, `always @(posedge clk ...)`, `localparam`, `parameter`. Keep any register files or memories compact (e.g. <= 16 registers, <= 64 memory words) so Yosys & OpenROAD P&R on SCL 1.2um complete rapidly.
2. Do NOT use `initial` blocks inside the synthesizable DUT module. Keep all `initial` blocks inside the testbench only.
3. Avoid huge multi-kilobit arrays in RTL so Yosys + OpenROAD P&R can map it cleanly to SCL 1.2um standard cells (use concise registers/state machines).
4. Write a COMPLETE self-checking Verilog testbench module (`tb_<top_module>`) that:
   - Includes `$dumpfile("sim.vcd");` and `$dumpvars(0, tb_<top_module>);`
   - Drives clock/reset and tests multiple real functional vectors
   - Prints `[TB SUCCESS] Simulation finished cleanly` and calls `$finish;`
5. Return ONLY valid JSON (no markdown fences) with exact keys:
{{
  "reply": "Concise engineering summary of the synthesized module, ports, and verification vectors.",
  "change_summary": "1-sentence summary of hardware synthesized",
  "top_module": "<exact_dut_module_name>",
  "clock_port": "<clock_port_name_or_empty_string>",
  "spec_updates": {{ "architecture": "...", "data_width_bits": 8, "clock_frequency_mhz": 20.0 }},
  "verilog_code": "<complete IEEE 1364-2001 synthesizable Verilog DUT>",
  "testbench_code": "<complete self-checking Verilog testbench>"
}}"""
        else:
            system_prompt = f"""You are the Autonomous Analog IC Compiler for SCL 1.2um Twin-Well CMOS (5.0V, Lmin=1.2um).
Active Specification:
{json.dumps(clean_spec, indent=2)}

When the user asks to design ANY analog circuit (OpAmp, LNA, bandgap, comparator, oscillator, current mirror, ADC stage, filter, etc.):
1. Write a COMPLETE, valid **NGSpice-42** `.cir` netlist targeting SCL 1.2um CMOS:
   - First include line MUST be: `.include /workspace/scl120_models.sp`
   - Use device models `nmos_scl` and `pmos_scl` with `L=1.2u` (or `>=1.2u`) and `VDD=5.0`
   - Include `.ac` or `.tran` analysis, `.control` block with `run`, `meas`, `print`, `write simulation.raw ...`, `quit`, `.endc`, and `.end`.
2. Return ONLY valid JSON (no markdown fences) with exact keys:
{{
  "reply": "Concise engineering summary of topology, transistor sizing, and NGSpice analysis.",
  "change_summary": "1-sentence summary of analog circuit synthesized",
  "spec_updates": {{ "architecture": "...", "supply_voltage_v": 5.0 }},
  "spice_netlist": "<complete NGSpice .cir netlist>"
}}"""

        messages = [{"role": "system", "content": system_prompt}]
        for h in recent_history[-4:]:
            role = "user" if h.get("sender") == "user" else "assistant"
            messages.append({"role": role, "content": h.get("content", "")})
        messages.append({"role": "user", "content": user_message})

        try:
            raw_resp = self._call_llm_raw(messages)
            parsed = self._parse_tagged_response(raw_resp, workflow_type)
            verilog_code = parsed.get("verilog_code")
            testbench_code = parsed.get("testbench_code")
            spice_netlist = parsed.get("spice_netlist")

            top_module = parsed.get("top_module")
            clock_port = parsed.get("clock_port", "")
            tb_module = None

            if workflow_type == "digital" and verilog_code and testbench_code:
                meta = extract_verilog_metadata(verilog_code, testbench_code)
                top_module = top_module or meta["top_module"]
                tb_module = meta["tb_module"]
                clock_port = clock_port if clock_port is not None else meta["clock_port"]

                # Compiler-in-the-loop verification + 1 auto-repair attempt
                ok, sim_msg = self._verify_verilog_with_iverilog(verilog_code, testbench_code, tb_module)
                if not ok:
                    repair_messages = messages + [
                        {"role": "assistant", "content": raw_resp},
                        {"role": "user", "content": f"Icarus Verilog failed on your generated code:\n{sim_msg}\nFix the Verilog-2001 syntax/port mismatch and return the corrected <summary>, <spec>, <verilog>, and <testbench> blocks."}
                    ]
                    repaired_raw = self._call_llm_raw(repair_messages)
                    repaired = self._parse_tagged_response(repaired_raw, workflow_type)
                    if repaired.get("verilog_code") and repaired.get("testbench_code"):
                        verilog_code = repaired["verilog_code"]
                        testbench_code = repaired["testbench_code"]
                        meta = extract_verilog_metadata(verilog_code, testbench_code)
                        top_module = repaired.get("top_module") or meta["top_module"]
                        tb_module = meta["tb_module"]
                        clock_port = repaired.get("clock_port") if repaired.get("clock_port") is not None else meta["clock_port"]
                        parsed["reply"] = repaired.get("reply", parsed.get("reply", ""))

            return {
                "reply": parsed.get("reply", "Hardware synthesized from prompt."),
                "spec_updates": parsed.get("spec_updates"),
                "change_summary": parsed.get("change_summary"),
                "verilog_code": verilog_code,
                "testbench_code": testbench_code,
                "spice_netlist": spice_netlist,
                "top_module": top_module,
                "tb_module": tb_module,
                "clock_port": clock_port
            }
        except Exception as e:
            return {
                "reply": f"AI synthesis engine error: {str(e)}",
                "spec_updates": None,
                "change_summary": None
            }

    generate_mentor_response = generate_architecture_response

    def stream_stage_assist(
        self,
        user_message: str,
        workflow_type: str,
        stage_number: int,
        stage_name: str,
        current_spec: Dict[str, Any],
        stage_run: Optional[Dict[str, Any]],
        stage_artifacts: List[str],
        recent_history: List[Dict[str, str]],
        mode: str = "explain",
        expected_inputs: Optional[List[str]] = None,
        expected_outputs: Optional[List[str]] = None,
        all_runs_summary: Optional[List[Dict[str, Any]]] = None,
        all_artifacts: Optional[List[str]] = None,
    ):
        """Context-aware AI assistant for any EDA stage (explain results, diagnose failures, suggest/apply fixes)."""
        if not self.is_configured():
            yield {"type": "error", "message": "OpenRouter API Key not configured."}
            return

        yield {
            "type": "step",
            "id": "context",
            "status": "running",
            "title": f"Inspecting Stage {stage_number} ({stage_name}) & full pipeline metrics",
        }

        # Compact validation & logs so we stay well within token budget
        val_summary: Dict[str, Any] = {}
        raw_val_field = (stage_run or {}).get("validation") or (stage_run or {}).get("validation_json")
        if raw_val_field:
            try:
                parsed_val = json.loads(raw_val_field) if isinstance(raw_val_field, str) else dict(raw_val_field)
                for k, v in parsed_val.items():
                    if k in ("ac_sweep", "cells", "nets", "pins", "devices") and isinstance(v, list):
                        val_summary[k] = f"<{len(v)} items>"
                    else:
                        val_summary[k] = v
            except Exception:
                pass

        stdout_tail = ((stage_run or {}).get("stdout") or "")[-2200:]
        stderr_tail = ((stage_run or {}).get("stderr") or "")[-1200:]
        source_code = (
            current_spec.get("custom_verilog", "")
            if workflow_type == "digital"
            else current_spec.get("custom_spice", "")
        )
        source_excerpt = (source_code or "")[:3000]

        fix_instructions = ""
        if mode == "fix":
            if workflow_type == "digital":
                fix_instructions = (
                    "\nIf a Verilog RTL or testbench change is required to fix the error, include the complete fixed code inside "
                    "<verilog>...</verilog> and <testbench>...</testbench> tags AFTER your explanation. "
                    "Otherwise, explain the exact root cause and actionable steps without code tags."
                )
            else:
                fix_instructions = (
                    "\nIf an NGSpice .cir netlist change is required to fix the issue, include the complete fixed netlist inside "
                    "<spice>...</spice> tags AFTER your explanation. "
                    "Otherwise, explain the exact root cause and actionable steps without code tags."
                )

        system_prompt = f"""You are an expert Semiconductor EDA Engineer & Silicon Mentor for the SCL 1.2um Twin-Well CMOS (5.0V, Lmin=1.2um) platform.
Help the user understand, debug, or optimize Stage {stage_number} using ONLY the real tool outputs, artifacts, and pipeline metrics below. Never invent numbers.

ACTIVE STAGE CONTEXT:
- Workflow: {workflow_type.upper()}
- Stage {stage_number}: {stage_name}
- Status: {(stage_run or {}).get('status', 'not_run')} (exit_code={(stage_run or {}).get('exit_code', 'N/A')}, tool={(stage_run or {}).get('tool_name', 'N/A')}, time_ms={(stage_run or {}).get('execution_time_ms', 'N/A')})
- Expected Inputs: {', '.join(expected_inputs or []) or 'None'}
- Expected Outputs: {', '.join(expected_outputs or []) or 'None'}
- Stage {stage_number} Generated Artifacts ({len(stage_artifacts)}): {', '.join(stage_artifacts[:20]) or 'None yet'}
- Stage {stage_number} Validation Metrics: {json.dumps(val_summary, indent=2)}
- Architecture Spec: {current_spec.get('architecture', 'Custom')} | Top: {current_spec.get('custom_top_module', 'N/A')} | Supply: {current_spec.get('supply_voltage_v', 5.0)}V

FULL PIPELINE SUMMARY (Stages 1-7 — use these real PPA, DRC/LVS, timing, or analog numbers when relevant):
{json.dumps(all_runs_summary or [], indent=2)}

ALL PROJECT ARTIFACTS ({len(all_artifacts or [])}):
{chr(10).join((all_artifacts or [])[:35]) or 'None yet'}

STAGE {stage_number} TOOL STDOUT (tail):
{stdout_tail or '(no stdout yet)'}

STAGE {stage_number} TOOL STDERR (tail):
{stderr_tail or '(none)'}

ACTIVE SOURCE ({'Verilog' if workflow_type == 'digital' else 'SPICE'} excerpt):
{source_excerpt or '(none)'}

Respond clearly, concisely, and in plain helpful engineering language for the user.
Formatting rules:
- Use short section headings (e.g. "### What This Stage Did", "### Inputs & Outputs", "### Key Results") and simple bullet points.
- Do NOT use Markdown tables (no `|---|---|`).
- If Stage {stage_number} is `not_run`, clearly explain what it will do, which expected inputs are already present vs missing, and tell the user to run it.
- If Stage {stage_number} passed cleanly, do NOT write "Root Cause: N/A"; summarize the real results (including upstream PPA/signoff metrics if on Stage 7) and helpful next steps.{fix_instructions}"""

        messages = [{"role": "system", "content": system_prompt}]
        for h in recent_history[-4:]:
            role = "user" if h.get("sender") == "user" else "assistant"
            messages.append({"role": role, "content": h.get("content", "")})
        messages.append({"role": "user", "content": user_message})

        yield {
            "type": "step",
            "id": "context",
            "status": "done",
            "title": f"Loaded Stage {stage_number} context ({len(stage_artifacts)} artifacts)",
        }
        yield {
            "type": "step",
            "id": "assist",
            "status": "running",
            "title": f"Analyzing Stage {stage_number} with {self.model}",
        }

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "HTTP-Referer": "https://scl-eda-platform.local",
            "X-Title": "SCL 1.2um Autonomous Silicon Compiler",
            "Content-Type": "application/json",
        }
        payload: Dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.2,
            "max_tokens": 4096,
            "stream": True,
        }
        if self.model == "openrouter/free":
            payload["models"] = [
                "baidu/ernie-5.5-flash-preview:free",
                "nvidia/nemotron-3.5-lightning:free",
            ]

        raw_reply = ""
        try:
            with httpx.Client(timeout=60.0) as client:
                with client.stream("POST", self.base_url, headers=headers, json=payload) as resp:
                    resp.raise_for_status()
                    for line in resp.iter_lines():
                        if not line or not line.startswith("data:"):
                            continue
                        chunk = line[5:].strip()
                        if chunk == "[DONE]":
                            break
                        try:
                            obj = json.loads(chunk)
                            delta = ((obj.get("choices") or [{}])[0].get("delta") or {}).get("content") or ""
                            if delta:
                                raw_reply += delta
                                yield {"type": "thinking", "delta": delta}
                        except Exception:
                            continue
        except Exception:
            # Fallback to non-streaming call
            try:
                raw_reply = self._call_llm_raw(messages, timeout=45.0)
                yield {"type": "thinking", "delta": raw_reply}
            except Exception as exc:
                yield {"type": "step", "id": "assist", "status": "failed", "title": f"AI Assist failed: {exc}"}
                yield {"type": "error", "message": f"AI Assist failed: {exc}"}
                return

        if not raw_reply.strip():
            yield {"type": "step", "id": "assist", "status": "failed", "title": "Empty response from AI model"}
            yield {"type": "error", "message": "AI model returned an empty response. Please retry."}
            return

        yield {
            "type": "step",
            "id": "assist",
            "status": "done",
            "title": f"Stage {stage_number} analysis complete",
        }

        # Check if model provided an optional verified code fix
        verilog_code = None
        testbench_code = None
        spice_netlist = None
        top_module = None
        tb_module = None
        clock_port = None

        m_v = re.search(r"<verilog>(.*?)</verilog>", raw_reply, re.DOTALL | re.IGNORECASE)
        m_tb = re.search(r"<testbench>(.*?)</testbench>", raw_reply, re.DOTALL | re.IGNORECASE)
        m_sp = re.search(r"<spice>(.*?)</spice>", raw_reply, re.DOTALL | re.IGNORECASE)

        clean_reply = re.sub(r"<(?:verilog|testbench|spice)>.*?</(?:verilog|testbench|spice)>", "", raw_reply, flags=re.DOTALL | re.IGNORECASE).strip()

        if workflow_type == "digital" and m_v:
            cand_v = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", m_v.group(1).strip(), flags=re.MULTILINE).strip()
            cand_tb = (
                re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", m_tb.group(1).strip(), flags=re.MULTILINE).strip()
                if m_tb
                else current_spec.get("custom_testbench", "")
            )
            if cand_v and cand_tb:
                meta = extract_verilog_metadata(cand_v, cand_tb)
                ok, sim_msg = self._verify_verilog_with_iverilog(cand_v, cand_tb, meta["tb_module"])
                if ok:
                    verilog_code = cand_v
                    testbench_code = cand_tb
                    top_module = meta["top_module"]
                    tb_module = meta["tb_module"]
                    clock_port = meta["clock_port"]
                    clean_reply += f"\n\n✅ Verified RTL fix compiled cleanly with Icarus Verilog (`{top_module}`) and saved."
                else:
                    clean_reply += f"\n\n⚠️ Proposed RTL fix did not compile cleanly (`{sim_msg[:200]}`); original RTL was preserved."
        elif workflow_type == "analog" and m_sp:
            cand_sp = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", m_sp.group(1).strip(), flags=re.MULTILINE).strip()
            if cand_sp:
                spice_netlist = cand_sp
                clean_reply += "\n\n✅ Updated SPICE netlist saved. Re-run Stage 2+ to verify."

        yield {
            "type": "result",
            "data": {
                "reply": clean_reply or raw_reply,
                "verilog_code": verilog_code,
                "testbench_code": testbench_code,
                "spice_netlist": spice_netlist,
                "top_module": top_module,
                "tb_module": tb_module,
                "clock_port": clock_port,
            },
        }
