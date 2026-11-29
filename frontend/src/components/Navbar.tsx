import React from 'react';
import { Cpu, LogOut, User, ArrowRight, BookOpen, LayoutGrid, Shield } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface NavbarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentPath, onNavigate }) => {
  const { user, logout } = useAuth();

  const navLinkClass = (path: string) =>
    `px-3 py-1.5 rounded-md text-sm font-medium transition-colors flex items-center gap-2 ${
      currentPath === path
        ? 'bg-[#18181b] text-[#f4f4f5] border border-white/[0.1]'
        : 'text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#111114]'
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#09090b]/95 backdrop-blur-sm">
      <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between gap-4">
        <button
          onClick={() => onNavigate('/')}
          className="flex items-center gap-2.5 text-left"
        >
          <Cpu className="w-4 h-4 text-[#a1a1aa]" strokeWidth={1.5} />
          <span className="text-sm font-medium tracking-tight text-[#f4f4f5]">
            NorthNode
          </span>
          <span className="text-xs font-mono text-[#71717a] hidden sm:inline">
            EDA
          </span>
        </button>

        <nav className="flex items-center gap-2">
          {user && (
            <button onClick={() => onNavigate('/dashboard')} className={navLinkClass('/dashboard')}>
              <LayoutGrid className="w-4 h-4 text-[#71717a]" strokeWidth={1.5} />
              <span>Projects</span>
            </button>
          )}
          {user?.role === 'admin' && (
            <button onClick={() => onNavigate('/admin')} className={navLinkClass('/admin')}>
              <Shield className="w-4 h-4 text-[#71717a]" strokeWidth={1.5} />
              <span>Admin</span>
            </button>
          )}
          <button onClick={() => onNavigate('/docs')} className={navLinkClass('/docs')}>
            <BookOpen className="w-4 h-4 text-[#71717a]" strokeWidth={1.5} />
            <span>PDK &amp; Docs</span>
          </button>

          <div className="h-4 w-px bg-white/[0.08] mx-1" />

          {user ? (
            <div className="flex items-center gap-2">
              <div className="hidden md:flex items-center gap-2 text-xs text-[#a1a1aa] px-2.5 py-1.5 rounded-md bg-[#111114] border border-white/[0.08]">
                <User className="w-3.5 h-3.5 text-[#71717a]" strokeWidth={1.5} />
                <span className="max-w-[140px] truncate">{user.full_name || user.email}</span>
              </div>
              <button
                onClick={() => {
                  logout();
                  onNavigate('/');
                }}
                title="Sign out"
                className="p-1.5 rounded-md text-[#71717a] hover:text-[#f4f4f5] hover:bg-[#111114] transition-colors"
              >
                <LogOut className="w-4 h-4" strokeWidth={1.5} />
              </button>
              <button
                onClick={() => onNavigate('/workspace')}
                className="px-3.5 py-1.5 rounded-md bg-[#f4f4f5] hover:bg-white text-[#09090b] text-sm font-medium flex items-center gap-1.5 transition-colors"
              >
                <span>Open Studio</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={() => onNavigate('/auth')}
                className="px-3.5 py-1.5 rounded-md bg-[#f4f4f5] hover:bg-white text-[#09090b] text-sm font-medium flex items-center gap-1.5 transition-colors"
              >
                <span>Sign in</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
};
