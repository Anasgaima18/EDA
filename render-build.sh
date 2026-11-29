#!/usr/bin/env bash
# ==============================================================================
# Render Production Build Script (No Docker)
# Installs native Linux open-source EDA tools and builds Python/Node assets
# ==============================================================================

set -e

echo "=== 1. Installing System EDA Dependencies on Render Host ==="
apt-get update -y
apt-get install -y iverilog yosys klayout

echo "=== 2. Setting Up Python Environment ==="
python -m pip install --upgrade pip
pip install -r backend/requirements.txt
pip install supabase

echo "=== 3. Building React 19 Frontend ==="
cd frontend
npm install -g pnpm
pnpm install
pnpm build
cd ..

echo "=== Build Complete: Dedicated FastAPI + Native EDA Ready ==="
