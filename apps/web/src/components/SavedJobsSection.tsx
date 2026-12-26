import { useMemo, useState } from 'react';
import {
  SAVED_JOB_STATUSES,
  type SavedJobStatus,
  type SavedJobSummary,
} from '@applymate/shared-types';
import { Link } from '../lib/router';
import { formatRelativeTime, formatUrlDisplay } from '../lib/task-utils';

export function formatSavedJobStatusLabel(status: SavedJobStatus): string {
  switch (status) {
    case 'SAVED':
      return 'Saved';
    case 'APPLIED':
      return 'Applied';
    case 'INTERVIEWING':
      return 'Interviewing';
    case 'REJECTED':
      return 'Rejected';
    case 'SKIPPED':
      return 'Skipped';
    case 'ARCHIVED':
      return 'Archived';
  }
}

export function getSavedJobBadgeClass(status: SavedJobStatus): string {
  switch (status) {
    case 'SAVED':
      return 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200';
    case 'APPLIED':
      return 'border-teal-500/40 bg-teal-500/15 text-teal-200';
    case 'INTERVIEWING':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200';
    case 'REJECTED':
      return 'border-rose-500/40 bg-rose-500/15 text-rose-200';
    case 'SKIPPED':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-200';
    case 'ARCHIVED':
      return 'border-slate-700 bg-slate-800/80 text-slate-300';
  }
}

export interface SavedJobsSectionProps {
  jobs: SavedJobSummary[];
  loading: boolean;
  onStatusChange: (jobId: string, status: SavedJobStatus) => Promise<void>;
  onDelete: (jobId: string) => Promise<void>;
  busyJobId: string | null;
}

export function SavedJobsSection({
  jobs,
  loading,
  onStatusChange,
  onDelete,
  busyJobId,
}: SavedJobsSectionProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | SavedJobStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const counts = useMemo(() => {
    const map: Record<SavedJobStatus, number> = {
      SAVED: 0,
      APPLIED: 0,
      INTERVIEWING: 0,
      REJECTED: 0,
      SKIPPED: 0,
      ARCHIVED: 0,
    };
    for (const job of jobs) {
      map[job.status] += 1;
    }
    return map;
  }, [jobs]);

  const filtered = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (statusFilter !== 'ALL' && job.status !== statusFilter) {
        return false;
      }
      if (!needle) return true;
      return (
        job.applicationUrl.toLowerCase().includes(needle) ||
        job.status.toLowerCase().includes(needle) ||
        (job.notes?.toLowerCase().includes(needle) ?? false) ||
        (job.jobAnalysis?.companyName.toLowerCase().includes(needle) ?? false) ||
        (job.jobAnalysis?.roleTitle.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [jobs, statusFilter, searchQuery]);

  return (
    <section aria-labelledby="saved-jobs-heading" className="mt-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="saved-jobs-heading" className="text-lg font-semibold text-white">
            Saved Jobs
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Jobs explicitly saved after AI analysis or marked applied via the Chrome extension.
          </p>
        </div>
        <div className="w-full sm:w-64">
          <label htmlFor="saved-jobs-search" className="sr-only">
            Search saved jobs
          </label>
          <input
            id="saved-jobs-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search company, role, URL…"
            className="block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filter jobs">
        <button
          type="button"
          aria-pressed={statusFilter === 'ALL'}
          onClick={() => setStatusFilter('ALL')}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
            statusFilter === 'ALL'
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
              : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:text-white'
          }`}
        >
          All <span className="ml-1 text-slate-400">{jobs.length}</span>
        </button>
        {SAVED_JOB_STATUSES.map((st) => (
          <button
            key={st}
            type="button"
            aria-pressed={statusFilter === st}
            onClick={() => setStatusFilter(st)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
              statusFilter === st
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:text-white'
            }`}
          >
            {formatSavedJobStatusLabel(st)}{' '}
            <span className="ml-1 text-slate-400">{counts[st]}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <p className="mt-5 text-sm text-slate-400">Loading saved jobs…</p>
      ) : filtered.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-800 p-8 text-center">
          <p className="text-sm text-slate-300">
            {jobs.length === 0
              ? 'No saved jobs yet. Analyze a job URL above or in Telegram and click Save to Jobs.'
              : 'No saved jobs match your current filter.'}
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {filtered.map((job) => {
            const isBusy = busyJobId === job.jobId;
            return (
              <li
                key={job.jobId}
                className="rounded-xl border border-slate-800 bg-slate-900/50 p-5"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${getSavedJobBadgeClass(job.status)}`}
                      >
                        {formatSavedJobStatusLabel(job.status)}
                      </span>
                      <span className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] uppercase tracking-wide text-slate-400">
                        {job.source}
                      </span>
                      {job.jobAnalysis && (
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-200">
                          Score {job.jobAnalysis.score}/10
                        </span>
                      )}
                    </div>

                    <p className="text-sm font-medium text-white">
                      {job.jobAnalysis
                        ? `${job.jobAnalysis.companyName} — ${job.jobAnalysis.roleTitle}`
                        : formatUrlDisplay(job.applicationUrl)}
                    </p>

                    <p className="truncate text-xs text-slate-400" title={job.applicationUrl}>
                      {formatUrlDisplay(job.applicationUrl)} · Updated{' '}
                      {formatRelativeTime(job.updatedAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Status for ${job.jobAnalysis?.companyName ?? job.jobId}`}
                      disabled={isBusy}
                      value={job.status}
                      onChange={(e) =>
                        void onStatusChange(job.jobId, e.target.value as SavedJobStatus)
                      }
                      className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-400 focus:outline-none disabled:opacity-50"
                    >
                      {SAVED_JOB_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {formatSavedJobStatusLabel(st)}
                        </option>
                      ))}
                    </select>
                    <Link
                      to={`/jobs/${encodeURIComponent(job.jobId)}`}
                      className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
                    >
                      Details
                    </Link>
                    {job.applicationUrl.startsWith('https://') && (
                      <a
                        href={job.applicationUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20"
                      >
                        Open ↗
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onDelete(job.jobId)}
                      className="rounded-md border border-rose-500/40 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/10 disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
