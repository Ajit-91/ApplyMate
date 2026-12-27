import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  ExtensionMapResponse,
  FormSnapshot,
  ResumePublic,
  SavedJobSummary,
} from '@applymate/shared-types';
import { OutreachSection, type OutreachApiAdapter } from '@applymate/ui';
import { humanizeLabel } from '../content/dom-extractor';
import type { FillOutcome, ResumeAttachmentPayload } from '../content/form-filler';
import {
  DEFAULT_API_BASE_URL,
  downloadResumeAsBase64,
  extensionLogin,
  extensionLogout,
  generateOutreach,
  getFieldRegistry,
  listResumes,
  listSavedJobs,
  loadSession,
  mapAndResolveForm,
  markApplied,
  updateSavedJob,
  type StoredSession,
} from './api';

type TabView = 'fill' | 'queue';

export function App() {
  const [session, setSession] = useState<StoredSession | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<TabView>('fill');

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Fill state
  const [resumes, setResumes] = useState<ResumePublic[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState('');
  const [scanning, setScanning] = useState(false);
  const [filling, setFilling] = useState(false);
  const [marking, setMarking] = useState(false);
  const [mapped, setMapped] = useState<ExtensionMapResponse | null>(null);
  const [selectedFieldIds, setSelectedFieldIds] = useState<Set<string>>(new Set());
  const [outcomes, setOutcomes] = useState<FillOutcome[] | null>(null);
  const [revealedForm, setRevealedForm] = useState(false);

  // Queue state
  const [tasks, setTasks] = useState<SavedJobSummary[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [outreachJobId, setOutreachJobId] = useState<string | null>(null);

  const outreachApi = useMemo<OutreachApiAdapter | null>(() => {
    if (!session) return null;
    return {
      getFieldRegistry: () => getFieldRegistry(session, setSession),
      updateSavedJob: (jobId, input) => updateSavedJob(session, jobId, input, setSession),
      generateOutreach: (jobId, input) => generateOutreach(session, jobId, input, setSession),
    };
  }, [session]);

  const selectedOutreachJob = outreachJobId
    ? (tasks.find((j) => j.jobId === outreachJobId) ?? null)
    : null;

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void loadSession().then((stored) => {
      setSession(stored);
      setBooting(false);
    });
  }, []);

  useEffect(() => {
    if (!session) return;
    void listResumes(session, setSession)
      .then((list) => {
        setResumes(list);
        const def = list.find((r) => r.isDefault) ?? list[0];
        if (def) {
          setSelectedResumeId((prev) => prev || def.id);
        }
      })
      .catch(() => {});
  }, [session]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await extensionLogin(DEFAULT_API_BASE_URL, email.trim(), password);
      setSession(next);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (session) {
      await extensionLogout(session);
    }
    setSession(null);
    setMapped(null);
    setOutcomes(null);
    setOutreachJobId(null);
    setSelectedFieldIds(new Set());
  };

  const getActiveTab = async (): Promise<{ id: number; url: string }> => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const active = tabs[0];
    if (!active?.id || !active.url) {
      throw new Error('No active browser tab found.');
    }
    if (!active.url.startsWith('https://') && !active.url.startsWith('http://')) {
      throw new Error('Open a web page (http/https) first.');
    }
    return { id: active.id, url: active.url };
  };

  const handleScanForm = async () => {
    if (!session) return;
    setScanning(true);
    setError(null);
    setNotice(null);
    setOutcomes(null);
    setRevealedForm(false);
    try {
      const activeTab = await getActiveTab();
      await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: ['content.js'],
      });
      const scanRes = await chrome.tabs.sendMessage<
        { type: 'APPLYMATE_SCAN_FORM' },
        { ok: boolean; snapshot: FormSnapshot; revealed: boolean; pageUrl: string }
      >(activeTab.id, { type: 'APPLYMATE_SCAN_FORM' });

      if (!scanRes?.ok) {
        throw new Error('Could not scan the current page.');
      }
      setRevealedForm(scanRes.revealed);

      if (scanRes.snapshot.fields.length === 0) {
        setMapped(null);
        setNotice('No visible form fields found on this tab.');
        return;
      }

      const result = await mapAndResolveForm(
        session,
        {
          pageUrl: scanRes.pageUrl,
          snapshot: scanRes.snapshot,
          ...(selectedResumeId ? { resumeId: selectedResumeId } : {}),
        },
        setSession,
      );
      setMapped(result);
      setSelectedFieldIds(
        new Set(result.fields.filter((f) => f.checkedByDefault).map((f) => f.fieldId)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan form.');
    } finally {
      setScanning(false);
    }
  };

  const handleFillForm = async () => {
    if (!mapped) return;
    setFilling(true);
    setError(null);
    setNotice(null);
    try {
      const activeTab = await getActiveTab();
      const chosen = mapped.fields.filter((f) => selectedFieldIds.has(f.fieldId));
      const fileFields = mapped.fields.filter(
        (f) => f.fieldType === 'file' || f.profileKey === 'resume.selected',
      );
      const wantsResumeAttach =
        Boolean(mapped.resume) &&
        (fileFields.length > 0
          ? fileFields.some((f) => selectedFieldIds.has(f.fieldId))
          : Boolean(selectedResumeId));

      let resumeAttachment: ResumeAttachmentPayload | undefined;
      if (mapped.resume && wantsResumeAttach) {
        const base64 = await downloadResumeAsBase64(mapped.resume.downloadUrl);
        resumeAttachment = { filename: mapped.resume.filename, base64 };
      }

      const fillRes = await chrome.tabs.sendMessage<
        Record<string, unknown>,
        { ok: boolean; outcomes: FillOutcome[] }
      >(activeTab.id, {
        type: 'APPLYMATE_FILL_FORM',
        items: chosen,
        experience: mapped.experience,
        education: mapped.education,
        ...(resumeAttachment ? { resumeAttachment } : {}),
      });

      if (!fillRes?.ok) {
        throw new Error('Could not fill the current page.');
      }
      setOutcomes(fillRes.outcomes);
      const filledCount = fillRes.outcomes.filter((o) => o.status === 'FILLED').length;
      const manualCount = fillRes.outcomes.filter((o) => o.status === 'NEEDS_MANUAL').length;
      setNotice(
        `Filled ${filledCount} field(s). ${manualCount > 0 ? `${manualCount} need manual review (highlighted in amber). ` : ''}Review the form and click Submit yourself.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fill form.');
    } finally {
      setFilling(false);
    }
  };

  const handleMarkApplied = async () => {
    if (!session || !mapped) return;
    setMarking(true);
    setError(null);
    try {
      await markApplied(
        session,
        {
          applicationUrl: mapped.pageUrl,
          ...(selectedResumeId ? { resumeId: selectedResumeId } : {}),
        },
        setSession,
      );
      setNotice('Recorded as Applied in your ApplyMate Dashboard.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record application.');
    } finally {
      setMarking(false);
    }
  };

  const loadQueue = async () => {
    if (!session) return;
    setLoadingTasks(true);
    setError(null);
    try {
      const list = await listSavedJobs(session, setSession);
      setTasks(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load saved jobs.');
    } finally {
      setLoadingTasks(false);
    }
  };

  const toggleField = (fieldId: string) => {
    setSelectedFieldIds((prev) => {
      const next = new Set(prev);
      if (next.has(fieldId)) next.delete(fieldId);
      else next.add(fieldId);
      return next;
    });
  };

  if (booting) {
    return <main className="p-4 text-xs text-slate-400">Loading ApplyMate…</main>;
  }

  if (!session) {
    return (
      <main className="min-h-screen bg-slate-950 p-4 text-slate-100">
        <div className="mb-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <img
              src="./icons/icon-128.png"
              alt=""
              width={28}
              height={28}
              className="h-7 w-7 rounded-lg"
            />
            <h1 className="text-base font-semibold text-white">ApplyMate</h1>
          </div>
          <button
            type="button"
            onClick={() => window.close()}
            title="Close panel"
            aria-label="Close panel"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-800 text-slate-400 transition-colors hover:border-slate-600 hover:bg-slate-900 hover:text-white"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>
        <p className="mb-4 text-xs text-slate-400">
          Sign in with your ApplyMate email and password to autofill the active tab directly and
          review before submitting.
        </p>

        {error && (
          <div className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-3">
          <div>
            <label htmlFor="ext-email" className="block text-[11px] font-medium text-slate-300">
              Email
            </label>
            <input
              id="ext-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
            />
          </div>
          <div>
            <label htmlFor="ext-password" className="block text-[11px] font-medium text-slate-300">
              Password
            </label>
            <input
              id="ext-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
            />
          </div>
          <button
            type="submit"
            disabled={authBusy}
            className="w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {authBusy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 p-3.5 text-slate-100">
      <header className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <img
            src="./icons/icon-128.png"
            alt=""
            width={24}
            height={24}
            className="h-6 w-6 rounded-md"
          />
          <div>
            <h1 className="text-sm font-semibold leading-tight text-white">ApplyMate</h1>
            <p className="text-[10px] text-slate-400">{session.user.email}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleLogout()}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-800 text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-900 hover:text-white"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3.5 w-3.5"
              aria-hidden="true"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" x2="9" y1="12" y2="12" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => window.close()}
            title="Close panel"
            aria-label="Close panel"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-800 text-slate-400 transition-colors hover:border-slate-600 hover:bg-slate-900 hover:text-white"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>
      </header>

      <div className="mt-3 flex gap-1.5">
        <button
          type="button"
          onClick={() => setTab('fill')}
          className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
            tab === 'fill'
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
              : 'bg-slate-900 text-slate-400 hover:text-white'
          }`}
        >
          Fill tab
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('queue');
            void loadQueue();
          }}
          className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
            tab === 'queue'
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
              : 'bg-slate-900 text-slate-400 hover:text-white'
          }`}
        >
          Saved jobs
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-200"
        >
          {notice}
        </div>
      )}

      {tab === 'fill' ? (
        <section className="mt-3 space-y-3">
          <div>
            <label htmlFor="ext-resume" className="block text-[11px] font-medium text-slate-300">
              Resume to attach
            </label>
            <select
              id="ext-resume"
              value={selectedResumeId}
              onChange={(e) => setSelectedResumeId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">No resume</option>
              {resumes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.isDefault ? ' (Default)' : ''}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScanForm()}
            className="w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {scanning ? 'Scanning form…' : 'Scan active tab'}
          </button>

          {revealedForm && (
            <p className="text-[11px] text-sky-300">
              Clicked “Apply” automatically to reveal the hidden form.
            </p>
          )}

          {mapped && (
            <>
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
                <p className="text-[11px] font-medium text-white">
                  {mapped.stepTitle || 'Detected form'}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-400">
                  {mapped.fields.length} field(s) · {mapped.experience.length} experience ·{' '}
                  {mapped.education.length} education
                  {mapped.resume ? ` · Resume: ${mapped.resume.filename}` : ''}
                </p>
              </div>

              <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
                {mapped.fields.map((field) => {
                  const checked = selectedFieldIds.has(field.fieldId);
                  const hasValue =
                    field.fieldType === 'file'
                      ? Boolean(mapped.resume)
                      : field.resolvedValue !== null;
                  return (
                    <li
                      key={field.fieldId}
                      className="rounded-md border border-slate-800 bg-slate-900/50 p-2"
                    >
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!hasValue || field.fieldType === 'password'}
                          onChange={() => toggleField(field.fieldId)}
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="truncate text-xs font-medium text-slate-100">
                              {humanizeLabel(field.label, field.fieldId)}
                              {field.required && <span className="ml-0.5 text-rose-400">*</span>}
                            </span>
                            {field.requiresApproval && hasValue && (
                              <span className="rounded bg-amber-500/20 px-1 text-[9px] text-amber-200">
                                Approval
                              </span>
                            )}
                          </div>
                          <p className="truncate font-mono text-[10px] text-slate-400">
                            {field.profileKey ?? 'No safe mapping'}
                          </p>
                          {hasValue ? (
                            <p className="truncate text-[10px] text-emerald-300">
                              {field.fieldType === 'file'
                                ? mapped.resume?.filename
                                : String(field.resolvedValue)}
                            </p>
                          ) : (
                            <p className="text-[10px] text-amber-300">
                              {field.reason ?? 'Fill manually'}
                            </p>
                          )}
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={filling}
                  onClick={() => void handleFillForm()}
                  className="w-full rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  {filling ? 'Filling tab…' : 'Fill form in this tab'}
                </button>
                <p className="text-center text-[10px] text-slate-400">
                  ApplyMate never clicks Submit — review the live page and submit yourself.
                </p>
                <button
                  type="button"
                  disabled={marking}
                  onClick={() => void handleMarkApplied()}
                  className="w-full rounded-lg border border-emerald-500/40 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50"
                >
                  {marking ? 'Saving…' : 'Mark as applied in Dashboard'}
                </button>
              </div>
            </>
          )}

          {outcomes && outcomes.length > 0 && (
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
              <p className="mb-1.5 text-[11px] font-medium text-white">Fill summary</p>
              <ul className="space-y-1 text-[10px]">
                {outcomes.map((o, i) => (
                  <li key={`${o.fieldId}-${i}`} className="flex items-center justify-between gap-2">
                    <span className="truncate text-slate-300">
                      {humanizeLabel(o.label, o.fieldId)}
                    </span>
                    <span
                      className={
                        o.status === 'FILLED'
                          ? 'text-emerald-300'
                          : o.status === 'SKIPPED'
                            ? 'text-slate-400'
                            : 'text-amber-300'
                      }
                    >
                      {o.status}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ) : selectedOutreachJob && outreachApi ? (
        <section className="mt-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setOutreachJobId(null)}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              ← Back to saved jobs
            </button>
            <button
              type="button"
              onClick={() => void chrome.tabs.create({ url: selectedOutreachJob.applicationUrl })}
              className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300"
            >
              Open URL ↗
            </button>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
            <p className="truncate text-xs font-semibold text-white">
              {selectedOutreachJob.jobAnalysis
                ? `${selectedOutreachJob.jobAnalysis.companyName} — ${selectedOutreachJob.jobAnalysis.roleTitle}`
                : selectedOutreachJob.applicationUrl}
            </p>
            <p className="mt-0.5 text-[10px] text-slate-400">{selectedOutreachJob.status}</p>
          </div>
          <OutreachSection
            job={selectedOutreachJob}
            api={outreachApi}
            defaultExpanded
            compact
            onJobUpdated={(updated) => {
              setTasks((prev) => prev.map((j) => (j.jobId === updated.jobId ? updated : j)));
            }}
          />
        </section>
      ) : (
        <section className="mt-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-white">Your saved jobs</p>
            <button
              type="button"
              onClick={() => void loadQueue()}
              className="text-[10px] text-emerald-400 hover:text-emerald-300"
            >
              Refresh
            </button>
          </div>
          {loadingTasks ? (
            <p className="text-xs text-slate-400">Loading…</p>
          ) : tasks.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
              No saved jobs yet.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {tasks.map((j) => (
                <li
                  key={j.jobId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/50 p-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs text-slate-100">
                      {j.jobAnalysis
                        ? `${j.jobAnalysis.companyName} — ${j.jobAnalysis.roleTitle}`
                        : j.applicationUrl}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {j.status}
                      {j.jobAnalysis ? ` · ${j.jobAnalysis.score}/10` : ''}
                      {j.outreach ? ' · Outreach saved' : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setOutreachJobId(j.jobId)}
                      className="rounded border border-emerald-500/40 px-2 py-1 text-[10px] font-medium text-emerald-300 hover:bg-emerald-500/10"
                    >
                      Outreach
                    </button>
                    <button
                      type="button"
                      onClick={() => void chrome.tabs.create({ url: j.applicationUrl })}
                      className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-200 hover:border-emerald-500/40"
                    >
                      Open
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
