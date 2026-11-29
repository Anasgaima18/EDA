import os
import subprocess
import time
from typing import Dict, Any, List
from orchestration.adapters import ToolExecutionResult, compute_sha256

class NGSpiceAdapter:
    """Analog Stage 2 & 6 simulation adapter using NGSpice."""
    def __init__(self, scl_models_path: str = r"C:\eda_tools\scl120_models.sp"):
        self.scl_models_path = scl_models_path

    def run_simulation(self, work_dir: str, spice_netlist_path: str, timeout_sec: int = 60) -> ToolExecutionResult:
        start_time = time.time()
        raw_out = os.path.join(work_dir, "simulation.raw")
        log_out = os.path.join(work_dir, "simulation.log")

        # Check if native ngspice or docker ngspice is available
        has_native = subprocess.run(["where.exe", "ngspice"], capture_output=True, text=True).returncode == 0

        if has_native:
            cmd = ["ngspice", "-b", "-r", raw_out, "-o", log_out, spice_netlist_path]
            try:
                res = subprocess.run(cmd, cwd=work_dir, capture_output=True, text=True, timeout=timeout_sec)
                passed = res.returncode == 0
                stdout = res.stdout
                stderr = res.stderr
            except Exception as e:
                return ToolExecutionResult(
                    tool_name="NGSpice",
                    status="failed",
                    exit_code=-1,
                    stdout="",
                    stderr=str(e),
                    execution_time_ms=int((time.time() - start_time) * 1000),
                    artifacts_generated=[],
                    validation={"passed": False, "reason": "Execution error"}
                )
        else:
            # Run via Docker container if installed
            abs_work_dir = os.path.abspath(work_dir).replace("\\", "/")
            netlist_name = os.path.basename(spice_netlist_path)
            cmd = [
                "docker", "run", "--rm",
                "-v", f"{abs_work_dir}:/workspace",
                "-w", "/workspace",
                "hdlc/ngspice:latest",
                "ngspice", "-b", "-r", "simulation.raw", "-o", "simulation.log", netlist_name
            ]
            try:
                res = subprocess.run(cmd, cwd=work_dir, capture_output=True, text=True, timeout=timeout_sec)
                passed = res.returncode == 0
                stdout = res.stdout
                stderr = res.stderr
            except Exception as e:
                return ToolExecutionResult(
                    tool_name="NGSpice (Container)",
                    status="failed",
                    exit_code=-1,
                    stdout="",
                    stderr=str(e),
                    execution_time_ms=int((time.time() - start_time) * 1000),
                    artifacts_generated=[],
                    validation={"passed": False, "reason": "Docker execution error"}
                )

        exec_time = int((time.time() - start_time) * 1000)
        artifacts = []
        for p, a_type in [(raw_out, "raw"), (log_out, "log")]:
            if os.path.exists(p) and os.path.getsize(p) > 0:
                artifacts.append({
                    "name": os.path.basename(p),
                    "type": a_type,
                    "path": p,
                    "size_bytes": os.path.getsize(p),
                    "sha256": compute_sha256(p)
                })

        return ToolExecutionResult(
            tool_name="NGSpice (SCL 1.2µm Analog Simulation)",
            status="passed" if passed else "failed",
            exit_code=res.returncode,
            stdout=stdout,
            stderr=stderr,
            execution_time_ms=exec_time,
            artifacts_generated=artifacts,
            validation={"passed": passed, "scl_models": self.scl_models_path}
        )
