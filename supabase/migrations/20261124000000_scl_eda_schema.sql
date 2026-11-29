-- ==============================================================================
-- SCL 1.2µm AI-Assisted Semiconductor Design & EDA Engineering Platform
-- Supabase Cloud PostgreSQL Schema with Row Level Security (RLS)
-- ==============================================================================

-- 1. Projects Table
CREATE TABLE IF NOT EXISTS public.projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    workflow_type TEXT CHECK (workflow_type IN ('analog', 'digital')) NOT NULL DEFAULT 'digital',
    current_stage INTEGER NOT NULL DEFAULT 1 CHECK (current_stage BETWEEN 1 AND 8),
    pdk_name TEXT DEFAULT 'SCL_1.2um_CMOS',
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own projects"
ON public.projects FOR ALL
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- 2. Structured Specifications & Revisions Table
CREATE TABLE IF NOT EXISTS public.specifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
    revision_number INTEGER NOT NULL DEFAULT 1,
    spec_data JSONB NOT NULL,
    change_summary TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.specifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their project specifications"
ON public.specifications FOR ALL
USING (EXISTS (SELECT 1 FROM public.projects WHERE projects.id = specifications.project_id AND projects.user_id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.projects WHERE projects.id = specifications.project_id AND projects.user_id = auth.uid()));

-- 3. Stage Executions Table (7 SCL Stages)
CREATE TABLE IF NOT EXISTS public.stage_executions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
    stage_number INTEGER NOT NULL CHECK (stage_number BETWEEN 1 AND 7),
    stage_name TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    tool_version TEXT DEFAULT '',
    status TEXT CHECK (status IN ('pending', 'running', 'passed', 'failed', 'blocked')) NOT NULL,
    exit_code INTEGER DEFAULT 0,
    stdout_log TEXT DEFAULT '',
    stderr_log TEXT DEFAULT '',
    execution_time_ms INTEGER DEFAULT 0,
    validation JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.stage_executions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their project stage runs"
ON public.stage_executions FOR ALL
USING (EXISTS (SELECT 1 FROM public.projects WHERE projects.id = stage_executions.project_id AND projects.user_id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.projects WHERE projects.id = stage_executions.project_id AND projects.user_id = auth.uid()));

-- 4. Artifacts Registry
CREATE TABLE IF NOT EXISTS public.artifacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    execution_id UUID REFERENCES public.stage_executions(id) ON DELETE CASCADE,
    project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
    stage_number INTEGER NOT NULL CHECK (stage_number BETWEEN 1 AND 7),
    name TEXT NOT NULL,
    artifact_type TEXT NOT NULL, -- 'verilog', 'vcd', 'netlist', 'dot', 'gds', 'def', 'report'
    storage_path TEXT NOT NULL,
    size_bytes BIGINT NOT NULL,
    sha256 TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.artifacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can access their project artifacts"
ON public.artifacts FOR ALL
USING (EXISTS (SELECT 1 FROM public.projects WHERE projects.id = artifacts.project_id AND projects.user_id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.projects WHERE projects.id = artifacts.project_id AND projects.user_id = auth.uid()));

-- 5. Chat History & Conversational State
CREATE TABLE IF NOT EXISTS public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
    sender TEXT CHECK (sender IN ('user', 'assistant')) NOT NULL,
    content TEXT NOT NULL,
    stage_context INTEGER DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can access their project messages"
ON public.messages FOR ALL
USING (EXISTS (SELECT 1 FROM public.projects WHERE projects.id = messages.project_id AND projects.user_id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.projects WHERE projects.id = messages.project_id AND projects.user_id = auth.uid()));
