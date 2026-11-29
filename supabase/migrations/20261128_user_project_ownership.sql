-- Add user_id ownership column to projects for per-user isolation
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS user_id TEXT;
CREATE INDEX IF NOT EXISTS idx_projects_user_id_updated ON public.projects (user_id, updated_at DESC);
