import React, { useState } from 'react';
import { Eye, EyeOff, ArrowRight, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import * as Tabs from '@radix-ui/react-tabs';
import { toast } from 'sonner';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';

interface AuthPageProps {
  onNavigate: (path: string) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onNavigate }) => {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!email.trim() || !email.includes('@')) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
        toast.success('Signed in to NorthNode EDA');
        onNavigate('/dashboard');
      } else {
        const res = await signup(email, password, fullName);
        if (res.requiresConfirmation) {
          setInfoMsg('Account created. Confirm your email address, then sign in.');
          toast.info('Check your inbox to confirm your email.');
          setMode('login');
        } else {
          toast.success('Account created');
          onNavigate('/dashboard');
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5] flex flex-col">
      <Navbar currentPath="/auth" onNavigate={onNavigate} />

      <div className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md space-y-6">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-medium tracking-tight text-[#f4f4f5]">
              {mode === 'login' ? 'Sign in to NorthNode EDA' : 'Create an account'}
            </h1>
            <p className="text-sm text-[#a1a1aa]">
              Access your Digital and Analog tapeout projects stored in Supabase.
            </p>
          </div>

          <Tabs.Root
            value={mode}
            onValueChange={(val) => {
              setMode(val as 'login' | 'signup');
              setErrorMsg(null);
            }}
            className="rounded-lg border border-white/[0.08] bg-[#111114] p-6 space-y-5"
          >
            <Tabs.List aria-label="Authentication mode" className="flex rounded-md bg-[#09090b] p-0.5 border border-white/[0.08]">
              <Tabs.Trigger
                value="login"
                className="flex-1 py-1.5 rounded text-xs font-medium transition-colors text-[#71717a] hover:text-[#a1a1aa] data-[state=active]:bg-[#18181b] data-[state=active]:text-[#f4f4f5]"
              >
                Sign in
              </Tabs.Trigger>
              <Tabs.Trigger
                value="signup"
                className="flex-1 py-1.5 rounded text-xs font-medium transition-colors text-[#71717a] hover:text-[#a1a1aa] data-[state=active]:bg-[#18181b] data-[state=active]:text-[#f4f4f5]"
              >
                Create account
              </Tabs.Trigger>
            </Tabs.List>

            {errorMsg && (
              <div className="p-3 rounded-md border border-red-500/30 bg-red-500/10 text-red-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="p-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                <span>{infoMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div className="space-y-1.5">
                  <label htmlFor="auth-name" className="block text-xs font-medium text-[#a1a1aa]">
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    name="full_name"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="w-full bg-[#09090b] border border-white/[0.1] focus:border-[#22d3ee] rounded-md px-3 py-2 text-sm text-[#f4f4f5] placeholder-[#71717a] outline-none transition-colors"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="auth-email" className="block text-xs font-medium text-[#a1a1aa]">
                  Email address
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="engineer@company.com"
                  className="w-full bg-[#09090b] border border-white/[0.1] focus:border-[#22d3ee] rounded-md px-3 py-2 text-sm text-[#f4f4f5] placeholder-[#71717a] outline-none transition-colors"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="auth-password" className="block text-xs font-medium text-[#a1a1aa]">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full bg-[#09090b] border border-white/[0.1] focus:border-[#22d3ee] rounded-md pl-3 pr-10 py-2 text-sm text-[#f4f4f5] placeholder-[#71717a] outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#71717a] hover:text-[#f4f4f5]"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" strokeWidth={1.5} /> : <Eye className="w-4 h-4" strokeWidth={1.5} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-md bg-[#f4f4f5] hover:bg-white disabled:opacity-60 text-[#09090b] font-medium text-sm flex items-center justify-center gap-2 transition-colors"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                    <span>{mode === 'login' ? 'Signing in...' : 'Creating account...'}</span>
                  </>
                ) : (
                  <>
                    <span>{mode === 'login' ? 'Sign in' : 'Create account'}</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                  </>
                )}
              </button>
            </form>
          </Tabs.Root>
        </div>
      </div>
    </div>
  );
};
