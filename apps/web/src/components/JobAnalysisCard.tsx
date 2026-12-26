import type { ReactNode } from 'react';
import type { JobAnalysis } from '@applymate/shared-types';

export interface JobAnalysisCardProps {
  analysis: JobAnalysis;
  heading?: string;
  footer?: ReactNode;
}

function getScoreBadgeClass(score: number): string {
  if (score >= 7.5) {
    return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200';
  }
  if (score >= 5) {
    return 'border-amber-500/40 bg-amber-500/15 text-amber-200';
  }
  return 'border-rose-500/40 bg-rose-500/15 text-rose-200';
}

export function JobAnalysisCard({
  analysis,
  heading = 'AI Job Analysis',
  footer,
}: JobAnalysisCardProps) {
  const sections: ReadonlyArray<{ title: string; body: string }> = [
    { title: '1. Company Size', body: analysis.companySize },
    { title: '2. Funding & Future Outlook', body: analysis.fundingAndOutlook },
    { title: '3. Reviews & Ratings', body: analysis.reviewsAndRatings },
    { title: '4. Online Presence & Trust', body: analysis.onlinePresenceAndTrust },
    { title: '5. About, Goals & Culture', body: analysis.companyOverviewAndGoals },
    { title: '6. AI Recommendation', body: analysis.recommendation },
  ];

  return (
    <section className="rounded-xl border border-emerald-500/25 bg-slate-900/70 p-5 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-400">
            {heading}
          </p>
          <h3 className="mt-1 text-lg font-semibold text-white">{analysis.companyName}</h3>
          <p className="text-sm text-slate-300">{analysis.roleTitle}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold tabular-nums ${getScoreBadgeClass(analysis.score)}`}
          >
            {analysis.score}/10
          </span>
          <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300">
            {analysis.groundedWithSearch
              ? `${analysis.sources.length} web source${analysis.sources.length === 1 ? '' : 's'}`
              : 'Limited web data'}
          </span>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {sections.map((section) => (
          <div
            key={section.title}
            className="rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-3"
          >
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              {section.title}
            </h4>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-200">{section.body}</p>
          </div>
        ))}
      </div>

      {analysis.companySourcesFound === false && (
        <div
          role="note"
          className="mt-4 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
        >
          No independent web sources were found specifically for{' '}
          <strong>{analysis.companyName}</strong>. Any links below are for the job platform only —
          verify the company directly (e.g. on LinkedIn) before applying.
        </div>
      )}

      {analysis.sources.length > 0 && (
        <div className="mt-4 space-y-2">
          {analysis.sources.some((s) => s.kind !== 'platform') && (
            <div>
              <p className="text-xs font-medium text-slate-400">Company Sources</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {analysis.sources
                  .filter((src) => src.kind !== 'platform')
                  .map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex max-w-xs items-center truncate rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-sky-300 transition hover:border-sky-500/50 hover:text-sky-200"
                      title={src.url}
                    >
                      {src.title}
                    </a>
                  ))}
              </div>
            </div>
          )}

          {analysis.sources.some((s) => s.kind === 'platform') && (
            <div>
              <p className="text-xs font-medium text-slate-500">Job Platform References</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {analysis.sources
                  .filter((src) => src.kind === 'platform')
                  .map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex max-w-xs items-center truncate rounded-md border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-xs text-slate-400 transition hover:border-slate-600 hover:text-slate-200"
                      title={src.url}
                    >
                      {src.title}
                    </a>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-col gap-3 border-t border-slate-800 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[11px] text-slate-500">
          Analyzed via {analysis.provider} ({analysis.model}) ·{' '}
          {new Date(analysis.analyzedAt).toLocaleString()}
        </p>
        {footer}
      </div>
    </section>
  );
}
