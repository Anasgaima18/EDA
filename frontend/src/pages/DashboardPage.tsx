import React, { useEffect, useState } from 'react';
import { Plus, Search, ArrowRight, AlertCircle, RefreshCw, FolderOpen, Loader2, X, Trash2 } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { toast } from 'sonner';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';

interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  workflow_type: 'digital' | 'analog';
  current_stage: number;
  pdk_name?: string;
  created_at?: string;
  updated_at?: string;
}

interface DashboardPageProps {
  onNavigate: (path: string) => void;
  onOpenProject: (projectId: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onNavigate, onOpenProject }) => {
  const { token } = useAuth();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'digital' | 'analog'>('all');
  const [query, setQuery] = useState('');

  // Radix Dialog state for New Project
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newWorkflow, setNewWorkflow] = useState<'digital' | 'analog'>('digital');
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDeleteProject = async (e: React.MouseEvent, p: ProjectSummary) => {
    e.stopPropagation();
    if (deletingId) return;
    setDeletingId(p.id);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(p.id)}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.detail || 'Failed to delete project');
      }
      setProjects((prev) => prev.filter((item) => item.id !== p.id));
      if (localStorage.getItem('scl_eda_last_project_id') === p.id) {
        localStorage.removeItem('scl_eda_last_project_id');
      }
      toast.success(`Deleted "${p.name}"`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete project');
    } finally {
      setDeletingId(null);
    }
  };

  const fetchProjects = async () => {
    if (!token) {
      setProjects([]);
      setLoading(false);
      return;
    }
    setError(null);
    if (projects.length === 0) setLoading(true);
    try {
      const res = await fetch('/api/projects', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} while loading projects`);
      const data = await res.json();
      setProjects(data.projects || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load projects.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProjects();
  }, [token]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim() || (newWorkflow === 'digital' ? 'Untitled Digital ASIC' : 'Untitled Analog IC');
    setCreating(true);
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          name: trimmedName,
          description: newDesc.trim() || `SCL 1.2µm ${newWorkflow} design`,
          workflow_type: newWorkflow,
        }),
      });
      if (!res.ok) throw new Error('Failed to create project');
      const created = await res.json();
      toast.success(`Created "${trimmedName}"`);
      setDialogOpen(false);
      setNewName('');
      setNewDesc('');
      onOpenProject(created.id);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to create project';
      toast.error(msg);
      setError(msg);
    } finally {
      setCreating(false);
    }
  };

  const filtered = projects.filter((p) => {
    const matchesFlow = filter === 'all' || p.workflow_type === filter;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      (p.name || '').toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q);
    return matchesFlow && matchesQuery;
  });

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5]">
      <Navbar currentPath="/dashboard" onNavigate={onNavigate} />

      <main className="max-w-6xl mx-auto px-6 py-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-medium tracking-tight text-[#f4f4f5]">Projects</h1>
            <p className="text-sm text-[#a1a1aa] mt-0.5">
              Digital RTL-to-GDSII and Analog SPICE-to-GDSII runs on SCL 1.2µm
            </p>
          </div>

          <Dialog.Root open={dialogOpen} onOpenChange={setDialogOpen}>
            <Dialog.Trigger asChild>
              <button className="px-3.5 py-2 rounded-md bg-[#f4f4f5] hover:bg-white text-[#09090b] text-sm font-medium flex items-center gap-1.5 transition-colors self-start sm:self-auto">
                <Plus className="w-4 h-4" strokeWidth={1.5} />
                <span>New project</span>
              </button>
            </Dialog.Trigger>

            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
              <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/[0.12] bg-[#111114] p-6 shadow-2xl space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <Dialog.Title className="text-base font-medium text-[#f4f4f5]">
                      Create silicon project
                    </Dialog.Title>
                    <Dialog.Description className="text-xs text-[#a1a1aa] mt-1">
                      Target PDK: SCL 1.2µm Twin-Well CMOS (5.0V)
                    </Dialog.Description>
                  </div>
                  <Dialog.Close asChild>
                    <button className="text-[#71717a] hover:text-[#f4f4f5] p-1 rounded" aria-label="Close">
                      <X className="w-4 h-4" strokeWidth={1.5} />
                    </button>
                  </Dialog.Close>
                </div>

                <form onSubmit={handleCreateSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-[#a1a1aa]">Workflow</span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setNewWorkflow('digital')}
                        className={`px-3 py-2 rounded-md border text-xs font-medium text-left transition-colors ${
                          newWorkflow === 'digital'
                            ? 'bg-[#18181b] border-[#22d3ee] text-[#f4f4f5]'
                            : 'bg-[#09090b] border-white/[0.08] text-[#a1a1aa]'
                        }`}
                      >
                        Digital (RTL → GDSII)
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewWorkflow('analog')}
                        className={`px-3 py-2 rounded-md border text-xs font-medium text-left transition-colors ${
                          newWorkflow === 'analog'
                            ? 'bg-[#18181b] border-[#fbbf24] text-[#f4f4f5]'
                            : 'bg-[#09090b] border-white/[0.08] text-[#a1a1aa]'
                        }`}
                      >
                        Analog (SPICE → GDSII)
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="new-proj-name" className="block text-xs font-medium text-[#a1a1aa]">
                      Project name
                    </label>
                    <input
                      id="new-proj-name"
                      name="project_name"
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder={newWorkflow === 'digital' ? 'e.g. 16-Bit RISC CPU' : 'e.g. Two-Stage CMOS OpAmp'}
                      className="w-full bg-[#09090b] border border-white/[0.1] focus:border-[#22d3ee] rounded-md px-3 py-2 text-sm text-[#f4f4f5] placeholder-[#71717a] outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="new-proj-desc" className="block text-xs font-medium text-[#a1a1aa]">
                      Description
                    </label>
                    <input
                      id="new-proj-desc"
                      name="project_description"
                      type="text"
                      value={newDesc}
                      onChange={(e) => setNewDesc(e.target.value)}
                      placeholder="Optional architecture notes"
                      className="w-full bg-[#09090b] border border-white/[0.1] focus:border-[#22d3ee] rounded-md px-3 py-2 text-sm text-[#f4f4f5] placeholder-[#71717a] outline-none"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        className="px-3.5 py-2 rounded-md border border-white/[0.1] text-xs font-medium text-[#a1a1aa] hover:text-[#f4f4f5]"
                      >
                        Cancel
                      </button>
                    </Dialog.Close>
                    <button
                      type="submit"
                      disabled={creating}
                      className="px-4 py-2 rounded-md bg-[#f4f4f5] hover:bg-white text-[#09090b] text-xs font-medium flex items-center gap-1.5 disabled:opacity-60"
                    >
                      {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />}
                      <span>Create and open</span>
                    </button>
                  </div>
                </form>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>

        {/* Accessible Radix Filter Tabs & Search */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <Tabs.Root value={filter} onValueChange={(v) => setFilter(v as 'all' | 'digital' | 'analog')}>
            <Tabs.List aria-label="Filter projects by workflow" className="flex items-center gap-1 bg-[#111114] p-0.5 rounded-md border border-white/[0.08] self-start">
              {(['all', 'digital', 'analog'] as const).map((tab) => (
                <Tabs.Trigger
                  key={tab}
                  value={tab}
                  className="px-3 py-1 rounded text-xs font-medium capitalize transition-colors text-[#71717a] hover:text-[#a1a1aa] data-[state=active]:bg-[#18181b] data-[state=active]:text-[#f4f4f5]"
                >
                  {tab}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
          </Tabs.Root>

          <div className="relative flex-1 max-w-xs">
            <Search className="w-4 h-4 text-[#71717a] absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
            <input
              id="project-search"
              name="search"
              aria-label="Search projects"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              className="w-full bg-[#111114] border border-white/[0.08] focus:border-[#22d3ee] rounded-md pl-9 pr-3 py-1.5 text-sm text-[#f4f4f5] placeholder-[#71717a] outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-md border border-red-500/30 bg-red-500/10 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-xs text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>{error}</span>
            </div>
            <button
              onClick={fetchProjects}
              className="px-3 py-1.5 rounded bg-red-500/20 hover:bg-red-500/30 text-red-200 text-xs font-medium flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} /> Retry
            </button>
          </div>
        )}

        {loading && projects.length === 0 ? (
          <div className="rounded-lg border border-white/[0.08] bg-[#111114] divide-y divide-white/[0.06]">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="p-4 h-16 animate-pulse flex items-center justify-between">
                <div className="h-4 w-48 bg-[#18181b] rounded" />
                <div className="h-4 w-24 bg-[#18181b] rounded" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 rounded-lg border border-white/[0.08] bg-[#111114] text-center space-y-2">
            <FolderOpen className="w-6 h-6 text-[#71717a] mx-auto" strokeWidth={1.5} />
            <div className="text-sm font-medium text-[#f4f4f5]">No projects found</div>
            <p className="text-xs text-[#71717a]">Create a Digital or Analog project to start compiling.</p>
          </div>
        ) : (
          <div className="rounded-lg border border-white/[0.08] bg-[#111114] divide-y divide-white/[0.06] overflow-hidden">
            {filtered.map((p) => {
              const isDigital = p.workflow_type === 'digital';
              return (
                <div
                  key={p.id}
                  onClick={() => onOpenProject(p.id)}
                  className="group cursor-pointer px-5 py-4 hover:bg-[#18181b] transition-colors flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isDigital ? 'bg-[#22d3ee]' : 'bg-[#fbbf24]'
                        }`}
                      />
                      <span className="text-sm font-medium text-[#f4f4f5] truncate">
                        {p.name}
                      </span>
                      <span className="font-mono text-xs text-[#71717a] capitalize">
                        {p.workflow_type}
                      </span>
                    </div>
                    <p className="text-xs text-[#71717a] truncate pl-4">
                      {p.description || 'SCL 1.2µm CMOS project'}
                    </p>
                  </div>

                  <div className="flex items-center gap-6 shrink-0">
                    <div className="hidden sm:block text-right">
                      <div className="font-mono text-xs text-[#a1a1aa] tabular-nums">
                        Stage {p.current_stage || 1}/7
                      </div>
                      <div className="text-[11px] text-[#71717a]">
                        {p.updated_at ? new Date(p.updated_at).toLocaleDateString() : 'Active'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteProject(e, p)}
                      disabled={deletingId === p.id}
                      title={`Delete ${p.name}`}
                      className="p-1.5 rounded text-[#71717a] hover:text-red-400 hover:bg-red-950/40 transition-colors disabled:opacity-50"
                    >
                      {deletingId === p.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      ) : (
                        <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                      )}
                    </button>
                    <ArrowRight className="w-4 h-4 text-[#71717a] group-hover:text-[#f4f4f5] transition-colors" strokeWidth={1.5} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};
