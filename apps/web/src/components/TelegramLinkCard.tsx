import { useCallback, useEffect, useState } from 'react';
import type {
  TelegramAccountStatusResponse,
  TelegramLinkCodeResponse,
} from '@applymate/shared-types';
import { ApiClientError, api } from '../lib/api';

export interface TelegramLinkCardProps {
  initialStatus?: TelegramAccountStatusResponse;
  skipInitialFetch?: boolean;
}

export function TelegramLinkCard({
  initialStatus,
  skipInitialFetch = false,
}: TelegramLinkCardProps = {}) {
  const [status, setStatus] = useState<TelegramAccountStatusResponse | null>(initialStatus ?? null);
  const [linkCode, setLinkCode] = useState<TelegramLinkCodeResponse | null>(null);
  const [loading, setLoading] = useState(!initialStatus && !skipInitialFetch);
  const [busy, setBusy] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.getTelegramStatus();
      setStatus(next);
      if (next.linked) {
        setLinkCode(null);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to check Telegram connection status.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!skipInitialFetch) {
      void loadStatus();
    }
  }, [loadStatus, skipInitialFetch]);

  const handleGenerateCode = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    setCopied(false);
    try {
      const generated = await api.createTelegramLinkCode();
      setLinkCode(generated);
      setMessage('One-time link code generated. Send it to your Telegram bot before it expires.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to generate linking code.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCommand = async () => {
    if (!linkCode) return;
    try {
      await navigator.clipboard.writeText(`/link ${linkCode.code}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy automatically. Please copy the command manually.');
    }
  };

  const handleUnlink = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.unlinkTelegram();
      setStatus({ linked: false, linkedAt: null });
      setLinkCode(null);
      setConfirmUnlink(false);
      setMessage('Telegram account unlinked.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to unlink Telegram account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="telegram-card-title"
      className="rounded-xl border border-slate-800 bg-slate-900/50 p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="telegram-card-title" className="text-base font-medium text-white">
            Telegram Connection
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Link once with <span className="font-mono">/link &lt;code&gt;</span>, then send{' '}
            <span className="font-mono">/analyze &lt;https://url&gt;</span> (or paste any job URL)
            in Telegram to get an AI company review and save jobs directly to your Saved Jobs list.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {loading ? (
            <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">
              Checking…
            </span>
          ) : status?.linked ? (
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-200">
              Connected
            </span>
          ) : (
            <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-xs text-slate-300">
              Not linked
            </span>
          )}
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void loadStatus()}
            className="rounded-md border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
          >
            Refresh status
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {message && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
        >
          {message}
        </div>
      )}

      {!loading && status?.linked && (
        <div className="mt-4 flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-950/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-300">
            Linked{' '}
            {status.linkedAt ? (
              <span className="text-slate-400">
                on {new Date(status.linkedAt).toLocaleString()}
              </span>
            ) : (
              'successfully'
            )}
            .
          </p>

          {confirmUnlink ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-amber-200">Disconnect Telegram?</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleUnlink()}
                className="rounded-md bg-rose-500 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-rose-400 disabled:opacity-50"
              >
                {busy ? 'Unlinking…' : 'Confirm unlink'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmUnlink(false)}
                className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:text-white"
              >
                Keep
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmUnlink(true)}
              className="rounded-md border border-rose-500/40 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/10 disabled:opacity-50"
            >
              Unlink Telegram
            </button>
          )}
        </div>
      )}

      {!loading && !status?.linked && (
        <div className="mt-4 space-y-4">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGenerateCode()}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-50"
          >
            {busy ? 'Generating…' : linkCode ? 'Generate new link code' : 'Generate link code'}
          </button>

          {linkCode && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
              <p className="text-xs text-slate-300">
                Send this single-use command to your ApplyMate Telegram bot:
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-sm text-emerald-300">
                  /link {linkCode.code}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCommand()}
                  className="rounded-md border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
                >
                  {copied ? 'Copied!' : 'Copy command'}
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                Expires at {new Date(linkCode.expiresAt).toLocaleTimeString()}. Stored as a SHA-256
                hash and invalidated immediately after one use.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
