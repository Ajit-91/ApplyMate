import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Link, useRouter } from '../lib/router';

export function Navbar() {
  const { user, logout, loading } = useAuth();
  const { path, navigate } = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      navigate('/');
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          to="/"
          className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-sm font-bold text-emerald-400 ring-1 ring-emerald-500/30"
          >
            A
          </span>
          <span>ApplyMate</span>
        </Link>

        <nav aria-label="Primary navigation" className="flex items-center gap-2 sm:gap-3">
          {!loading && user ? (
            <>
              <Link
                to="/dashboard"
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  path === '/dashboard' || path.startsWith('/jobs/')
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                Dashboard
              </Link>
              <Link
                to="/profile"
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  path === '/profile'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                Profile
              </Link>
              <Link
                to="/resumes"
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  path === '/resumes'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                Resumes
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                disabled={signingOut}
                className="rounded-md border border-slate-700 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  path === '/login'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                Sign in
              </Link>
              <Link
                to="/register"
                className="rounded-md bg-emerald-500 px-3.5 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                Create account
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
