-- Enable Row-Level Security on all public tables (backend uses service_role key)
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.specifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stage_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artifacts ENABLE ROW LEVEL SECURITY;

-- Performance indexes matching backend/database.py query patterns
CREATE INDEX IF NOT EXISTS idx_projects_updated_at ON public.projects (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_specifications_project_rev ON public.specifications (project_id, revision_number DESC);
CREATE INDEX IF NOT EXISTS idx_messages_project_created ON public.messages (project_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_stage_executions_project_created ON public.stage_executions (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_artifacts_project_created ON public.artifacts (project_id, created_at ASC);
