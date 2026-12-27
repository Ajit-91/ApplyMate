import { useAuth } from '../context/AuthContext';
import { Link } from '../lib/router';

const configuredExtensionUrl = (
  import.meta as unknown as { env?: Record<string, string | undefined> }
).env?.VITE_EXTENSION_DOWNLOAD_URL?.trim();

const EXTENSION_DOWNLOAD_URL =
  configuredExtensionUrl && configuredExtensionUrl.startsWith('https://')
    ? configuredExtensionUrl
    : 'https://github.com/Ajit-91/ApplyMate/releases/latest';

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Check any job before applying',
    description:
      'Paste a job link on the web or in Telegram to get a concise snapshot of company size, funding outlook, employee reviews, online presence, goals, and an overall fit score.',
  },
  {
    step: '02',
    title: 'Save roles & reach recruiters',
    description:
      'Save promising openings to your dashboard and generate tailored LinkedIn connection notes, direct messages, and recruiter emails using only the details you choose to share.',
  },
  {
    step: '03',
    title: 'Autofill forms right in Chrome',
    description:
      'Open any job application and use the Chrome extension to fill your profile details, work history, education, and attach your saved PDF resume — then review and submit yourself.',
  },
  {
    step: '04',
    title: 'Walk into interviews prepared',
    description:
      'Switch a job to Interviewing to unlock likely rounds, revision topics, web-backed questions, STAR stories from your own experience, and public salary research.',
  },
];

const FEATURES = [
  {
    title: 'Company & Role Check',
    description:
      'Verify whether a company looks credible and worth your time before spending effort on a long application.',
    icon: (
      <path
        d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  {
    title: 'Saved Jobs Tracker',
    description:
      'Keep every role organized from Saved to Applied and Interviewing, with personal notes and source links in one place.',
    icon: (
      <path
        d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  {
    title: 'Recruiter Outreach',
    description:
      'Get concise LinkedIn connection notes (under 300 characters), DMs, and emails with one-click copy and regenerate.',
    icon: (
      <path
        d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  {
    title: 'Chrome Autofill',
    description:
      'Preview every matched field before filling, keep sensitive items unchecked by default, and attach your resume PDF in seconds.',
    icon: (
      <path
        d="M13 10V3L4 14h7v7l9-11h-7z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  {
    title: 'Interview & Salary Prep',
    description:
      'Study checklists, realistic round breakdowns, talking points grounded in your experience, and public pay ranges with sources.',
    icon: (
      <path
        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  {
    title: 'Telegram Companion',
    description:
      'Forward any job link to your linked Telegram chat to get the quick company review and save it directly to your list.',
    icon: (
      <path
        d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
];

const SAFEGUARDS = [
  {
    title: 'You decide what gets shared',
    description:
      'Turn sharing on or off for every profile field individually. Personal contact info, salary, and demographics stay private unless you explicitly opt in.',
  },
  {
    title: 'You always click Submit',
    description:
      'ApplyMate never submits a job application for you, never skips logins or verification checks, and flags anything that needs your personal input.',
  },
  {
    title: 'Private resume storage',
    description:
      'Keep multiple PDF resumes safely in your account, pick a default, and attach them only when you choose. Resume files are never read by AI.',
  },
  {
    title: 'Protected personal account',
    description:
      'Simple email and password sign-in with encrypted storage, private sessions, and strict account separation so only you can view your data.',
  },
];

const INSTALL_STEPS = [
  {
    number: '1',
    title: 'Download & unzip',
    detail: 'Grab the latest extension zip from GitHub Releases and extract it to a folder.',
  },
  {
    number: '2',
    title: 'Enable Developer mode',
    detail: 'Open chrome://extensions in Chrome and toggle Developer mode in the top-right corner.',
  },
  {
    number: '3',
    title: 'Load unpacked',
    detail: 'Click Load unpacked, select the extracted folder, and sign in with your account.',
  },
];

export function LandingPage() {
  const { user, loading } = useAuth();

  return (
    <main className="relative mx-auto max-w-6xl overflow-hidden px-4 pb-24 pt-14 sm:px-6 sm:pt-20">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 left-1/2 h-80 w-[44rem] -translate-x-1/2 rounded-full bg-emerald-500/10 blur-3xl"
      />

      <section className="relative mx-auto max-w-3xl text-center">
        <p className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-medium tracking-wide text-emerald-300">
          Your privacy-first job search workspace
        </p>
        <h1 className="mt-6 text-4xl font-semibold tracking-tight text-white sm:text-5xl sm:leading-tight">
          Research smarter, reach out faster, and fill forms without the busywork
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
          Check if a company is worth your time, organize saved jobs, craft tailored recruiter
          messages, prepare for interviews, and autofill applications right in Chrome — while you
          stay in complete control.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          {!loading && user ? (
            <Link
              to="/dashboard"
              className="w-full rounded-lg bg-emerald-500 px-6 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/15 transition hover:bg-emerald-400 sm:w-auto"
            >
              Open dashboard
            </Link>
          ) : (
            <>
              <Link
                to="/register"
                className="w-full rounded-lg bg-emerald-500 px-6 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/15 transition hover:bg-emerald-400 sm:w-auto"
              >
                Create free account
              </Link>
              <Link
                to="/login"
                className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-6 py-3 text-sm font-medium text-slate-100 transition hover:border-slate-500 hover:bg-slate-900 sm:w-auto"
              >
                Sign in with email
              </Link>
            </>
          )}
        </div>

        <div className="mt-5">
          <a
            href={EXTENSION_DOWNLOAD_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 underline decoration-slate-600 underline-offset-4 transition hover:text-emerald-300 hover:decoration-emerald-400"
          >
            Download Chrome Extension from GitHub
            <span aria-hidden="true">↗</span>
          </a>
        </div>
      </section>

      <section aria-labelledby="how-it-works" className="relative mt-20">
        <div className="text-center">
          <h2
            id="how-it-works"
            className="text-xs font-semibold uppercase tracking-widest text-emerald-400"
          >
            How it works
          </h2>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-white">
            From job link to confident application in four steps
          </p>
        </div>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {WORKFLOW_STEPS.map((item) => (
            <article
              key={item.step}
              className="rounded-2xl border border-slate-800 bg-slate-900/55 p-6 transition hover:border-slate-700"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 font-mono text-xs font-semibold text-emerald-300">
                {item.step}
              </span>
              <h3 className="mt-4 text-base font-semibold text-white">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">{item.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="features" className="mt-20">
        <div className="text-center">
          <h2
            id="features"
            className="text-xs font-semibold uppercase tracking-widest text-emerald-400"
          >
            Everything included
          </h2>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-white">
            Built for thoughtful, high-quality applications
          </p>
        </div>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <article
              key={feature.title}
              className="rounded-2xl border border-slate-800/80 bg-slate-900/40 p-6 transition hover:border-slate-700"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-950 text-emerald-400">
                <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
                  {feature.icon}
                </svg>
              </span>
              <h3 className="mt-4 text-base font-semibold text-white">{feature.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">{feature.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="chrome-extension"
        className="mt-20 rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-emerald-950/30 p-7 sm:p-10"
      >
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
              Chrome Extension
            </p>
            <h2 id="chrome-extension" className="mt-2 text-2xl font-semibold text-white">
              Autofill applications right inside your browser
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              The ApplyMate extension is distributed directly from GitHub — no store delays, full
              transparency. Use it to scan application forms, preview every field, attach your
              resume, and access your saved outreach messages while browsing.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <a
              href={EXTENSION_DOWNLOAD_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Download from GitHub
              <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {INSTALL_STEPS.map((item) => (
            <div
              key={item.number}
              className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-4"
            >
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-xs font-semibold text-emerald-300">
                  {item.number}
                </span>
                <h3 className="text-sm font-medium text-white">{item.title}</h3>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="principles" className="mt-20">
        <div className="text-center">
          <h2
            id="principles"
            className="text-xs font-semibold uppercase tracking-widest text-slate-400"
          >
            Built-in safeguards
          </h2>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-white">
            Your privacy and final say always come first
          </p>
        </div>
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          {SAFEGUARDS.map((item) => (
            <article
              key={item.title}
              className="rounded-2xl border border-slate-800/80 bg-slate-900/35 p-6"
            >
              <h3 className="text-base font-semibold text-white">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">{item.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-20 rounded-2xl border border-slate-800 bg-slate-900/65 p-8 text-center sm:p-10">
        <h2 className="text-2xl font-semibold text-white">
          Ready to simplify your next job application?
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-300">
          Set up your profile once, paste your first job link to see a full company review, and
          connect the Chrome extension whenever you are ready to apply.
        </p>
        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          {!loading && user ? (
            <Link
              to="/dashboard"
              className="w-full rounded-lg bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 sm:w-auto"
            >
              Go to dashboard
            </Link>
          ) : (
            <Link
              to="/register"
              className="w-full rounded-lg bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 sm:w-auto"
            >
              Get started for free
            </Link>
          )}
          <a
            href={EXTENSION_DOWNLOAD_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-6 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:text-white sm:w-auto"
          >
            Get Chrome Extension ↗
          </a>
        </div>
      </section>
    </main>
  );
}
