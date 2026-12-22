import { useCallback, useEffect, useState } from 'react';
import type { AuditEventRecord, TaskReviewResponse } from '@applymate/shared-types';
import { ApiClientError, api } from '../lib/api';

export interface ReviewPageProps {
  taskId: string;
}

export function ReviewPage({ taskId }: ReviewPageProps) {
  const [review, setReview] = useState<TaskReviewResponse | null>(null);
  const [audit, setAudit] = useState<AuditEventRecord[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rev, aud] = await Promise.all([
        api.getTaskReview(taskId),
        api.listTaskAuditEvents(taskId),
      ]);
      setReview(rev);
      setAudit(aud.events);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load task review.');
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleApprove = async () => {
    if (!review || !confirmed) return;
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await api.approveTaskSubmission(review.taskId, review.reviewVersion);
      setReview(updated);
      const aud = await api.listTaskAuditEvents(review.taskId);
      setAudit(aud.events);
      setMessage('Explicit approval recorded for this task version.');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setConfirmed(false);
        setError(`${err.message} Refreshing latest review state.`);
        await load();
      } else {
        setError(err instanceof ApiClientError ? err.message : 'Unable to approve submission.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <p className="text-sm text-slate-400">Loading task review…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pb-20 pt-10 sm:px-6">
      <header className="border-b border-slate-800 pb-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
          Phase 7 Review &amp; Approval
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">Task Review</h1>
        {review && (
          <p className="mt-1.5 text-sm text-slate-400">
            Task <span className="font-mono text-slate-200">{review.taskId}</span> · Version{' '}
            {review.reviewVersion} · Status{' '}
            <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-100">
              {review.status}
            </span>
          </p>
        )}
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

      {review && (
        <>
          <section className="mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-base font-medium text-white">Field summary</h2>
            <p className="mt-1 text-xs text-slate-400">
              Metadata only — raw sensitive values are excluded from checkpoints and audit records.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="py-2 pr-4">Field ID</th>
                    <th className="py-2 pr-4">Mapped Key</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {review.fields.map((field) => (
                    <tr key={field.fieldId}>
                      <td className="py-2.5 pr-4 font-mono text-xs text-slate-200">
                        {field.fieldId}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-slate-300">
                        {field.profileKey ?? '—'}
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-200">{field.status}</td>
                      <td className="py-2.5 text-xs text-amber-300">
                        {field.requiresReview ? (field.reason ?? 'Needs review') : 'OK'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-base font-medium text-white">Explicit Final Approval</h2>
            <p className="mt-1 text-xs text-slate-400">
              Approval status: <strong className="text-slate-200">{review.approval.status}</strong>{' '}
              · Submission status:{' '}
              <strong className="text-slate-200">{review.submission.status}</strong>
            </p>

            {review.status === 'READY_FOR_REVIEW' &&
              review.approval.status !== 'APPROVED' &&
              review.submission.status === 'NOT_STARTED' && (
                <div className="mt-4 space-y-4">
                  <label className="flex items-start gap-2.5 text-sm text-slate-200">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                      className="mt-1"
                    />
                    <span>
                      I have reviewed this task (version {review.reviewVersion}) and explicitly
                      approve submitting it once.
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={!confirmed || submitting}
                    onClick={() => void handleApprove()}
                    className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {submitting ? 'Recording approval…' : 'Approve final submission'}
                  </button>
                </div>
              )}

            {review.submission.status === 'UNKNOWN' && (
              <p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
                Submission outcome is <strong>UNKNOWN</strong>. Do not blindly retry — inspect the
                target website first.
              </p>
            )}
          </section>

          <section className="mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-base font-medium text-white">Audit Timeline</h2>
            {audit.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">No audit events recorded yet.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs text-slate-300">
                {audit.map((ev) => (
                  <li
                    key={ev.id}
                    className="rounded-lg border border-slate-800 bg-slate-950/60 p-3"
                  >
                    <span className="font-mono text-emerald-300">{ev.eventType}</span> ·{' '}
                    <span>{ev.actor}</span> ·{' '}
                    <span className="text-slate-400">{ev.occurredAt}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
