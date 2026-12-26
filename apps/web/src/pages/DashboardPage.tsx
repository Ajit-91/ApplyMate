import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  AnalyzeJobResponse,
  SavedJobStatus,
  SavedJobSummary,
  TelegramAccountStatusResponse,
} from '@applymate/shared-types';
import { JobAnalysisCard } from '../components/JobAnalysisCard';
import { SavedJobsSection, formatSavedJobStatusLabel } from '../components/SavedJobsSection';
import { TelegramLinkCard } from '../components/TelegramLinkCard';
import { ApiClientError, api } from '../lib/api';
import { formatRelativeTime } from '../lib/task-utils';

export interface DashboardPageProps {
  initialSavedJobs?: SavedJobSummary[];
  initialTelegramStatus?: TelegramAccountStatusResponse;
  skipInitialFetch?: boolean;
}

export function DashboardPage({
  initialSavedJobs,
  initialTelegramStatus,
  skipInitialFetch = false,
}: DashboardPageProps = {}) {
  const [savedJobs, setSavedJobs] = useState<SavedJobSummary[]>(initialSavedJobs ?? []);
  const [loading, setLoading] = useState(!initialSavedJobs && !skipInitialFetch);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(
    initialSavedJobs ? new Date().toISOString() : null,
  );
  const [applicationUrl, setApplicationUrl] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [savingAnalysis, setSavingAnalysis] = useState(false);
  const [analysisPreview, setAnalysisPreview] = useState<AnalyzeJobResponse | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const counts = useMemo(() => {
    const out = {
      total: savedJobs.length,
      saved: 0,
      applied: 0,
      interviewing: 0,
      closed: 0,
    };
    for (const job of savedJobs) {
      if (job.status === 'SAVED') out.saved += 1;
      else if (job.status === 'APPLIED') out.applied += 1;
      else if (job.status === 'INTERVIEWING') out.interviewing += 1;
      else out.closed += 1;
    }
    return out;
  }, [savedJobs]);

  const fetchJobs = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await api.listSavedJobs();
      setSavedJobs(res.jobs);
      setLastSyncedAt(new Date().toISOString());
      if (!silent) setError(null);
    } catch (err) {
      if (!silent) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load saved jobs.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const fetchInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const jobsRes = await api.listSavedJobs();
      setSavedJobs(jobsRes.jobs);
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!skipInitialFetch) {
      void fetchInitial();
    }
  }, [fetchInitial, skipInitialFetch]);

  const handleAnalyzeJob = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setAnalyzeError(null);
    setMessage(null);
    const trimmedUrl = applicationUrl.trim();
    if (!trimmedUrl) {
      setAnalyzeError('Enter the HTTPS job URL to analyze.');
      return;
    }
    if (!trimmedUrl.startsWith('https://')) {
      setAnalyzeError('Only public HTTPS job URLs are supported.');
      return;
    }
    setAnalyzing(true);
    setAnalysisPreview(null);
    try {
      const res = await api.analyzeJob(trimmedUrl);
      setAnalysisPreview(res);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.requestId
            ? `${err.message} (Ref: ${err.requestId.slice(0, 8)})`
            : err.message
          : 'Unable to analyze this job URL.';
      setAnalyzeError(msg);
      setError(msg);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveAnalyzedJob = async () => {
    if (!analysisPreview) return;
    setSavingAnalysis(true);
    setError(null);
    setAnalyzeError(null);
    setMessage(null);
    try {
      const res = await api.saveAnalyzedJob(analysisPreview.analysisId);
      setSavedJobs((prev) => [res.job, ...prev.filter((j) => j.jobId !== res.job.jobId)]);
      setAnalysisPreview(null);
      setApplicationUrl('');
      setMessage(
        res.alreadySaved
          ? `${res.job.jobAnalysis?.companyName ?? 'Job'} is already in your saved jobs.`
          : `Saved ${res.job.jobAnalysis?.companyName ?? 'job'} to Saved Jobs.`,
      );
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Unable to save analyzed job.';
      setAnalyzeError(msg);
      setError(msg);
    } finally {
      setSavingAnalysis(false);
    }
  };

  const handleSavedJobStatusChange = async (jobId: string, status: SavedJobStatus) => {
    setBusyJobId(jobId);
    setError(null);
    setMessage(null);
    try {
      const res = await api.updateSavedJob(jobId, { status });
      setSavedJobs((prev) => prev.map((j) => (j.jobId === res.job.jobId ? res.job : j)));
      setMessage(`Updated job status to ${formatSavedJobStatusLabel(res.job.status)}.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update saved job.');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleDeleteSavedJob = async (jobId: string) => {
    setBusyJobId(jobId);
    setError(null);
    setMessage(null);
    try {
      await api.deleteSavedJob(jobId);
      setSavedJobs((prev) => prev.filter((j) => j.jobId !== jobId));
      setMessage('Removed saved job.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to delete saved job.');
    } finally {
      setBusyJobId(null);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-10 sm:px-6">
      <header className="flex flex-col gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
            Dashboard &amp; Job Tracker
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">Saved Jobs</h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Analyze job postings with AI + web search, save promising roles for later, and apply in
            Chrome using the ApplyMate extension.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {lastSyncedAt && (
            <span className="text-xs text-slate-400">
              Updated {formatRelativeTime(lastSyncedAt)}
            </span>
          )}
          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void fetchJobs(true)}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {message && (
        <div
          role="status"
          className="mt-5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
        >
          {message}
        </div>
      )}

      <section
        aria-label="Job metrics"
        className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
      >
        <MetricCard label="Total" value={counts.total} />
        <MetricCard label="Saved" value={counts.saved} accent="indigo" />
        <MetricCard label="Applied" value={counts.applied} accent="teal" />
        <MetricCard label="Interviewing" value={counts.interviewing} accent="emerald" />
        <MetricCard label="Closed" value={counts.closed} />
      </section>

      <section
        aria-labelledby="analyze-job-heading"
        className="mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-6"
      >
        <h2 id="analyze-job-heading" className="text-base font-medium text-white">
          Analyze a Job URL
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Paste a public <span className="font-mono">https://</span> job URL to get a brief 6-point
          AI &amp; web review before saving it to your list.
        </p>

        <form onSubmit={handleAnalyzeJob} className="mt-4 grid gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-9">
            <label htmlFor="task-url" className="block text-xs font-medium text-slate-300">
              Job URL (HTTPS)
            </label>
            <input
              id="task-url"
              type="url"
              required
              value={applicationUrl}
              onChange={(e) => setApplicationUrl(e.target.value)}
              placeholder="https://careers.example.com/jobs/123"
              className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/30"
            />
          </div>

          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={analyzing}
              className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-50"
            >
              {analyzing ? 'Analyzing…' : 'Analyze job'}
            </button>
          </div>
        </form>

        {analyzeError && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            <strong className="font-medium">Analysis error:</strong> {analyzeError}
          </div>
        )}

        {analysisPreview && (
          <div className="mt-5">
            <JobAnalysisCard
              analysis={analysisPreview.analysis}
              heading="AI Job Analysis Preview"
              footer={
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAnalysisPreview(null)}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
                  >
                    Dismiss
                  </button>
                  <button
                    type="button"
                    disabled={savingAnalysis}
                    onClick={() => void handleSaveAnalyzedJob()}
                    className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {savingAnalysis ? 'Saving…' : 'Save to Jobs'}
                  </button>
                </div>
              }
            />
          </div>
        )}
      </section>

      <SavedJobsSection
        jobs={savedJobs}
        loading={loading}
        onStatusChange={handleSavedJobStatusChange}
        onDelete={handleDeleteSavedJob}
        busyJobId={busyJobId}
      />

      <div className="mt-8">
        <TelegramLinkCard
          {...(initialTelegramStatus ? { initialStatus: initialTelegramStatus } : {})}
          skipInitialFetch={skipInitialFetch}
        />
      </div>
    </main>
  );
}

function MetricCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: 'indigo' | 'sky' | 'emerald' | 'teal';
}) {
  const valueClass =
    accent === 'indigo'
      ? 'text-indigo-300'
      : accent === 'sky'
        ? 'text-sky-300'
        : accent === 'emerald'
          ? 'text-emerald-300'
          : accent === 'teal'
            ? 'text-teal-300'
            : 'text-white';

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3.5">
      <p className="text-xs text-slate-400">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${valueClass}`}>{value}</p>
    </div>
  );
}
