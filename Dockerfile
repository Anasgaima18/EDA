# ==============================================================================
# Complete SCL 1.2µm Open-Source Semiconductor EDA Platform
# Production Docker container for Render Web Service & local Linux deployment
# ==============================================================================

FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
ENV TZ=UTC

# 1. Install native Linux open-source EDA tools, Python 3, and build deps
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    curl \
    git \
    build-essential \
    iverilog \
    yosys \
    klayout \
    ngspice \
    xschem \
    magic \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# 2. Install Node.js 20 & pnpm for frontend build
RUN curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
    && apt-get install -y nodejs \
    && npm install -g pnpm

WORKDIR /app

# 3. Install Python backend dependencies
COPY backend/requirements.txt backend/
RUN pip3 install --no-cache-dir --break-system-packages -r backend/requirements.txt supabase

# 4. Build React + Vite production frontend
COPY frontend/package.json frontend/pnpm-lock.yaml* frontend/
WORKDIR /app/frontend
RUN pnpm config set dangerously-allow-all-builds true && (pnpm install --frozen-lockfile || pnpm install)
COPY frontend/ .
RUN pnpm build

WORKDIR /app

# 5. Install OpenROAD / OpenSTA CLI runners & copy PDK + backend + orchestration
COPY docker_tools/sta /usr/local/bin/sta
COPY docker_tools/openroad /usr/local/bin/openroad
RUN chmod +x /usr/local/bin/sta /usr/local/bin/openroad

COPY pdk/ pdk/
COPY backend/ backend/
COPY orchestration/ orchestration/
RUN ln -sfn /app/pdk/scl120 /pdk && mkdir -p /app/artifacts

EXPOSE 8000

ENV PORT=8000
ENV SCL_LIB_PATH=/app/pdk/scl120/c1d_digital/c1d_core_typ.lib
ENV SCL_GENLIB_PATH=/app/pdk/scl120/c1d_digital/c1d_core.genlib

CMD ["sh", "-c", "python3 -m uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
