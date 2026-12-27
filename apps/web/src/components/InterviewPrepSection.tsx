import { useEffect, useState } from 'react';
import type { SavedJobSummary } from '@applymate/shared-types';
import { ApiClientError, api } from '../lib/api';
import { AccordionChevron } from './AccordionChevron';

export interface InterviewPrepSectionProps {
  job: SavedJobSummary;
  onJobUpdated: (job: SavedJobSummary) => void;
}

export function InterviewPrepSection({ job, onJobUpdated }: InterviewPrepSectionProps) {
  const [companyName, setCompanyName] = useState(job.jobAnalysis?.companyName ?? '');
  const [roleTitle, setRoleTitle] = useState(job.jobAnalysis?.roleTitle ?? '');
  const [expanded, setExpanded] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [updatingItemId, setUpdatingItemId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    setCompanyName(job.jobAnalysis?.companyName ?? '');
    setRoleTitle(job.jobAnalysis?.roleTitle ?? '');
  }, [job.jobId, job.jobAnalysis?.companyName, job.jobAnalysis?.roleTitle]);

  const isInterviewing = job.status === 'INTERVIEWING';
  const prep = job.interviewPrep;

  if (!isInterviewing && !prep) {
    return (
      <section className="mt-6 rounded-xl border border-dashed border-slate-800 bg-slate-900/20 px-6 py-4 text-xs text-slate-400">
        Set this job&apos;s status to <strong className="text-slate-200">Interviewing</strong> to
        unlock the <strong className="text-emerald-300">AI Interview Brief &amp; Prep Pack</strong>.
      </section>
    );
  }

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    setStatusMessage(null);
    try {
      const payload: { companyName?: string; roleTitle?: string; jobDescription?: string } = {};
      if (!job.jobAnalysis) {
        if (companyName.trim()) payload.companyName = companyName.trim();
        if (roleTitle.trim()) payload.roleTitle = roleTitle.trim();
      }
      if (job.jobDescription?.trim()) {
        payload.jobDescription = job.jobDescription.trim();
      }
      const res = await api.generateInterviewPrep(job.jobId, payload);
      onJobUpdated(res.job);
      setExpanded(true);
      setStatusMessage(prep ? 'Interview Prep Pack regenerated.' : 'Interview Prep Pack ready.');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to generate interview prep now.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleChecklist = async (id: string, completed: boolean) => {
    setUpdatingItemId(id);
    setError(null);
    try {
      const res = await api.updateInterviewChecklist(job.jobId, [{ id, completed }]);
      onJobUpdated(res.job);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to save checklist progress.');
    } finally {
      setUpdatingItemId(null);
    }
  };

  const completedCount = prep ? prep.checklist.filter((item) => item.completed).length : 0;
  const totalCount = prep ? prep.checklist.length : 0;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <section
      aria-labelledby="interview-prep-heading"
      className="mt-6 rounded-xl border border-emerald-500/25 bg-slate-900/60 p-6"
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
                Interview Prep
              </p>
              <span className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                Zero profile values sent to AI
              </span>
              {prep && (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  {completedCount}/{totalCount} completed
                </span>
              )}
            </div>
            <h2
              id="interview-prep-heading"
              className="mt-1 text-lg font-semibold text-white group-hover:text-emerald-200"
            >
              Interview Brief &amp; Prep Pack
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Web-grounded rounds, technical revision topics, reported questions, talking points,
              and an interactive study checklist saved to this job.
            </p>
          </div>
          <AccordionChevron expanded={expanded} />
        </button>

        {isInterviewing && (
          <button
            type="button"
            disabled={generating}
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(true);
              void handleGenerate();
            }}
            className="shrink-0 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {generating ? 'Generating…' : prep ? 'Regenerate Prep Pack' : 'Generate Interview Prep'}
          </button>
        )}
      </div>

      {expanded && isInterviewing && !job.jobAnalysis && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="prep-company" className="block text-[11px] font-medium text-slate-300">
              Company name
            </label>
            <input
              id="prep-company"
              type="text"
              maxLength={160}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Acme Cloud"
              className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="prep-role" className="block text-[11px] font-medium text-slate-300">
              Role title
            </label>
            <input
              id="prep-role"
              type="text"
              maxLength={200}
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              placeholder="e.g. Backend Engineer"
              className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
            />
          </div>
        </div>
      )}

      {expanded && error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {expanded && statusMessage && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200"
        >
          {statusMessage}
        </div>
      )}

      {expanded && prep && (
        <div className="mt-6 space-y-5">
          {!prep.companySourcesFound && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              No company-specific interview reports were found online for{' '}
              <strong>{prep.companyName}</strong>. Rounds and questions below reflect typical
              expectations for a <strong>{prep.roleTitle}</strong> role.
            </div>
          )}

          {/* Prep Checklist */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Prep Checklist
              </h3>
              <span className="text-[11px] font-medium text-emerald-300">
                {completedCount} / {totalCount} completed ({progressPct}%)
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <ul className="mt-3 space-y-2">
              {prep.checklist.map((item) => (
                <li key={item.id}>
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-200">
                    <input
                      type="checkbox"
                      checked={item.completed}
                      disabled={updatingItemId === item.id}
                      onChange={(e) => void handleToggleChecklist(item.id, e.target.checked)}
                      className="mt-0.5 accent-emerald-500"
                    />
                    <span className={item.completed ? 'text-slate-500 line-through' : ''}>
                      {item.label}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <PrepListCard title="Likely Interview Rounds" items={prep.likelyRounds} />
            <PrepListCard title="Technical Topics to Revise" items={prep.technicalTopics} />
            <PrepListCard title="Common Interview Questions" items={prep.commonQuestions} />
            <PrepListCard title="Why This Company?" items={prep.whyThisCompany} />
          </div>

          <PrepListCard
            title="Smart Questions to Ask the Interviewer"
            items={prep.questionsToAsk}
          />

          {prep.sources.length > 0 && (
            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Interview Sources
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {prep.sources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-[11px] text-slate-200 transition hover:border-emerald-400 hover:text-emerald-300"
                  >
                    <span className="max-w-[260px] truncate">{src.title}</span>
                    <span className="text-slate-500">↗</span>
                  </a>
                ))}
              </div>
            </div>
          )}

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-[11px] text-slate-500">
            <span>
              Generated via <strong className="text-slate-300">{prep.provider}</strong> (
              <span className="font-mono">{prep.model}</span>) ·{' '}
              {new Date(prep.generatedAt).toLocaleString()}
            </span>
            <span>{prep.groundedWithSearch ? 'Web-grounded' : 'Role-based (no web hits)'}</span>
          </footer>
        </div>
      )}
    </section>
  );
}

function PrepListCard({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">{title}</h3>
      <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-300">
        {items.map((item, idx) => (
          <li key={`${idx}-${item.slice(0, 16)}`}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
