import os
import json
import uuid
from typing import Dict, Any, List, Optional
from datetime import datetime
from dotenv import load_dotenv
from supabase import create_client, Client

load_dotenv()

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://vplufpdamiwsooalylct.supabase.co")
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("SUPABASE_ANON_KEY", "")

_client: Optional[Client] = None

def get_supabase() -> Client:
    global _client
    if _client is None:
        if not SUPABASE_KEY:
            raise RuntimeError("SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY must be set in .env")
        _client = create_client(SUPABASE_URL, SUPABASE_KEY)
    return _client

# Project Operations
def db_create_project(project_id: str, name: str, description: str, workflow_type: str, current_stage: int = 1, created_at: Optional[str] = None, user_id: Optional[str] = None) -> Dict[str, Any]:
    client = get_supabase()
    now = created_at or datetime.utcnow().isoformat()
    row = {
        "id": project_id,
        "name": name,
        "description": description or "",
        "workflow_type": workflow_type,
        "current_stage": current_stage,
        "pdk_name": "SCL_1.2um_CMOS",
        "user_id": user_id,
        "created_at": now,
        "updated_at": now
    }
    res = client.table("projects").insert(row).execute()
    return res.data[0] if res.data else row

def db_get_project(project_id: str) -> Optional[Dict[str, Any]]:
    client = get_supabase()
    res = client.table("projects").select("*").eq("id", project_id).limit(1).execute()
    if not res.data:
        return None
    return res.data[0]

def db_list_projects(limit: int = 50, user_id: Optional[str] = None) -> List[Dict[str, Any]]:
    client = get_supabase()
    q = client.table("projects").select("*")
    if user_id is not None:
        q = q.eq("user_id", user_id)
    res = q.order("updated_at", desc=True).limit(limit).execute()
    return res.data or []

def db_admin_overview() -> Dict[str, Any]:
    client = get_supabase()
    projects = (client.table("projects").select("id,workflow_type,current_stage").execute()).data or []
    runs = (client.table("stage_executions").select("id,status,execution_time_ms").execute()).data or []
    artifacts = (client.table("artifacts").select("id,size_bytes").execute()).data or []
    passed_runs = sum(1 for r in runs if r.get("status") == "passed")
    failed_runs = sum(1 for r in runs if r.get("status") == "failed")
    total_bytes = sum(int(a.get("size_bytes") or 0) for a in artifacts)
    return {
        "total_projects": len(projects),
        "digital_projects": sum(1 for p in projects if p.get("workflow_type") == "digital"),
        "analog_projects": sum(1 for p in projects if p.get("workflow_type") == "analog"),
        "total_runs": len(runs),
        "passed_runs": passed_runs,
        "failed_runs": failed_runs,
        "pass_rate_pct": round((passed_runs / len(runs)) * 100, 1) if runs else 0.0,
        "total_artifacts": len(artifacts),
        "total_storage_bytes": total_bytes,
    }

def db_list_recent_runs(limit: int = 100) -> List[Dict[str, Any]]:
    client = get_supabase()
    res = client.table("stage_executions").select("id,project_id,stage_number,stage_name,tool_name,status,exit_code,execution_time_ms,created_at").order("created_at", desc=True).limit(limit).execute()
    return res.data or []

def db_delete_project(project_id: str) -> None:
    client = get_supabase()
    for tbl in ("artifacts", "stage_executions", "messages", "specifications"):
        client.table(tbl).delete().eq("project_id", project_id).execute()
    client.table("projects").delete().eq("id", project_id).execute()

def db_update_project_stage(project_id: str, current_stage: int) -> None:
    client = get_supabase()
    now = datetime.utcnow().isoformat()
    client.table("projects").update({"current_stage": current_stage, "updated_at": now}).eq("id", project_id).execute()

# Specification Operations
def db_insert_specification(spec_id: str, project_id: str, revision_number: int, spec_data: Any, change_summary: str, created_at: Optional[str] = None) -> Dict[str, Any]:
    client = get_supabase()
    now = created_at or datetime.utcnow().isoformat()
    
    # Supabase jsonb accepts dict directly
    if isinstance(spec_data, str):
        try:
            spec_dict = json.loads(spec_data)
        except Exception:
            spec_dict = {"raw": spec_data}
    else:
        spec_dict = spec_data

    row = {
        "id": spec_id,
        "project_id": project_id,
        "revision_number": revision_number,
        "spec_data": spec_dict,
        "change_summary": change_summary or "",
        "created_at": now
    }
    res = client.table("specifications").insert(row).execute()
    return res.data[0] if res.data else row

def db_get_latest_specification(project_id: str) -> Optional[Dict[str, Any]]:
    client = get_supabase()
    res = client.table("specifications").select("*").eq("project_id", project_id).order("revision_number", desc=True).limit(1).execute()
    if not res.data:
        return None
    row = res.data[0]
    # Ensure spec_data is formatted for compatibility
    if isinstance(row.get("spec_data"), dict):
        row["spec_data"] = json.dumps(row["spec_data"])
    return row

# Chat Message Operations
def db_insert_message(msg_id: str, project_id: str, sender: str, content: str, stage_context: int, created_at: Optional[str] = None) -> Dict[str, Any]:
    client = get_supabase()
    now = created_at or datetime.utcnow().isoformat()
    row = {
        "id": msg_id,
        "project_id": project_id,
        "sender": sender,
        "content": content,
        "stage_context": stage_context,
        "created_at": now
    }
    res = client.table("messages").insert(row).execute()
    return res.data[0] if res.data else row

def db_get_messages(project_id: str) -> List[Dict[str, Any]]:
    client = get_supabase()
    res = client.table("messages").select("*").eq("project_id", project_id).order("created_at", desc=False).execute()
    return res.data or []

# Stage Execution Operations
def db_insert_stage_run(run_id: str, project_id: str, stage_number: int, stage_name: str, tool_name: str, 
                        tool_version: str, status: str, exit_code: int, stdout: str, stderr: str, 
                        execution_time_ms: int, validation: Any, created_at: Optional[str] = None) -> Dict[str, Any]:
    client = get_supabase()
    now = created_at or datetime.utcnow().isoformat()
    
    if isinstance(validation, str):
        try:
            val_json = json.loads(validation)
        except Exception:
            val_json = {"info": validation}
    else:
        val_json = validation or {}

    row = {
        "id": run_id,
        "project_id": project_id,
        "stage_number": stage_number,
        "stage_name": stage_name,
        "tool_name": tool_name,
        "tool_version": tool_version or "",
        "status": status,
        "exit_code": exit_code,
        "stdout_log": stdout or "",
        "stderr_log": stderr or "",
        "stdout": stdout or "",
        "stderr": stderr or "",
        "execution_time_ms": execution_time_ms,
        "validation": val_json,
        "created_at": now
    }
    res = client.table("stage_executions").insert(row).execute()
    return res.data[0] if res.data else row

def db_get_stage_runs(project_id: str) -> List[Dict[str, Any]]:
    client = get_supabase()
    res = client.table("stage_executions").select("*").eq("project_id", project_id).order("created_at", desc=True).execute()
    runs = res.data or []
    # Ensure fields match frontend & test expectations (stdout, stderr, stringified validation for json.loads)
    formatted = []
    for r in runs:
        item = dict(r)
        item["stdout"] = r.get("stdout_log") or r.get("stdout") or ""
        item["stderr"] = r.get("stderr_log") or r.get("stderr") or ""
        if isinstance(r.get("validation"), dict):
            item["validation"] = json.dumps(r["validation"])
        formatted.append(item)
    return formatted

# Artifact Operations
def db_insert_artifact(artifact_id: str, run_id: str, project_id: str, stage_number: int, name: str, 
                       artifact_type: str, path: str, size_bytes: int, sha256: str, created_at: Optional[str] = None) -> Dict[str, Any]:
    client = get_supabase()
    now = created_at or datetime.utcnow().isoformat()
    row = {
        "id": artifact_id,
        "execution_id": run_id,
        "run_id": run_id,
        "project_id": project_id,
        "stage_number": stage_number,
        "name": name,
        "artifact_type": artifact_type,
        "storage_path": path,
        "path": path,
        "size_bytes": size_bytes,
        "sha256": sha256,
        "created_at": now
    }
    res = client.table("artifacts").insert(row).execute()
    return res.data[0] if res.data else row

def db_get_artifacts(project_id: str) -> List[Dict[str, Any]]:
    client = get_supabase()
    res = client.table("artifacts").select("*").eq("project_id", project_id).order("created_at", desc=False).execute()
    arts = res.data or []
    formatted = []
    for a in arts:
        item = dict(a)
        item["path"] = a.get("storage_path") or a.get("path") or ""
        item["run_id"] = a.get("execution_id") or a.get("run_id") or ""
        formatted.append(item)
    return formatted
