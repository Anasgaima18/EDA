import React, { useEffect, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import * as Dialog from '@radix-ui/react-dialog';
import { Plus, Trash2, RefreshCw, AlertCircle, Loader2, X, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';

interface AdminPageProps {
  onNavigate: (path: string) => void;
  onOpenProject: (projectId: string) => void;
}

interface OverviewData {
  metrics: {
    total_projects: number;
    digital_projects: number;
    analog_projects: number;
    total_runs: number;
    passed_runs: number;
    failed_runs: number;
    pass_rate_pct: number;
    total_artifacts: number;
    total_storage_bytes: number;
  };
  eda_tools: Record<string, { available?: boolean; path?: string; image?: string }>;
  openrouter_model: string;
  openrouter_configured: boolean;
  supabase_url: string;
}

interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
  confirmed: boolean;
  created_at: string;
  last_sign_in_at: string;
}

interface RecentRun {
  id: string;
  project_id: string;
  stage_number: number;
  stage_name: string;
  tool_name: string;
  status: string;
  exit_code: number;
  execution_time_ms: number;
  created_at: string;
}

interface ProjectRow {
  id: string;
  name: string;
  workflow_type: string;
  current_stage: number;
  updated_at: string;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AdminPage: React.FC<AdminPageProps> = ({ onNavigate, onOpenProject }) => {
  const { token, user } = useAuth();
  const [tab, setTab] = useState<'overview' | 'users' | 'runs' | 'projects'>('overview');
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [runs, setRuns] = useState<RecentRun[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create User Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<'engineer' | 'admin'>('engineer');
  const [creatingUser, setCreatingUser] = useState(false);

  const authHeaders = {
    Authorization: `Bearer ${token || ''}`,
    'Content-Type': 'application/json',
  };

  const loadAll = async () => {
    if (!token) return;
    setError(null);
    if (!overview) setLoading(true);
    try {
      const [ovRes, uRes, rRes, pRes] = await Promise.all([
        fetch('/api/admin/overview', { headers: authHeaders }),
        fetch('/api/admin/users', { headers: authHeaders }),
        fetch('/api/admin/runs', { headers: authHeaders }),
        fetch('/api/admin/projects', { headers: authHeaders }),
      ]);
      if (!ovRes.ok) {
        const d = await ovRes.json().catch(() => ({}));
        throw new Error(d.detail || `Admin access denied (HTTP ${ovRes.status})`);
      }
      const [ov, us, rn, pr] = await Promise.all([ovRes.json(), uRes.json(), rRes.json(), pRes.json()]);
      setOverview(ov);
      setUsers(us.users || []);
      setRuns(rn.runs || []);
      setProjects(pr.projects || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load admin telemetry');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [token]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.includes('@') || newPassword.length < 6) {
      toast.error('Valid email and 6+ character password required.');
      return;
    }
    setCreatingUser(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          email: newEmail,
          password: newPassword,
          full_name: newName,
          role: newRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to create user');
      toast.success(`Created ${data.user.email} (${data.user.role})`);
      setCreateOpen(false);
      setNewEmail('');
      setNewPassword('');
      setNewName('');
      loadAll();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleDeleteUser = async (uid: string, email: string) => {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Delete failed');
      toast.success(`Deleted user ${email}`);
      setUsers((prev) => prev.filter((u) => u.id !== uid));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not delete user');
    }
  };

  const handleDeleteProject = async (pid: string, name: string) => {
    try {
      const res = await fetch(`/api/admin/projects/${encodeURIComponent(pid)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (!res.ok) throw new Error('Delete project failed');
      toast.success(`Deleted project "${name}"`);
      setProjects((prev) => prev.filter((p) => p.id !== pid));
      loadAll();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not delete project');
    }
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5]">
      <Navbar currentPath="/admin" onNavigate={onNavigate} />

      <main className="max-w-6xl mx-auto px-6 py-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-medium tracking-tight text-[#f4f4f5]">Admin Console</h1>
            <p className="text-sm text-[#a1a1aa] mt-0.5">
              Supabase users, EDA stage execution audit, and toolchain health
            </p>
          </div>
          <button
            onClick={loadAll}
            className="px-3.5 py-2 rounded-md border border-white/[0.1] hover:border-white/[0.2] bg-[#111114] text-xs font-medium text-[#f4f4f5] flex items-center gap-1.5 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
            <span>Refresh</span>
          </button>
        </div>

        {error && (
          <div className="p-4 rounded-md border border-red-500/30 bg-red-500/10 text-xs text-red-300 flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{error}</span>
          </div>
        )}

        {/* KPI Strip */}
        {overview && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-lg border border-white/[0.08] bg-[#111114] space-y-1">
              <div className="text-xs text-[#71717a]">Projects</div>
              <div className="font-mono text-2xl font-medium text-[#f4f4f5] tabular-nums">
                {overview.metrics.total_projects}
              </div>
              <div className="font-mono text-[11px] text-[#71717a]">
                {overview.metrics.digital_projects} digital · {overview.metrics.analog_projects} analog
              </div>
            </div>
            <div className="p-4 rounded-lg border border-white/[0.08] bg-[#111114] space-y-1">
              <div className="text-xs text-[#71717a]">Stage executions</div>
              <div className="font-mono text-2xl font-medium text-[#f4f4f5] tabular-nums">
                {overview.metrics.total_runs}
              </div>
              <div className="font-mono text-[11px] text-[#71717a]">
                {overview.metrics.passed_runs} passed · {overview.metrics.failed_runs} failed
              </div>
            </div>
            <div className="p-4 rounded-lg border border-white/[0.08] bg-[#111114] space-y-1">
              <div className="text-xs text-[#71717a]">Signoff pass rate</div>
              <div className="font-mono text-2xl font-medium text-[#34d399] tabular-nums">
                {overview.metrics.pass_rate_pct}%
              </div>
              <div className="font-mono text-[11px] text-[#71717a]">
                Across Stages 1–7
              </div>
            </div>
            <div className="p-4 rounded-lg border border-white/[0.08] bg-[#111114] space-y-1">
              <div className="text-xs text-[#71717a]">Artifacts stored</div>
              <div className="font-mono text-2xl font-medium text-[#f4f4f5] tabular-nums">
                {formatBytes(overview.metrics.total_storage_bytes)}
              </div>
              <div className="font-mono text-[11px] text-[#71717a]">
                {overview.metrics.total_artifacts} files hashed
              </div>
            </div>
          </div>
        )}

        {/* Radix Admin Tabs */}
        <Tabs.Root value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="space-y-4">
          <Tabs.List aria-label="Admin sections" className="flex items-center gap-1 bg-[#111114] p-0.5 rounded-md border border-white/[0.08] w-fit">
            {[
              { id: 'overview', label: 'Toolchain' },
              { id: 'users', label: `Users (${users.length})` },
              { id: 'runs', label: `Stage Runs (${runs.length})` },
              { id: 'projects', label: `Projects (${projects.length})` },
            ].map((t) => (
              <Tabs.Trigger
                key={t.id}
                value={t.id}
                className="px-3 py-1.5 rounded text-xs font-medium transition-colors text-[#71717a] hover:text-[#a1a1aa] data-[state=active]:bg-[#18181b] data-[state=active]:text-[#f4f4f5]"
              >
                {t.label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>

          {/* Overview / Toolchain */}
          <Tabs.Content value="overview" className="space-y-4">
            {overview && (
              <>
                <div className="grid sm:grid-cols-3 gap-4">
                  {Object.entries(overview.eda_tools).map(([name, info]) => {
                    const ok = Boolean(info?.available);
                    return (
                      <div key={name} className="p-4 rounded-lg border border-white/[0.08] bg-[#111114] space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-medium text-[#f4f4f5]">{name}</span>
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#a1a1aa]">
                            <span className={`w-1.5 h-1.5 rounded-full ${ok ? 'bg-[#34d399]' : 'bg-[#f87171]'}`} />
                            {ok ? 'Ready' : 'Offline'}
                          </span>
                        </div>
                        <div className="font-mono text-xs text-[#71717a] truncate">
                          {info?.path || info?.image || 'Configured'}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="p-5 rounded-lg border border-white/[0.08] bg-[#111114] grid sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <div className="text-[#71717a]">OpenRouter model</div>
                    <div className="font-mono text-[#f4f4f5] mt-1">
                      {overview.openrouter_model} ({overview.openrouter_configured ? 'API key active' : 'Missing key'})
                    </div>
                  </div>
                  <div>
                    <div className="text-[#71717a]">Supabase endpoint</div>
                    <div className="font-mono text-[#f4f4f5] mt-1">{overview.supabase_url}</div>
                  </div>
                </div>
              </>
            )}
          </Tabs.Content>

          {/* Users */}
          <Tabs.Content value="users" className="space-y-4">
            <div className="flex justify-end">
              <Dialog.Root open={createOpen} onOpenChange={setCreateOpen}>
                <Dialog.Trigger asChild>
                  <button className="px-3.5 py-2 rounded-md bg-[#f4f4f5] hover:bg-white text-[#09090b] text-xs font-medium flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Create user</span>
                  </button>
                </Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
                  <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/[0.12] bg-[#111114] p-6 shadow-2xl space-y-5">
                    <div className="flex items-start justify-between">
                      <div>
                        <Dialog.Title className="text-base font-medium text-[#f4f4f5]">Create Supabase user</Dialog.Title>
                        <Dialog.Description className="text-xs text-[#a1a1aa] mt-1">
                          Creates a confirmed account immediately.
                        </Dialog.Description>
                      </div>
                      <Dialog.Close asChild>
                        <button className="text-[#71717a] hover:text-[#f4f4f5] p-1" aria-label="Close">
                          <X className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      </Dialog.Close>
                    </div>
                    <form onSubmit={handleCreateUser} className="space-y-4">
                      <div className="space-y-1.5">
                        <label htmlFor="adm-name" className="block text-xs font-medium text-[#a1a1aa]">Full name</label>
                        <input id="adm-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Priya Nair" className="w-full bg-[#09090b] border border-white/[0.1] rounded-md px-3 py-2 text-sm text-[#f4f4f5] outline-none focus:border-[#22d3ee]" />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="adm-email" className="block text-xs font-medium text-[#a1a1aa]">Email</label>
                        <input id="adm-email" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="priya@northnode.eda" className="w-full bg-[#09090b] border border-white/[0.1] rounded-md px-3 py-2 text-sm text-[#f4f4f5] outline-none focus:border-[#22d3ee]" />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="adm-pass" className="block text-xs font-medium text-[#a1a1aa]">Password</label>
                        <input id="adm-pass" type="password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Minimum 6 characters" className="w-full bg-[#09090b] border border-white/[0.1] rounded-md px-3 py-2 text-sm text-[#f4f4f5] outline-none focus:border-[#22d3ee]" />
                      </div>
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[#a1a1aa]">Role</span>
                        <div className="grid grid-cols-2 gap-2">
                          {(['engineer', 'admin'] as const).map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => setNewRole(r)}
                              className={`py-2 rounded-md border text-xs font-medium capitalize ${
                                newRole === r ? 'bg-[#18181b] border-[#22d3ee] text-[#f4f4f5]' : 'bg-[#09090b] border-white/[0.08] text-[#a1a1aa]'
                              }`}
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex justify-end gap-2 pt-2">
                        <Dialog.Close asChild>
                          <button type="button" className="px-3.5 py-2 rounded-md border border-white/[0.1] text-xs text-[#a1a1aa]">Cancel</button>
                        </Dialog.Close>
                        <button type="submit" disabled={creatingUser} className="px-4 py-2 rounded-md bg-[#f4f4f5] text-[#09090b] text-xs font-medium flex items-center gap-1.5">
                          {creatingUser && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Create</span>
                        </button>
                      </div>
                    </form>
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            </div>

            <div className="rounded-lg border border-white/[0.08] bg-[#111114] overflow-hidden">
              <table className="eda-table">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Confirmed</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="font-mono text-xs text-[#f4f4f5]">{u.email}</td>
                      <td className="text-[#a1a1aa]">{u.full_name || '—'}</td>
                      <td className="font-mono text-xs capitalize text-[#22d3ee]">{u.role}</td>
                      <td className="font-mono text-xs text-[#a1a1aa]">{u.confirmed ? 'Yes' : 'Pending'}</td>
                      <td>
                        {u.id !== user?.id ? (
                          <button
                            onClick={() => handleDeleteUser(u.id, u.email)}
                            className="text-[#71717a] hover:text-[#f87171] p-1 rounded"
                            title="Delete user"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        ) : (
                          <span className="font-mono text-[11px] text-[#71717a]">You</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Tabs.Content>

          {/* Stage Runs */}
          <Tabs.Content value="runs">
            <div className="rounded-lg border border-white/[0.08] bg-[#111114] overflow-x-auto">
              <table className="eda-table">
                <thead>
                  <tr>
                    <th>Stage</th>
                    <th>Tool</th>
                    <th>Status</th>
                    <th>Exit</th>
                    <th>Duration</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.id}>
                      <td className="font-mono text-xs text-[#f4f4f5]">
                        0{r.stage_number} · {r.stage_name}
                      </td>
                      <td className="text-xs text-[#a1a1aa]">{r.tool_name}</td>
                      <td className="font-mono text-xs">
                        <span className={r.status === 'passed' ? 'text-[#34d399]' : 'text-[#f87171]'}>
                          {r.status}
                        </span>
                      </td>
                      <td className="font-mono text-xs text-[#a1a1aa] tabular-nums">{r.exit_code}</td>
                      <td className="font-mono text-xs text-[#a1a1aa] tabular-nums">{r.execution_time_ms} ms</td>
                      <td className="font-mono text-xs text-[#71717a]">
                        {r.created_at ? new Date(r.created_at).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Tabs.Content>

          {/* Projects */}
          <Tabs.Content value="projects">
            <div className="rounded-lg border border-white/[0.08] bg-[#111114] overflow-x-auto">
              <table className="eda-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Workflow</th>
                    <th>Stage</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((p) => (
                    <tr key={p.id}>
                      <td className="text-sm font-medium text-[#f4f4f5]">{p.name}</td>
                      <td className="font-mono text-xs capitalize text-[#a1a1aa]">{p.workflow_type}</td>
                      <td className="font-mono text-xs text-[#a1a1aa] tabular-nums">{p.current_stage}/7</td>
                      <td className="flex items-center gap-3">
                        <button
                          onClick={() => onOpenProject(p.id)}
                          className="text-xs text-[#22d3ee] hover:underline inline-flex items-center gap-1"
                        >
                          Open <ArrowRight className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => handleDeleteProject(p.id, p.name)}
                          className="text-[#71717a] hover:text-[#f87171] p-1 rounded"
                          title="Delete project"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Tabs.Content>
        </Tabs.Root>
      </main>
    </div>
  );
};
