import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Cpu, LayoutGrid, LogOut, User } from 'lucide-react';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocsPage } from './pages/DocsPage';
import { AdminPage } from './pages/AdminPage';
import App from './App';

function normalizePath(pathname: string): string {
  const clean = pathname.split('?')[0];
  if (!clean || clean === '/') return '/';
  if (clean.startsWith('/auth')) return '/auth';
  if (clean.startsWith('/dashboard')) return '/dashboard';
  if (clean.startsWith('/docs')) return '/docs';
  if (clean.startsWith('/admin')) return '/admin';
  if (clean.startsWith('/workspace')) return '/workspace';
  return '/';
}

function getActivePath(): string {
  if (window.location.hash && window.location.hash.startsWith('#/')) {
    return normalizePath(window.location.hash.slice(1));
  }
  return normalizePath(window.location.pathname);
}

const RouterView: React.FC = () => {
  const { user, loading, logout } = useAuth();
  const [path, setPath] = useState<string>(() => getActivePath());

  useEffect(() => {
    const syncRoute = () => setPath(getActivePath());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const navigate = (target: string) => {
    const normalized = target.startsWith('/') ? target : `/${target}`;
    window.location.hash = `#${normalized}`;
    setPath(normalizePath(normalized));
    window.scrollTo(0, 0);
  };

  const openProjectInStudio = (projectId: string) => {
    navigate(`/workspace?projectId=${encodeURIComponent(projectId)}`);
  };

  if (path === '/auth') {
    return <AuthPage onNavigate={navigate} />;
  }

  if (path === '/docs') {
    return <DocsPage onNavigate={navigate} />;
  }

  if ((path === '/dashboard' || path === '/workspace' || path === '/admin') && loading) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center text-xs font-mono text-[#71717a]">
        Verifying session...
      </div>
    );
  }

  if ((path === '/dashboard' || path === '/workspace' || path === '/admin') && !loading && !user) {
    return <AuthPage onNavigate={navigate} />;
  }

  if (path === '/admin') {
    if (!loading && user?.role !== 'admin') {
      return <DashboardPage onNavigate={navigate} onOpenProject={openProjectInStudio} />;
    }
    return <AdminPage onNavigate={navigate} onOpenProject={openProjectInStudio} />;
  }

  if (path === '/dashboard') {
    return <DashboardPage onNavigate={navigate} onOpenProject={openProjectInStudio} />;
  }

  if (path === '/workspace') {
    return (
      <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#07080b]">
        {/* Studio Navigation Breadcrumb Bar */}
        <div className="h-9 shrink-0 border-b border-[#1e2432] bg-[#07080b] px-3 flex items-center justify-between text-[11px]">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-1.5 text-[#a0abc0] hover:text-white px-2 py-1 rounded hover:bg-[#131720] transition-colors font-mono"
            >
              <Cpu className="w-3.5 h-3.5 text-cyan-400" />
              <span>NorthNode</span>
            </button>
            <span className="text-[#2e374b]">/</span>
            <button
              onClick={() => navigate('/dashboard')}
              className="flex items-center gap-1 text-[#a0abc0] hover:text-cyan-400 px-2 py-1 rounded hover:bg-[#131720] transition-colors"
            >
              <ArrowLeft className="w-3 h-3" />
              <LayoutGrid className="w-3 h-3" />
              <span>Projects</span>
            </button>
            <button
              onClick={() => navigate('/docs')}
              className="hidden sm:flex items-center gap-1 text-[#a0abc0] hover:text-cyan-400 px-2 py-1 rounded hover:bg-[#131720] transition-colors"
            >
              <BookOpen className="w-3 h-3" />
              <span>PDK &amp; Docs</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {user ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-[#a0abc0] bg-[#131720] border border-[#1e2432] px-2 py-0.5 rounded">
                  <User className="w-3 h-3 text-emerald-400" />
                  <span className="max-w-[140px] truncate">{user.full_name || user.email}</span>
                </span>
                <button
                  onClick={() => {
                    logout();
                    navigate('/auth');
                  }}
                  title="Sign out"
                  className="text-[#68758e] hover:text-red-400 p-1 rounded hover:bg-[#131720]"
                >
                  <LogOut className="w-3 h-3" />
                </button>
              </>
            ) : (
              <button
                onClick={() => navigate('/auth')}
                className="text-cyan-400 hover:text-cyan-300 font-medium px-2 py-0.5 rounded border border-cyan-500/30 bg-cyan-500/10"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Existing Full-Featured EDA Studio */}
        <div className="flex-1 min-h-0 overflow-hidden">
          <App />
        </div>
      </div>
    );
  }

  return <LandingPage onNavigate={navigate} />;
};

export const RouterApp: React.FC = () => (
  <AuthProvider>
    <RouterView />
    <Toaster
      theme="dark"
      position="bottom-right"
      toastOptions={{
        style: {
          background: '#111114',
          border: '1px solid rgba(244, 244, 245, 0.12)',
          color: '#f4f4f5',
          fontSize: '13px',
        },
      }}
    />
  </AuthProvider>
);

export default RouterApp;
