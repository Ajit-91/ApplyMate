import { useCallback, useEffect, useState } from 'react';
import {
  SAVED_JOB_STATUSES,
  type SavedJobStatus,
  type SavedJobSummary,
} from '@applymate/shared-types';
import { OutreachSection } from '@applymate/ui';
import { InterviewPrepSection } from '../components/InterviewPrepSection';
import { JobAnalysisCard } from '../components/JobAnalysisCard';
import { SalaryOfferPrepSection } from '../components/SalaryOfferPrepSection';
import { StarGapPrepSection } from '../components/StarGapPrepSection';
import { formatSavedJobStatusLabel, getSavedJobBadgeClass } from '../components/SavedJobsSection';
import { ApiClientError, api } from '../lib/api';
import { Link, useRouter } from '../lib/router';

export interface SavedJobDetailPageProps {
  jobId: string;
}

export function SavedJobDetailPage({ jobId }: SavedJobDetailPageProps) {
  const { navigate } = useRouter();
  const [job, setJob] = useState<SavedJobSummary | null>(null);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadJob = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getSavedJob(jobId);
      setJob(res.job);
      setNotes(res.job.notes ?? '');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load saved job details.');
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    void loadJob();
  }, [loadJob]);

  const handleStatusChange = async (status: SavedJobStatus) => {
    if (!job) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.updateSavedJob(job.jobId, { status });
      setJob(res.job);
      setMessage(`Status updated to ${formatSavedJobStatusLabel(res.job.status)}.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update status.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!job) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.updateSavedJob(job.jobId, { notes: notes.trim() || null });
      setJob(res.job);
      setNotes(res.job.notes ?? '');
      setMessage('Notes saved.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to save notes.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!job) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteSavedJob(job.jobId);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to delete saved job.');
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <p className="text-sm text-slate-400">Loading saved job…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pb-20 pt-10 sm:px-6">
      <div className="mb-4">
        <Link
          to="/dashboard"
          className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
        >
          ← Back to dashboard
        </Link>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {message && (
        <div
          role="status"
          className="mb-5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
        >
          {message}
        </div>
      )}

      {job && (
        <>
          <header className="flex flex-col gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${getSavedJobBadgeClass(job.status)}`}
                >
                  {formatSavedJobStatusLabel(job.status)}
                </span>
                <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] uppercase tracking-wide text-slate-300">
                  Saved via {job.source}
                </span>
              </div>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white">
                {job.jobAnalysis
                  ? `${job.jobAnalysis.companyName} — ${job.jobAnalysis.roleTitle}`
                  : 'Saved Job'}
              </h1>
              <p className="mt-1 break-all text-sm text-slate-300">{job.applicationUrl}</p>
              <p className="mt-1 text-xs text-slate-500">
                Saved {new Date(job.createdAt).toLocaleString()}
                {job.appliedAt ? ` · Applied ${new Date(job.appliedAt).toLocaleString()}` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Job status"
                disabled={saving || deleting}
                value={job.status}
                onChange={(e) => void handleStatusChange(e.target.value as SavedJobStatus)}
                className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-400 focus:outline-none disabled:opacity-50"
              >
                {SAVED_JOB_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {formatSavedJobStatusLabel(st)}
                  </option>
                ))}
              </select>
              {job.applicationUrl.startsWith('https://') && (
                <a
                  href={job.applicationUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="rounded-md bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
                >
                  Open job URL ↗
                </a>
              )}
              <button
                type="button"
                disabled={deleting || saving}
                onClick={() => void handleDelete()}
                className="rounded-md border border-rose-500/40 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/10 disabled:opacity-50"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </header>

          {job.jobAnalysis ? (
            <div className="mt-6">
              <JobAnalysisCard analysis={job.jobAnalysis} heading="Saved AI Job Analysis" />
            </div>
          ) : (
            <section className="mt-6 rounded-xl border border-dashed border-slate-800 p-6 text-sm text-slate-400">
              No AI analysis attached to this job (saved directly from the extension).
            </section>
          )}

          <InterviewPrepSection job={job} onJobUpdated={setJob} />

          <StarGapPrepSection job={job} onJobUpdated={setJob} />

          <SalaryOfferPrepSection job={job} onJobUpdated={setJob} />

          <OutreachSection
            job={job}
            api={api}
            onJobUpdated={setJob}
            onOpenFieldRegistry={() => navigate('/profile')}
          />

          <section className="mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <label htmlFor="saved-job-notes" className="block text-sm font-medium text-white">
              Notes &amp; Interview Prep
            </label>
            <textarea
              id="saved-job-notes"
              rows={4}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add recruiter contact, referral notes, key talking points…"
              className="mt-2 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/30"
            />
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveNotes()}
                className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save notes'}
              </button>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
