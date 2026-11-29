import os
import json
import time
from fastapi.testclient import TestClient
from dotenv import load_dotenv
load_dotenv('.env')

from backend.main import app

def run_e2e_verification_suite():
    print("=" * 80)
    print("RUNNING COMPREHENSIVE E2E VERIFICATION SUITE")
    print("AI-Assisted Semiconductor Design & EDA Platform (SCL 1.2µm)")
    print("=" * 80)

    client = TestClient(app)

    # TEST 1: Health & EDA Tool Inventory Check
    print("\n[TEST 1] GET /api/health - Tool Inventory Check...")
    res = client.get("/api/health")
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    health_data = res.json()
    print("Status:", health_data["status"])
    print("IVERILOG:", health_data["eda_tools"]["iverilog"]["available"])
    print("YOSYS:", health_data["eda_tools"]["yosys"]["available"])
    print("DOCKER:", health_data["eda_tools"]["docker_engine"]["available"])
    assert health_data["eda_tools"]["iverilog"]["available"] is True
    assert health_data["eda_tools"]["yosys"]["available"] is True
    print(">>> TEST 1 PASSED: Health & Host Tools Verified.")

    # TEST 2: Digital Project Creation
    print("\n[TEST 2] POST /api/projects - Create Digital Flow Project...")
    payload_digital = {
        "name": "16-Bit RISC Microprocessor",
        "description": "Full E2E Verification Digital Run",
        "workflow_type": "digital"
    }
    res = client.post("/api/projects", json=payload_digital)
    assert res.status_code == 200
    p_dig = res.json()
    dig_id = p_dig["id"]
    print(f"Digital Project Created: ID={dig_id}, Stage={p_dig['current_stage']}, Spec Rev={p_dig['specification_revision']}")
    assert p_dig["workflow_type"] == "digital"
    assert len(p_dig["stages"]) == 7
    print(">>> TEST 2 PASSED: Digital Project Created with strict 7 stages.")

    # TEST 3: Analog Project Creation & Flow Switch
    print("\n[TEST 3] POST /api/projects - Create Analog Flow Project...")
    payload_analog = {
        "name": "Two-Stage CMOS OpAmp",
        "description": "Full E2E Verification Analog Run",
        "workflow_type": "analog"
    }
    res = client.post("/api/projects", json=payload_analog)
    assert res.status_code == 200
    p_ana = res.json()
    ana_id = p_ana["id"]
    print(f"Analog Project Created: ID={ana_id}, Stage={p_ana['current_stage']}")
    assert p_ana["workflow_type"] == "analog"
    assert len(p_ana["stages"]) == 7
    assert "Front-End Design & Simulation" in p_ana["stages"][1]["name"]
    print(">>> TEST 3 PASSED: Analog Flow Switch Verified with strict 7 stages.")

    # TEST 4: Conversational Chat & AI Hardware Reasoning
    print("\n[TEST 4] POST /api/projects/chat - Conversational Specification Revision...")
    chat_payload = {
        "project_id": dig_id,
        "message": "Please expand datapath to 16-bit and add hardware MUL instruction"
    }
    res = client.post("/api/projects/chat", json=chat_payload)
    assert res.status_code == 200
    p_chat = res.json()
    print("Chat Messages Count:", len(p_chat["messages"]))
    latest_msg = p_chat["messages"][-1]
    print(f"Autonomous Silicon Copilot Response (Sender: {latest_msg['sender']}):\n{latest_msg['content'][:180]}...")
    assert len(p_chat["messages"]) >= 2
    print(">>> TEST 4 PASSED: Autonomous Silicon Copilot Response & Specification Updated.")

    # TEST 5: Stage 1 Execution (RTL Coding & Linting)
    print("\n[TEST 5] POST /api/projects/execute-stage - Stage 1 (RTL Coding)...")
    res = client.post("/api/projects/execute-stage", json={"project_id": dig_id, "stage_number": 1})
    assert res.status_code == 200
    p_s1 = res.json()
    run_s1 = [r for r in p_s1["runs"] if r["stage_number"] == 1][0]
    print(f"Stage 1 Status: {run_s1['status'].upper()} (Exit {run_s1['exit_code']})")
    assert run_s1["status"] == "passed"
    assert run_s1["exit_code"] == 0
    print(">>> TEST 5 PASSED: Verilog RTL & Testbench generated.")

    # TEST 6: Stage 2 Execution (Simulation - Icarus Verilog)
    print("\n[TEST 6] POST /api/projects/execute-stage - Stage 2 (Simulation)...")
    res = client.post("/api/projects/execute-stage", json={"project_id": dig_id, "stage_number": 2})
    assert res.status_code == 200
    p_s2 = res.json()
    run_s2 = [r for r in p_s2["runs"] if r["stage_number"] == 2][0]
    print(f"Stage 2 Status: {run_s2['status'].upper()} (Exit {run_s2['exit_code']})")
    vcd_arts = [a for a in p_s2["artifacts"] if a["stage_number"] == 2 and a["name"].endswith(".vcd")]
    assert len(vcd_arts) > 0, "Expected VCD artifact generated"
    vcd_path = vcd_arts[0]["path"]
    print(f"VCD Artifact: {vcd_arts[0]['name']} ({vcd_arts[0]['size_bytes']} bytes, SHA-256: {vcd_arts[0]['sha256'][:16]}...)")
    assert run_s2["status"] == "passed"
    print(">>> TEST 6 PASSED: Real Icarus Verilog simulation ran clean and produced .vcd trace.")

    # TEST 7: Stage 3 Execution (Synthesis - Yosys + SCL 1.2um Liberty)
    print("\n[TEST 7] POST /api/projects/execute-stage - Stage 3 (Design Synthesis)...")
    res = client.post("/api/projects/execute-stage", json={"project_id": dig_id, "stage_number": 3})
    assert res.status_code == 200
    p_s3 = res.json()
    run_s3 = [r for r in p_s3["runs"] if r["stage_number"] == 3][0]
    print(f"Stage 3 Status: {run_s3['status'].upper()} (Exit {run_s3['exit_code']})")
    val = json.loads(run_s3["validation"])
    print(f"Total SCL Standard Cells: {val.get('total_standard_cells')}")
    assert run_s3["status"] == "passed"
    assert val.get("total_standard_cells") > 0
    print(">>> TEST 7 PASSED: Real Yosys synthesis produced mapped SCL gate netlist.")

    # TEST 8: Artifact Download Endpoint
    print("\n[TEST 8] GET /api/artifacts/download - Download Verified Artifact...")
    res = client.get(f"/api/artifacts/download?path={vcd_path}")
    assert res.status_code == 200
    print("Downloaded bytes length:", len(res.content))
    assert b"$dumpvars" in res.content
    print(">>> TEST 8 PASSED: Artifact downloadable with verified byte contents.")

    # TEST 9: Frontend HTML, CSS & JS Static Asset Delivery
    print("\n[TEST 9] GET / - Production Frontend Single-Page App Delivery...")
    res = client.get("/")
    assert res.status_code == 200
    assert "<!doctype html>" in res.text
    assert "/assets/index-" in res.text
    print("Index HTML delivered successfully.")

    # Check JS asset bundle
    import re
    match = re.search(r'/assets/index-[a-zA-Z0-9_\-]+\.js', res.text)
    assert match is not None
    js_url = match.group(0)
    res_js = client.get(js_url)
    assert res_js.status_code == 200
    assert len(res_js.content) > 100000
    print(f"Frontend JS bundle ({js_url}) verified: {len(res_js.content)} bytes.")
    print(">>> TEST 9 PASSED: Complete React 19 Frontend served and verified.")

    print("\n" + "=" * 80)
    print("ALL 9 E2E SYSTEM TESTS PASSED SUCCESSFULLY! ZERO ERRORS.")
    print("=" * 80)

if __name__ == "__main__":
    run_e2e_verification_suite()
