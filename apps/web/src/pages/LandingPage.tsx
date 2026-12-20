import { useAuth } from '../context/AuthContext';
import { Link } from '../lib/router';

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Maintain your profile once',
    description:
      'Keep contact details, education, experience, skills, projects, and reusable answers structured under your account.',
  },
  {
    step: '02',
    title: 'Policy-controlled field mapping',
    description:
      'ApplyMate inspects form metadata and maps fields against a strict Field Registry. Raw profile values stay on the server by default.',
  },
  {
    step: '03',
    title: 'You approve every submission',
    description:
      'Sensitive answers stay flagged for review, CAPTCHA/MFA pauses for you, and final submission never happens without explicit approval.',
  },
];

const PRINCIPLES = [
  {
    title: 'Privacy by default',
    description:
      'Field policies separate key metadata from actual profile values. Sensitive details like salary and work authorization always require review.',
  },
  {
    title: 'No silent auto-submit',
    description:
      'Review completed forms before anything is sent. Every final submit requires an explicit, task-specific, auditable user approval.',
  },
  {
    title: 'Safe account security',
    description:
      'Email/password authentication with bcrypt hashing, short-lived HttpOnly JWT cookies, rotating hashed refresh tokens, and CSRF protection.',
  },
  {
    title: 'Direct URL focus',
    description:
      'Built for reliable, user-supplied application forms without risky scraping, CAPTCHA bypassing, or unattended guessing.',
  },
];

export function LandingPage() {
  const { user, loading } = useAuth();

  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-14 sm:px-6 sm:pt-20">
      <section className="mx-auto max-w-3xl text-center">
        <p className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium tracking-wide text-emerald-300">
          Privacy-first form automation
        </p>
        <h1 className="mt-6 text-4xl font-semibold tracking-tight text-white sm:text-5xl">
          Fill repetitive application forms without giving up control
        </h1>
        <p className="mt-5 text-base leading-relaxed text-slate-300 sm:text-lg">
          Maintain your structured career profile once. ApplyMate maps form fields through a
          policy-controlled registry, pauses when human judgment is needed, and waits for your
          explicit approval before submitting.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          {!loading && user ? (
            <Link
              to="/profile"
              className="w-full rounded-lg bg-emerald-500 px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 sm:w-auto"
            >
              Open your profile
            </Link>
          ) : (
            <>
              <Link
                to="/register"
                className="w-full rounded-lg bg-emerald-500 px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 sm:w-auto"
              >
                Create free account
              </Link>
              <Link
                to="/login"
                className="w-full rounded-lg border border-slate-700 bg-slate-900/60 px-6 py-3 text-sm font-medium text-slate-100 transition hover:border-slate-500 hover:bg-slate-900 sm:w-auto"
              >
                Sign in with email
              </Link>
            </>
          )}
        </div>
      </section>

      <section aria-labelledby="how-it-works" className="mt-20">
        <h2
          id="how-it-works"
          className="text-center text-xs font-semibold uppercase tracking-widest text-slate-400"
        >
          How ApplyMate works
        </h2>
        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {WORKFLOW_STEPS.map((item) => (
            <article
              key={item.step}
              className="rounded-xl border border-slate-800 bg-slate-900/50 p-6"
            >
              <span className="font-mono text-xs font-semibold text-emerald-400">{item.step}</span>
              <h3 className="mt-3 text-lg font-medium text-white">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">{item.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="principles" className="mt-16">
        <h2
          id="principles"
          className="text-center text-xs font-semibold uppercase tracking-widest text-slate-400"
        >
          Built-in safeguards
        </h2>
        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          {PRINCIPLES.map((item) => (
            <article
              key={item.title}
              className="rounded-xl border border-slate-800/80 bg-slate-900/35 p-6"
            >
              <h3 className="text-base font-medium text-white">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">{item.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-16 rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center">
        <h2 className="text-xl font-semibold text-white">Ready to set up your profile?</h2>
        <p className="mx-auto mt-2 max-w-xl text-sm text-slate-300">
          Phase 1 provides email/password accounts, structured profile management, and transparent
          Field Registry privacy policies. Resume storage and browser automation arrive in upcoming
          phases.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          {!loading && user ? (
            <Link
              to="/profile"
              className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Go to profile
            </Link>
          ) : (
            <Link
              to="/register"
              className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Get started
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}
