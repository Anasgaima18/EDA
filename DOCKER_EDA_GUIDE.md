# Docker & Cloud (Render) EDA Tool Execution Guide

The platform supports **two execution modes** automatically via `DockerEDAAdapter` and `adapters.py`:

1. **Local Development (Windows / macOS + Docker Desktop)**:
   - Stages 1–3 (Digital): Native `iverilog`, `vvp`, `yosys` (or PATH fallback).
   - Stages 4–7 (Digital) & Stages 2–7 (Analog): Executed in Docker containers (`openroad/orfs:latest` and `scl-eda-tools:latest` built from `Dockerfile.eda-tools`) with `pdk/scl120` mounted read-only at `/pdk:ro`.

2. **Cloud Production (Render Web Service — `Environment: Docker`)**:
   - Uses the root `Dockerfile` (Ubuntu 24.04 + `iverilog`, `yosys`, `klayout`, `ngspice`, `xschem`, `magic`, `openroad`, `sta`, Python 3, Node 20 + `pnpm` frontend build, and `/pdk` symlinked to `/app/pdk/scl120`).
   - When running inside a Linux container without a Docker daemon, `DockerEDAAdapter` automatically detects native Linux EDA binaries (`klayout`, `ngspice`, `openroad`, `sta`) and executes them directly in the project workspace without Docker-in-Docker.

---

### Deploying to Render (Split Static Frontend + Docker Backend)
1. Push your repository to GitHub (`.gitignore` excludes `.env`, `artifacts/`, `node_modules/`, `frontend/dist/`).
2. **Backend (Render Web Service — `Environment: Docker`)**:
   - Uses root `Dockerfile`.
   - Set environment variables: `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAILS`.
   - Note the backend URL (e.g. `https://your-eda-backend.onrender.com`).
3. **Frontend (Render Static Site)**:
   - **Root Directory**: `frontend`
   - **Build Command**: `pnpm install && pnpm build`
   - **Publish Directory**: `dist`
   - **Environment Variable**: `VITE_API_BASE_URL=https://your-eda-backend.onrender.com`
   - **Redirects/Rewrites**: Add `/*` → `/index.html` (`Action: Rewrite`) so refreshing `/dashboard`, `/workspace`, `/docs`, `/auth`, or `/admin` works.
