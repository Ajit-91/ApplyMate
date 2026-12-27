import { useState } from 'react';
import type { SavedJobSummary } from '@applymate/shared-types';
import { ApiClientError, api } from '../lib/api';
import { AccordionChevron } from './AccordionChevron';

export interface StarGapPrepSectionProps {
  job: SavedJobSummary;
  onJobUpdated: (job: SavedJobSummary) => void;
}

export function StarGapPrepSection({ job, onJobUpdated }: StarGapPrepSectionProps) {
  const [optInChecked, setOptInChecked] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const isInterviewing = job.status === 'INTERVIEWING';
  const starPrep = job.starPrep;

  // Keep the saved-job detail view clean until status is INTERVIEWING (or data already exists).
  if (!isInterviewing && !starPrep) {
    return null;
  }

  const handleGenerate = async () => {
    if (!optInChecked) {
      setError('Please tick the opt-in consent box before sending non-sensitive profile data.');
      return;
    }
    setGenerating(true);
    setError(null);
    setStatusMessage(null);
    try {
      const payload: {
        confirmOptIn: true;
        companyName?: string;
        roleTitle?: string;
        jobDescription?: string;
      } = { confirmOptIn: true };
      if (job.jobAnalysis?.companyName) payload.companyName = job.jobAnalysis.companyName;
      if (job.jobAnalysis?.roleTitle) payload.roleTitle = job.jobAnalysis.roleTitle;
      if (job.jobDescription?.trim()) payload.jobDescription = job.jobDescription.trim();

      const res = await api.generateStarPrep(job.jobId, payload);
      onJobUpdated(res.job);
      setExpanded(true);
      setStatusMessage(
        starPrep ? 'Gap & STAR Story Mapper regenerated.' : 'Gap & STAR Story Mapper ready.',
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to generate STAR stories.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <section
      aria-labelledby="star-prep-heading"
      className="mt-6 rounded-xl border border-sky-500/25 bg-slate-900/60 p-6"
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="group flex w-full items-center justify-between gap-3 text-left focus:outline-none"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-sky-400">
              Opt-In Profile Match
            </p>
            <span className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] font-medium text-slate-300">
              Non-sensitive sections only
            </span>
            {starPrep && (
              <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                {starPrep.starStories.length} STAR stories
              </span>
            )}
          </div>
          <h2
            id="star-prep-heading"
            className="mt-1 text-lg font-semibold text-white group-hover:text-sky-200"
          >
            Profile-to-JD Gap &amp; STAR Story Mapper
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Compares only your <strong className="text-slate-200">skills</strong>,{' '}
            <strong className="text-slate-200">experience</strong>, and{' '}
            <strong className="text-slate-200">projects</strong> against this job. Contact info,
            name, address, DOB, gender, salary, work authorization, and custom answers are strictly
            stripped on the server.
          </p>
        </div>
        <AccordionChevron expanded={expanded} />
      </button>

      {expanded && isInterviewing && (
        <div className="mt-4 flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-950/70 p-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={optInChecked}
              onChange={(e) => setOptInChecked(e.target.checked)}
              className="mt-0.5 accent-sky-400"
            />
            <span>
              I opt in to sending my non-sensitive <strong>skills</strong>,{' '}
              <strong>experience</strong>, and <strong>projects</strong> to AI for this job&apos;s
              gap &amp; STAR story mapping.
            </span>
          </label>
          <button
            type="button"
            disabled={generating || !optInChecked}
            onClick={() => void handleGenerate()}
            className="shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            {generating
              ? 'Mapping…'
              : starPrep
                ? 'Regenerate Gap & STAR'
                : 'Map Gaps & STAR Stories'}
          </button>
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

      {expanded && starPrep && (
        <div className="mt-6 space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                Matching Strengths
              </h3>
              <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-200">
                {starPrep.matchingStrengths.map((item, idx) => (
                  <li key={`${idx}-${item.slice(0, 16)}`}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                Gaps to Revise
              </h3>
              {starPrep.gapsToRevise.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">No major gaps flagged.</p>
              ) : (
                <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-200">
                  {starPrep.gapsToRevise.map((item, idx) => (
                    <li key={`${idx}-${item.slice(0, 16)}`}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Top Highlights to Lead With
            </h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {starPrep.topHighlights.map((h, idx) => (
                <div
                  key={`${h.kind}-${idx}-${h.title}`}
                  className="rounded-md border border-slate-800 bg-slate-900/60 p-3"
                >
                  <span className="inline-block rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase text-sky-300">
                    {h.kind}
                  </span>
                  <p className="mt-1.5 text-xs font-semibold text-white">{h.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">{h.whyRelevant}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-200">
              Ready-to-Tell STAR Stories
            </h3>
            <div className="space-y-4">
              {starPrep.starStories.map((story, idx) => (
                <article
                  key={`${idx}-${story.title}`}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-4"
                >
                  <h4 className="text-sm font-semibold text-white">
                    {idx + 1}. {story.title}
                  </h4>
                  <div className="mt-2.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
                    <span className="font-semibold uppercase tracking-wide text-emerald-300">
                      Source facts from your profile:{' '}
                    </span>
                    {story.sourceFacts}
                  </div>
                  <div className="mt-3 grid gap-2.5 text-xs sm:grid-cols-2">
                    <div className="rounded-md border border-slate-800/80 bg-slate-900/50 p-2.5">
                      <span className="font-semibold uppercase tracking-wider text-sky-300">
                        Situation
                      </span>
                      <p className="mt-1 leading-relaxed text-slate-200">{story.situation}</p>
                    </div>
                    <div className="rounded-md border border-slate-800/80 bg-slate-900/50 p-2.5">
                      <span className="font-semibold uppercase tracking-wider text-sky-300">
                        Task
                      </span>
                      <p className="mt-1 leading-relaxed text-slate-200">{story.task}</p>
                    </div>
                    <div className="rounded-md border border-slate-800/80 bg-slate-900/50 p-2.5">
                      <span className="font-semibold uppercase tracking-wider text-sky-300">
                        Action
                      </span>
                      <p className="mt-1 leading-relaxed text-slate-200">{story.action}</p>
                    </div>
                    <div className="rounded-md border border-slate-800/80 bg-slate-900/50 p-2.5">
                      <span className="font-semibold uppercase tracking-wider text-sky-300">
                        Result
                      </span>
                      <p className="mt-1 leading-relaxed text-slate-200">{story.result}</p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-[11px] text-slate-500">
            <span>
              Generated via <strong className="text-slate-300">{starPrep.provider}</strong> (
              <span className="font-mono">{starPrep.model}</span>) ·{' '}
              {new Date(starPrep.generatedAt).toLocaleString()}
            </span>
            <span>Sections shared: {starPrep.usedProfileSections.join(', ')}</span>
          </footer>
        </div>
      )}
    </section>
  );
}
