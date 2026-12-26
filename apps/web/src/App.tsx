import { useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RouterProvider, useRouter } from './lib/router';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { DashboardPage } from './pages/DashboardPage';
import { LandingPage } from './pages/LandingPage';
import { ProfilePage } from './pages/ProfilePage';
import { ResumesPage } from './pages/ResumesPage';
import { SavedJobDetailPage } from './pages/SavedJobDetailPage';

function Redirect({ to }: { to: string }) {
  const { navigate } = useRouter();
  useEffect(() => {
    navigate(to, { replace: true });
  }, [navigate, to]);
  return null;
}

function AppRoutes() {
  const { path } = useRouter();
  const { user, loading } = useAuth();

  if (path === '/login') {
    if (!loading && user) {
      return <Redirect to="/dashboard" />;
    }
    return <LoginPage />;
  }

  if (path === '/register') {
    if (!loading && user) {
      return <Redirect to="/profile" />;
    }
    return <RegisterPage />;
  }

  if (path === '/dashboard') {
    if (loading) {
      return (
        <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <p className="text-sm text-slate-400">Checking your session…</p>
        </main>
      );
    }
    if (!user) {
      return <Redirect to="/login" />;
    }
    return <DashboardPage />;
  }

  if (path.startsWith('/jobs/')) {
    if (loading) {
      return (
        <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
          <p className="text-sm text-slate-400">Checking your session…</p>
        </main>
      );
    }
    if (!user) {
      return <Redirect to="/login" />;
    }
    const jobId = decodeURIComponent(path.slice('/jobs/'.length).split('/')[0] ?? '');
    return <SavedJobDetailPage jobId={jobId} />;
  }

  if (path === '/profile') {
    if (loading) {
      return (
        <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
          <p className="text-sm text-slate-400">Checking your session…</p>
        </main>
      );
    }
    if (!user) {
      return <Redirect to="/login" />;
    }
    return <ProfilePage />;
  }

  if (path === '/resumes') {
    if (loading) {
      return (
        <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
          <p className="text-sm text-slate-400">Checking your session…</p>
        </main>
      );
    }
    if (!user) {
      return <Redirect to="/login" />;
    }
    return <ResumesPage />;
  }

  return <LandingPage />;
}

export interface AppProps {
  initialPath?: string;
  skipInitialAuthFetch?: boolean;
}

export function App({ initialPath, skipInitialAuthFetch = false }: AppProps = {}) {
  return (
    <RouterProvider {...(initialPath ? { initialPath } : {})}>
      <AuthProvider skipInitialFetch={skipInitialAuthFetch}>
        <div className="min-h-screen bg-slate-950 text-slate-100">
          <Navbar />
          <AppRoutes />
        </div>
      </AuthProvider>
    </RouterProvider>
  );
}
