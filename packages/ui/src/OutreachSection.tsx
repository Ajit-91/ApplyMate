import { useEffect, useState } from 'react';
import type {
  FieldRegistryResponse,
  OutreachTarget,
  SavedJobSummary,
} from '@applymate/shared-types';
import { AccordionChevron } from './AccordionChevron.js';

export interface OutreachApiAdapter {
  getFieldRegistry(): Promise<FieldRegistryResponse>;
  updateSavedJob(
    jobId: string,
    input: { jobDescription?: string | null },
  ): Promise<{ job: SavedJobSummary }>;
  generateOutreach(
    jobId: string,
    input: { target: OutreachTarget; jobDescription?: string },
  ): Promise<{ job: SavedJobSummary }>;
}

export interface OutreachSectionProps {
  job: SavedJobSummary;
  api: OutreachApiAdapter;
  onJobUpdated: (job: SavedJobSummary) => void;
  onOpenFieldRegistry?: () => void;
  defaultExpanded?: boolean;
  compact?: boolean;
}

type CopyKey = 'note' | 'dm' | 'subject' | 'body' | 'email';

function toErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message.trim().length > 0 ? err.message : fallback;
}

export function OutreachSection({
  job,
  api,
  onJobUpdated,
  onOpenFieldRegistry,
  defaultExpanded = false,
  compact = false,
}: OutreachSectionProps) {
  const [jobDescription, setJobDescription] = useState(job.jobDescription ?? '');
  const [enabledKeys, setEnabledKeys] = useState<string[] | null>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [busyTarget, setBusyTarget] = useState<OutreachTarget | null>(null);
  const [savingJd, setSavingJd] = useState(false);
  const [copiedKey, setCopiedKey] = useState<CopyKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    setJobDescription(job.jobDescription ?? '');
  }, [job.jobId, job.jobDescription]);

  useEffect(() => {
    let cancelled = false;
    api
      .getFieldRegistry()
      .then((res) => {
        if (cancelled) return;
        const allowed = res.fields
          .filter((field) => field.aiPolicy.canUseForAnswerGeneration)
          .map((field) => field.key);
        setEnabledKeys(allowed);
      })
      .catch(() => {
        if (!cancelled) {
          setEnabledKeys(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const handleSaveJd = async () => {
    setSavingJd(true);
    setError(null);
    setStatusMessage(null);
    try {
      const trimmed = jobDescription.trim();
      const res = await api.updateSavedJob(job.jobId, {
        jobDescription: trimmed.length > 0 ? trimmed : null,
      });
      onJobUpdated(res.job);
      setStatusMessage('Job description saved.');
    } catch (err) {
      setError(toErrorMessage(err, 'Unable to save job description.'));
    } finally {
      setSavingJd(false);
    }
  };

  const handleGenerate = async (target: OutreachTarget) => {
    setBusyTarget(target);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await api.generateOutreach(job.jobId, {
        target,
        jobDescription: jobDescription.trim(),
      });
      onJobUpdated(res.job);
      setExpanded(true);
      setStatusMessage(
        target === 'all'
          ? 'Recruiter outreach generated.'
          : `${target === 'linkedinConnectionNote' ? 'Connection note' : target === 'linkedinDm' ? 'LinkedIn DM' : 'Recruiter email'} regenerated.`,
      );
    } catch (err) {
      setError(toErrorMessage(err, 'Unable to generate outreach messages right now.'));
    } finally {
      setBusyTarget(null);
    }
  };

  const handleCopy = async (key: CopyKey, text: string) => {
    setError(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      setError('Clipboard copy failed. Please select and copy the text manually.');
    }
  };

  const outreach = job.outreach;
  const hasOutreach = Boolean(
    outreach &&
    (outreach.linkedinConnectionNote ||
      outreach.linkedinDm ||
      outreach.emailSubject ||
      outreach.emailBody),
  );
  const noteLength = outreach?.linkedinConnectionNote.length ?? 0;

  return (
    <section
      aria-labelledby="outreach-heading"
      className={
        compact
          ? 'rounded-xl border border-slate-800 bg-slate-900/50 p-3.5'
          : 'mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-6'
      }
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="group flex min-w-0 flex-1 items-center justify-between gap-3 text-left focus:outline-none"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-400">
                AI Recruiter Outreach
              </p>
              {hasOutreach && (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  3 messages saved
                </span>
              )}
            </div>
            <h2
              id="outreach-heading"
              className={
                compact
                  ? 'mt-1 text-sm font-semibold text-white group-hover:text-emerald-200'
                  : 'mt-1 text-lg font-semibold text-white group-hover:text-emerald-200'
              }
            >
              LinkedIn &amp; Email Outreach Messages
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Tailored using this job&apos;s AI company analysis (especially goals), the job
              description below, and only profile fields opted in for{' '}
              <strong className="text-slate-200">Value generation</strong>.
            </p>
          </div>
          <AccordionChevron expanded={expanded} />
        </button>
        <button
          type="button"
          disabled={busyTarget !== null || savingJd}
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(true);
            void handleGenerate('all');
          }}
          className="shrink-0 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          {busyTarget === 'all'
            ? 'Generating…'
            : hasOutreach
              ? 'Regenerate all'
              : 'Generate Outreach'}
        </button>
      </div>

      {expanded && (
        <>
          {enabledKeys !== null && enabledKeys.length === 0 && (
            <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              No profile fields currently have <strong>Value generation = Yes</strong>. AI will
              draft a general template without your personal details.
              {onOpenFieldRegistry ? (
                <>
                  {' '}
                  <button
                    type="button"
                    onClick={onOpenFieldRegistry}
                    className="font-semibold underline hover:text-amber-100"
                  >
                    Enable fields in Field Registry
                  </button>
                </>
              ) : (
                ' Enable fields in Profile → Field Registry in the web app.'
              )}
            </div>
          )}

          {enabledKeys !== null && enabledKeys.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
              <span>Profile fields allowed for generation:</span>
              {enabledKeys.map((key) => (
                <span
                  key={key}
                  className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-emerald-300"
                >
                  {key}
                </span>
              ))}
              {onOpenFieldRegistry && (
                <button
                  type="button"
                  onClick={onOpenFieldRegistry}
                  className="ml-1 text-emerald-400 hover:underline"
                >
                  Edit
                </button>
              )}
            </div>
          )}

          <div className="mt-5">
            <div className="flex items-center justify-between">
              <label htmlFor="outreach-jd" className="text-xs font-medium text-slate-200">
                Job Description (optional, editable)
              </label>
              <span className="text-[11px] text-slate-500">{jobDescription.length} / 4000</span>
            </div>
            <textarea
              id="outreach-jd"
              rows={compact ? 3 : 4}
              maxLength={4000}
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste the job description here (auto-filled when available from analysis)…"
              className="mt-1.5 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/30"
            />
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                disabled={savingJd || busyTarget !== null}
                onClick={() => void handleSaveJd()}
                className="rounded-md border border-slate-700 px-3 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
              >
                {savingJd ? 'Saving…' : 'Save JD'}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200"
            >
              {statusMessage}
            </div>
          )}

          {hasOutreach && outreach && (
            <div className="mt-5 space-y-3">
              {/* 1. LinkedIn Connection Note */}
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                      LinkedIn Connection Note
                    </h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        noteLength <= 300
                          ? 'bg-slate-800 text-slate-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {noteLength} / 300 chars
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!outreach.linkedinConnectionNote}
                      onClick={() => void handleCopy('note', outreach.linkedinConnectionNote)}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-400 hover:text-emerald-300 disabled:opacity-40"
                    >
                      {copiedKey === 'note' ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      disabled={busyTarget !== null}
                      onClick={() => void handleGenerate('linkedinConnectionNote')}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-40"
                    >
                      {busyTarget === 'linkedinConnectionNote' ? 'Regenerating…' : 'Regenerate'}
                    </button>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-100 sm:text-sm">
                  {outreach.linkedinConnectionNote || 'Not generated yet.'}
                </p>
              </div>

              {/* 2. LinkedIn DM */}
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                    LinkedIn Message (DM)
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!outreach.linkedinDm}
                      onClick={() => void handleCopy('dm', outreach.linkedinDm)}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-400 hover:text-emerald-300 disabled:opacity-40"
                    >
                      {copiedKey === 'dm' ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      disabled={busyTarget !== null}
                      onClick={() => void handleGenerate('linkedinDm')}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-40"
                    >
                      {busyTarget === 'linkedinDm' ? 'Regenerating…' : 'Regenerate'}
                    </button>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-100 sm:text-sm">
                  {outreach.linkedinDm || 'Not generated yet.'}
                </p>
              </div>

              {/* 3. Recruiter Email */}
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                    Recruiter Email
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!outreach.emailSubject}
                      onClick={() => void handleCopy('subject', outreach.emailSubject)}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-400 hover:text-emerald-300 disabled:opacity-40"
                    >
                      {copiedKey === 'subject' ? 'Copied' : 'Copy subject'}
                    </button>
                    <button
                      type="button"
                      disabled={!outreach.emailBody}
                      onClick={() => void handleCopy('body', outreach.emailBody)}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-400 hover:text-emerald-300 disabled:opacity-40"
                    >
                      {copiedKey === 'body' ? 'Copied' : 'Copy body'}
                    </button>
                    <button
                      type="button"
                      disabled={!outreach.emailSubject && !outreach.emailBody}
                      onClick={() =>
                        void handleCopy(
                          'email',
                          `Subject: ${outreach.emailSubject}\n\n${outreach.emailBody}`,
                        )
                      }
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-400 hover:text-emerald-300 disabled:opacity-40"
                    >
                      {copiedKey === 'email' ? 'Copied' : 'Copy email'}
                    </button>
                    <button
                      type="button"
                      disabled={busyTarget !== null}
                      onClick={() => void handleGenerate('email')}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-40"
                    >
                      {busyTarget === 'email' ? 'Regenerating…' : 'Regenerate'}
                    </button>
                  </div>
                </div>
                <div className="mt-2 rounded-md border border-slate-800/80 bg-slate-900/60 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-400">Subject: </span>
                  <span className="text-slate-100">
                    {outreach.emailSubject || 'Not generated yet.'}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-100 sm:text-sm">
                  {outreach.emailBody || 'Not generated yet.'}
                </p>
              </div>

              <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-[11px] text-slate-500">
                <span>
                  Generated via <strong className="text-slate-300">{outreach.provider}</strong> (
                  <span className="font-mono">{outreach.model}</span>) ·{' '}
                  {new Date(outreach.generatedAt).toLocaleString()}
                </span>
                <span>
                  Fields used:{' '}
                  {outreach.usedProfileKeys.length > 0
                    ? outreach.usedProfileKeys.join(', ')
                    : 'none (template only)'}
                </span>
              </footer>
            </div>
          )}
        </>
      )}
    </section>
  );
}
