import io
import os
import re
import zipfile
from typing import Optional
from fastapi import FastAPI, HTTPException, Header, Depends, UploadFile, File, Form, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel
from supabase import create_client

from backend.database import (
    db_get_project,
    db_list_projects,
    db_admin_overview,
    db_list_recent_runs,
    db_delete_project,
    db_get_artifacts,
    SUPABASE_URL,
)

from backend.service import (
    EDAPlatformService,
    ProjectCreateRequest,
    ProjectRunAllRequest,
    SpecUpdateRequest,
    ChatMessageRequest,
    StageAssistRequest,
    StageExecutionRequest,
    SourceCodeUpdateRequest
)

app = FastAPI(
    title="AI-Assisted Semiconductor Design & EDA Platform",
    description="Native EDA tool execution platform targeting SCL 1.2µm CMOS Technology",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

service = EDAPlatformService()

@app.get("/api/health")
def health_check():
    return {"status": "operational", "eda_tools": service.get_tool_inventory()}

class AuthCredentials(BaseModel):
    email: str
    password: str
    full_name: Optional[str] = None

def _auth_client():
    anon_key = os.environ.get("SUPABASE_ANON_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not anon_key:
        raise HTTPException(status_code=500, detail="Supabase Auth key is not configured.")
    return create_client(SUPABASE_URL, anon_key)

def _user_payload(user) -> dict:
    meta = getattr(user, "user_metadata", None) or {}
    app_meta = getattr(user, "app_metadata", None) or {}
    role = app_meta.get("role") or meta.get("role") or "engineer"
    return {
        "id": user.id,
        "email": user.email,
        "full_name": meta.get("full_name", ""),
        "role": role,
    }

@app.post("/api/auth/signup")
def auth_signup(creds: AuthCredentials):
    email = creds.email.strip()
    full_name = (creds.full_name or "").strip()
    if os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
        try:
            admin_sb = _admin_client()
            admin_sb.auth.admin.create_user({
                "email": email,
                "password": creds.password,
                "email_confirm": True,
                "user_metadata": {"full_name": full_name or email.split("@")[0], "role": "engineer"},
                "app_metadata": {"role": "engineer"},
            })
            sb = _auth_client()
            login_res = sb.auth.sign_in_with_password({"email": email, "password": creds.password})
            if not login_res.session or not login_res.user:
                raise HTTPException(status_code=400, detail="Account created, please sign in.")
            return {
                "user": _user_payload(login_res.user),
                "access_token": login_res.session.access_token,
                "requires_email_confirmation": False,
            }
        except HTTPException:
            raise
        except Exception as admin_exc:
            raise HTTPException(status_code=400, detail=str(admin_exc))

    try:
        sb = _auth_client()
        payload = {"email": email, "password": creds.password}
        if full_name:
            payload["options"] = {"data": {"full_name": full_name, "role": "engineer"}}
        res = sb.auth.sign_up(payload)
        user = res.user
        session = res.session
        return {
            "user": _user_payload(user) if user else None,
            "access_token": session.access_token if session else None,
            "requires_email_confirmation": session is None
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@app.post("/api/auth/login")
def auth_login(creds: AuthCredentials):
    try:
        sb = _auth_client()
        res = sb.auth.sign_in_with_password({"email": creds.email.strip(), "password": creds.password})
        user = res.user
        session = res.session
        if not session or not user:
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        return {
            "user": _user_payload(user),
            "access_token": session.access_token
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=401, detail=str(exc))

@app.get("/api/auth/me")
def auth_me(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")
    token = authorization.split(" ", 1)[1].strip()
    try:
        sb = _auth_client()
        res = sb.auth.get_user(token)
        user = res.user
        if not user:
            raise HTTPException(status_code=401, detail="Invalid or expired session")
        return {"user": _user_payload(user)}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=401, detail=str(exc))

def _admin_client():
    srv_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not srv_key:
        raise HTTPException(status_code=500, detail="SUPABASE_SERVICE_ROLE_KEY not configured")
    return create_client(SUPABASE_URL, srv_key)

def require_admin(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Admin authentication required")
    token = authorization.split(" ", 1)[1].strip()
    try:
        sb = _auth_client()
        res = sb.auth.get_user(token)
        user = res.user
        if not user:
            raise HTTPException(status_code=401, detail="Invalid session")
        info = _user_payload(user)
        if info["role"] != "admin":
            raise HTTPException(status_code=403, detail="Admin privileges required")
        return info
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=401, detail=str(exc))

class AdminCreateUserRequest(BaseModel):
    email: str
    password: str
    full_name: Optional[str] = None
    role: str = "engineer"

@app.get("/api/admin/overview")
def admin_overview(_admin=Depends(require_admin)):
    return {
        "metrics": db_admin_overview(),
        "eda_tools": service.get_tool_inventory(),
        "openrouter_model": os.environ.get("OPENROUTER_MODEL", "openrouter/free"),
        "openrouter_configured": bool(os.environ.get("OPENROUTER_API_KEY")),
        "supabase_url": SUPABASE_URL,
    }

@app.get("/api/admin/users")
def admin_list_users(_admin=Depends(require_admin)):
    sb = _admin_client()
    users = sb.auth.admin.list_users()
    formatted = []
    for u in users or []:
        meta = getattr(u, "user_metadata", None) or {}
        app_meta = getattr(u, "app_metadata", None) or {}
        formatted.append({
            "id": u.id,
            "email": u.email,
            "full_name": meta.get("full_name", ""),
            "role": app_meta.get("role") or meta.get("role") or "engineer",
            "confirmed": bool(getattr(u, "email_confirmed_at", None)),
            "created_at": str(getattr(u, "created_at", "") or ""),
            "last_sign_in_at": str(getattr(u, "last_sign_in_at", "") or ""),
        })
    return {"users": formatted}

@app.post("/api/admin/users")
def admin_create_user(req: AdminCreateUserRequest, _admin=Depends(require_admin)):
    sb = _admin_client()
    role = "admin" if req.role == "admin" else "engineer"
    try:
        res = sb.auth.admin.create_user({
            "email": req.email.strip(),
            "password": req.password,
            "email_confirm": True,
            "user_metadata": {"full_name": (req.full_name or "").strip(), "role": role},
            "app_metadata": {"role": role},
        })
        return {"user": _user_payload(res.user)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@app.delete("/api/admin/users/{user_id}")
def admin_delete_user(user_id: str, admin_user=Depends(require_admin)):
    if user_id == admin_user["id"]:
        raise HTTPException(status_code=400, detail="Cannot delete the active admin session user")
    sb = _admin_client()
    sb.auth.admin.delete_user(user_id)
    return {"deleted": True, "user_id": user_id}

@app.get("/api/admin/runs")
def admin_recent_runs(_admin=Depends(require_admin)):
    return {"runs": db_list_recent_runs(limit=100)}

@app.delete("/api/admin/projects/{project_id}")
def admin_delete_project(project_id: str, _admin=Depends(require_admin)):
    db_delete_project(project_id)
    return {"deleted": True, "project_id": project_id}

@app.get("/api/admin/projects")
def admin_list_all_projects(_admin=Depends(require_admin)):
    return {"projects": db_list_projects(limit=100)}

def get_optional_user(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        return None
    try:
        sb = _auth_client()
        res = sb.auth.get_user(token)
        if not res.user:
            raise HTTPException(status_code=401, detail="Invalid or expired session")
        return _user_payload(res.user)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired session")

def require_user(user=Depends(get_optional_user)):
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required")
    return user

def _verify_project_access(project_id: str, user: Optional[dict]):
    proj = db_get_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    owner_id = proj.get("user_id")
    if owner_id:
        if not user or (user["id"] != owner_id and user.get("role") != "admin"):
            raise HTTPException(status_code=403, detail="Access denied: you do not own this project")
    return proj

@app.get("/api/projects")
def list_projects(user=Depends(require_user)):
    return {"projects": db_list_projects(limit=50, user_id=user["id"])}

@app.post("/api/projects")
def create_project(req: ProjectCreateRequest, user=Depends(require_user)):
    return service.create_project(req.name, req.description, req.workflow_type, user_id=user["id"])

@app.get("/api/projects/{project_id}")
def get_project(project_id: str, user=Depends(get_optional_user)):
    _verify_project_access(project_id, user)
    p = service.get_project_details(project_id)
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    return p

@app.delete("/api/projects/{project_id}")
def delete_project(project_id: str, user=Depends(get_optional_user)):
    _verify_project_access(project_id, user)
    db_delete_project(project_id)
    return {"deleted": True, "project_id": project_id}

@app.post("/api/projects/chat")
def chat(req: ChatMessageRequest, user=Depends(get_optional_user)):
    _verify_project_access(req.project_id, user)
    return service.process_user_message(req.project_id, req.message)

@app.post("/api/projects/chat/stream")
def chat_stream(req: ChatMessageRequest, user=Depends(get_optional_user)):
    _verify_project_access(req.project_id, user)
    return StreamingResponse(
        service.process_user_message_stream(req.project_id, req.message),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )

@app.post("/api/projects/assist/stream")
def assist_stream(req: StageAssistRequest, user=Depends(get_optional_user)):
    _verify_project_access(req.project_id, user)
    return StreamingResponse(
        service.process_stage_assist_stream(req.project_id, req.stage_number, req.message, req.mode),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )

@app.post("/api/projects/execute-stage")
def execute_stage(req: StageExecutionRequest, user=Depends(get_optional_user)):
    _verify_project_access(req.project_id, user)
    try:
        return service.execute_stage(req.project_id, req.stage_number)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@app.post("/api/projects/execute-stage/stream")
def execute_stage_stream(req: StageExecutionRequest, user=Depends(get_optional_user)):
    _verify_project_access(req.project_id, user)
    return StreamingResponse(
        service.execute_stage_stream(req.project_id, req.stage_number),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

@app.post("/api/projects/run-all-stages")
def run_all_stages(req: ProjectRunAllRequest, user=Depends(get_optional_user)):
    _verify_project_access(req.project_id, user)
    return service.run_all_stages(req.project_id)

@app.post("/api/projects/run-all-stages/stream")
def run_all_stages_stream(req: ProjectRunAllRequest, user=Depends(get_optional_user)):
    _verify_project_access(req.project_id, user)
    return StreamingResponse(
        service.run_all_stages_stream(req.project_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

@app.post("/api/projects/{project_id}/fix-drc")
def fix_project_drc(project_id: str, user=Depends(require_user)):
    _verify_project_access(project_id, user)
    return service.fix_drc(project_id)

@app.post("/api/projects/{project_id}/fix-drc/stream")
def fix_project_drc_stream(project_id: str, user=Depends(require_user)):
    _verify_project_access(project_id, user)
    return StreamingResponse(
        service.fix_drc_stream(project_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

@app.post("/api/projects/{project_id}/fix-sim/stream")
def fix_project_sim_stream(project_id: str, user=Depends(require_user)):
    _verify_project_access(project_id, user)
    return StreamingResponse(
        service.fix_sim_stream(project_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

@app.post("/api/projects/{project_id}/upload")
async def upload_project_design(
    project_id: str,
    file: UploadFile = File(...),
    target_stage: int = Form(default=3),
    user=Depends(get_optional_user),
):
    _verify_project_access(project_id, user)
    content = await file.read()
    try:
        return service.handle_uploaded_design(project_id, file.filename or "design.v", content, target_stage)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@app.put("/api/projects/{project_id}/source")
def update_project_source(
    project_id: str,
    req: SourceCodeUpdateRequest,
    user=Depends(get_optional_user),
):
    _verify_project_access(project_id, user)
    try:
        return service.update_project_source(project_id, req.source_code, req.testbench_code, req.top_module)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

def _resolve_user_from_header_or_query(authorization: Optional[str], token: Optional[str]) -> Optional[dict]:
    if authorization:
        return get_optional_user(authorization)
    if token:
        return get_optional_user(f"Bearer {token}")
    return None

@app.get("/api/projects/{project_id}/download-bundle")
def download_project_bundle(
    project_id: str,
    authorization: Optional[str] = Header(default=None),
    token: Optional[str] = Query(default=None),
):
    user = _resolve_user_from_header_or_query(authorization, token)
    proj = _verify_project_access(project_id, user)
    artifacts = db_get_artifacts(project_id)
    if not artifacts:
        raise HTTPException(status_code=404, detail="No artifacts generated for this project yet")

    buf = io.BytesIO()
    seen_arcnames = set()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for art in artifacts:
            fpath = art.get("path", "")
            if fpath and os.path.isfile(fpath):
                arcname = f"stage_{art.get('stage_number', 0)}_{art.get('name', os.path.basename(fpath))}"
                if arcname in seen_arcnames:
                    arcname = f"{art.get('id', '')[:6]}_{arcname}"
                seen_arcnames.add(arcname)
                zf.write(fpath, arcname=arcname)
        readme = (
            f"NorthNode EDA - SCL 1.2um CMOS Tapeout Bundle\n"
            f"Project: {proj.get('name', project_id)}\n"
            f"Workflow: {proj.get('workflow_type', 'digital').upper()}\n"
            f"Artifacts included: {len(seen_arcnames)}\n"
        )
        zf.writestr("README_TAPEOUT.txt", readme)

    buf.seek(0)
    safe_proj = re.sub(r"[^a-zA-Z0-9_-]+", "_", proj.get("name", "project")).strip("_") or "project"
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{safe_proj}_tapeout_bundle.zip"'},
    )

@app.get("/api/artifacts/download")
def download_artifact(
    path: str,
    authorization: Optional[str] = Header(default=None),
    token: Optional[str] = Query(default=None),
):
    user = _resolve_user_from_header_or_query(authorization, token)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required")

    abs_path = os.path.abspath(path)
    artifacts_dir = os.path.abspath("artifacts")
    try:
        in_artifacts = os.path.commonpath([abs_path, artifacts_dir]) == artifacts_dir
    except ValueError:
        in_artifacts = False
    if not in_artifacts:
        raise HTTPException(status_code=403, detail="Access denied: invalid artifact path")

    # Enforce project ownership if the artifact belongs to a project workspace
    norm_path = abs_path.replace("\\", "/")
    m = re.search(r"/artifacts/project_([^/]+)/", norm_path)
    if m:
        _verify_project_access(m.group(1), user)

    if not os.path.exists(abs_path) or not os.path.isfile(abs_path):
        raise HTTPException(status_code=404, detail="Artifact file not found")
    return FileResponse(abs_path, filename=os.path.basename(abs_path))

# Serve modern frontend static assets
frontend_dist = os.path.abspath("frontend/dist")
if os.path.exists(frontend_dist):
    app.mount("/assets", StaticFiles(directory=os.path.join(frontend_dist, "assets")), name="assets")

    @app.get("/{full_path:path}")
    def serve_frontend(full_path: str):
        # Serve real static files if present; return 404 for missing assets/.well-known instead of index.html
        if full_path:
            candidate = os.path.abspath(os.path.join(frontend_dist, full_path))
            if candidate.startswith(frontend_dist) and os.path.isfile(candidate):
                return FileResponse(candidate)
            if full_path.startswith(".well-known/") or os.path.splitext(full_path)[1].lower() in {".svg", ".ico", ".json", ".js", ".css", ".png", ".jpg", ".map"}:
                raise HTTPException(status_code=404, detail="Static resource not found")
        index_file = os.path.join(frontend_dist, "index.html")
        return FileResponse(index_file, headers={"Cache-Control": "no-cache, no-store, must-revalidate"})

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.main:app", host="127.0.0.1", port=8000, reload=False)
