import os
import json
import time
from dotenv import load_dotenv
load_dotenv('.env')

from backend.service import EDAPlatformService

def run_16bit_processor_flow():
    print("=" * 70)
    print("STARTING END-TO-END FLOW: 16-Bit RISC CPU on SCL 1.2µm CMOS")
    print("=" * 70)

    service = EDAPlatformService()

    # 1. Initialize project
    print("\n[STEP 1] Initializing Project & Architecture Planning...")
    proj = service.create_project("16-Bit RISC Processor", "Harvard 16-bit CPU targeting SCL 1.2um CMOS node", "digital")
    proj_id = proj["id"]
    print(f"Project Created: ID={proj_id}, Workflow={proj['workflow_type'].upper()}")

    # 2. User conversation to configure 16-bit datapath & ISA
    print("\n[STEP 2] Conversational Specification Update (User Prompt: 'build a 16 bit processor')...")
    user_prompt = "Build a 16 bit processor with datapath width of 16-bit, accumulator, and hardware ALU"
    chat_state = service.process_user_message(proj_id, user_prompt)
    
    # Directly update structured spec to 16-bit
    latest_spec = chat_state["specification"]
    latest_spec["data_width_bits"] = 16
    latest_spec["address_width_bits"] = 8
    latest_spec["architecture"] = "16-Bit RISC Processor"
    if "MUL" not in latest_spec.get("instruction_set", []):
        latest_spec["instruction_set"].append("MUL")

    # Save revision 2
    from backend.database import get_db
    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO specifications (id, project_id, revision_number, spec_data, change_summary, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (str(time.time()), proj_id, 2, json.dumps(latest_spec), "Configured 16-bit datapath and address registers", "2026-11-24T01:26:00Z")
    )
    conn.commit()
    conn.close()

    print(f"Active Specification (Rev 2):")
    print(f" - Architecture: {latest_spec['architecture']}")
    print(f" - Data Width: {latest_spec['data_width_bits']} bits")
    print(f" - Address Width: {latest_spec['address_width_bits']} bits")
    print(f" - Instruction Set: {latest_spec['instruction_set']}")
    print(f" - Technology: {latest_spec['technology_node']} (5.0V)")

    # 3. Stage 1: RTL Coding
    print("\n[STEP 3] Executing Stage 1: RTL Coding & Verilog Generation...")
    s1 = service.execute_stage(proj_id, 1)
    s1_run = s1["runs"][0]
    print(f"Stage 1 Result: Status={s1_run['status'].upper()} (Exit {s1_run['exit_code']})")
    s1_arts = [a["name"] for a in s1["artifacts"] if a["stage_number"] == 1]
    print(f"Generated RTL Artifacts: {s1_arts}")

    # 4. Stage 2: Simulation with Icarus Verilog
    print("\n[STEP 4] Executing Stage 2: Simulation (Native Icarus Verilog 10.2)...")
    s2 = service.execute_stage(proj_id, 2)
    s2_run = s2["runs"][0]
    print(f"Stage 2 Result: Status={s2_run['status'].upper()} (Exit {s2_run['exit_code']})")
    print(f"Simulation Log Output:\n{s2_run['stdout'].strip()}")
    s2_arts = [a["name"] for a in s2["artifacts"] if a["stage_number"] == 2]
    print(f"Simulation Waveform Artifacts: {s2_arts}")

    # 5. Stage 3: Design Synthesis with Yosys on SCL 1.2um Liberty
    print("\n[STEP 5] Executing Stage 3: Design Synthesis (Native Yosys 0.9 + scl120_stdcells.lib)...")
    s3 = service.execute_stage(proj_id, 3)
    s3_run = s3["runs"][0]
    print(f"Stage 3 Result: Status={s3_run['status'].upper()} (Exit {s3_run['exit_code']})")
    
    val = json.loads(s3_run["validation"]) if s3_run["validation"] else {}
    print(f"Mapped SCL 1.2µm Standard Cells: {val.get('total_standard_cells', 'N/A')}")
    s3_arts = [a["name"] for a in s3["artifacts"] if a["stage_number"] == 3]
    print(f"Synthesized Netlist Artifacts: {s3_arts}")

    # 6. Stage 4: Placement & Routing via Docker
    print("\n[STEP 6] Executing Stage 4: Placement and Routing (OpenROAD)...")
    s4 = service.execute_stage(proj_id, 4)
    s4_run = s4["runs"][0]
    print(f"Stage 4 Result: Status={s4_run['status'].upper()} | Engine: {s4_run['tool_name']}")
    if s4_run['stderr']:
        print(f"Output / Status Message:\n{s4_run['stderr'][:200]}")

    print("\n" + "=" * 70)
    print("16-BIT PROCESSOR PIPELINE RUN COMPLETE")
    print("=" * 70)

if __name__ == "__main__":
    run_16bit_processor_flow()
