import { useState } from 'react';
import type { SavedJobSummary } from '@applymate/shared-types';
import { ApiClientError, api } from '../lib/api';
import { AccordionChevron } from './AccordionChevron';

export interface SalaryOfferPrepSectionProps {
  job: SavedJobSummary;
  onJobUpdated: (job: SavedJobSummary) => void;
}

export function SalaryOfferPrepSection({ job, onJobUpdated }: SalaryOfferPrepSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [locationHint, setLocationHint] = useState('');
  const [companyName, setCompanyName] = useState(job.jobAnalysis?.companyName ?? '');
  const [roleTitle, setRoleTitle] = useState(job.jobAnalysis?.roleTitle ?? '');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const isInterviewing = job.status === 'INTERVIEWING';
  const prep = job.salaryPrep;

  if (!isInterviewing && !prep) {
    return null;
  }

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    setStatusMessage(null);
    try {
      const payload: { companyName?: string; roleTitle?: string; locationHint?: string } = {};
      if (!job.jobAnalysis) {
        if (companyName.trim()) payload.companyName = companyName.trim();
        if (roleTitle.trim()) payload.roleTitle = roleTitle.trim();
      }
      if (locationHint.trim()) payload.locationHint = locationHint.trim();

      const res = await api.generateSalaryPrep(job.jobId, payload);
      onJobUpdated(res.job);
      setExpanded(true);
      setStatusMessage(prep ? 'Salary & Offer Prep regenerated.' : 'Salary & Offer Prep ready.');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to generate salary prep right now.',
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <section
      aria-labelledby="salary-prep-heading"
      className="mt-6 rounded-xl border border-amber-500/25 bg-slate-900/60 p-6"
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
              <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-400">
                Compensation &amp; Offer
              </p>
              <span className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                Zero personal salary data sent
              </span>
              {prep && (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                  Saved
                </span>
              )}
            </div>
            <h2
              id="salary-prep-heading"
              className="mt-1 text-lg font-semibold text-white group-hover:text-amber-200"
            >
              Salary &amp; Offer Prep Card
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Public compensation ranges from Levels.fyi, AmbitionBox, and Glassdoor plus concise
              negotiation talking points. Your saved salary fields are never sent to AI.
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
            className="shrink-0 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
          >
            {generating ? 'Researching…' : prep ? 'Regenerate Salary Prep' : 'Research Salary'}
          </button>
        )}
      </div>

      {expanded && isInterviewing && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {!job.jobAnalysis && (
            <>
              <div>
                <label
                  htmlFor="salary-company"
                  className="block text-[11px] font-medium text-slate-300"
                >
                  Company name
                </label>
                <input
                  id="salary-company"
                  type="text"
                  maxLength={160}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Acme Cloud"
                  className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="salary-role"
                  className="block text-[11px] font-medium text-slate-300"
                >
                  Role title
                </label>
                <input
                  id="salary-role"
                  type="text"
                  maxLength={200}
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder="e.g. Backend Engineer"
                  className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </>
          )}
          <div>
            <label
              htmlFor="salary-location"
              className="block text-[11px] font-medium text-slate-300"
            >
              Location hint (optional)
            </label>
            <input
              id="salary-location"
              type="text"
              maxLength={120}
              value={locationHint}
              onChange={(e) => setLocationHint(e.target.value)}
              placeholder="e.g. Bengaluru, India"
              className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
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
        <div className="mt-6 space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              Public Compensation Estimate
              {prep.locationHint ? ` · ${prep.locationHint}` : ''}
            </p>
            <p className="mt-1.5 text-sm font-medium text-white">{prep.compensationRange}</p>
          </div>

          {!prep.companySourcesFound && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              No company-specific salary reports were found online for{' '}
              <strong>{prep.companyName}</strong>. Treat figures as rough market context only.
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Compensation Breakdown
              </h3>
              <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-300">
                {prep.breakdownNotes.map((item, idx) => (
                  <li key={`${idx}-${item.slice(0, 16)}`}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Negotiation Talking Points
              </h3>
              <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-300">
                {prep.negotiationPoints.map((item, idx) => (
                  <li key={`${idx}-${item.slice(0, 16)}`}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/50 px-4 py-2.5 text-[11px] leading-relaxed text-slate-400">
            <strong className="text-slate-300">Disclaimer:</strong> {prep.disclaimer}
          </div>

          {prep.sources.length > 0 && (
            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Compensation Sources
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {prep.sources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-[11px] text-slate-200 transition hover:border-amber-400 hover:text-amber-300"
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
            <span>{prep.groundedWithSearch ? 'Web-grounded' : 'Limited public data'}</span>
          </footer>
        </div>
      )}
    </section>
  );
}
