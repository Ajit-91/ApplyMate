import type {
  ExtensionAuthResponse,
  ExtensionMapRequest,
  ExtensionMapResponse,
  ExtensionMarkAppliedRequest,
  FieldRegistryResponse,
  OutreachTarget,
  ResumePublic,
  SavedJobSummary,
  UserPublic,
} from '@applymate/shared-types';

export interface StoredSession {
  apiBaseUrl: string;
  user: UserPublic;
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
}

const STORAGE_KEY = 'applymate_session';
const configuredApiBase = (
  import.meta as unknown as { env?: Record<string, string | undefined> }
).env?.VITE_API_BASE_URL?.trim();
export const DEFAULT_API_BASE_URL = configuredApiBase
  ? configuredApiBase.replace(/\/+$/, '')
  : 'http://localhost:3000';

export async function loadSession(): Promise<StoredSession | null> {
  const res = await chrome.storage.local.get(STORAGE_KEY);
  const raw = res[STORAGE_KEY];
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<StoredSession>;
  if (!s.accessToken || !s.refreshToken || !s.user || !s.apiBaseUrl) return null;
  return s as StoredSession;
}

export async function saveSession(session: StoredSession): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: session });
}

export async function clearSession(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEY);
}

async function parseApiError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    if (body.error?.message) return body.error.message;
  } catch {
    // Non-JSON response
  }
  return `Request failed (HTTP ${res.status}).`;
}

export async function extensionLogin(
  apiBaseUrl: string,
  email: string,
  password: string,
): Promise<StoredSession> {
  const base = apiBaseUrl.replace(/\/+$/, '') || DEFAULT_API_BASE_URL;
  const res = await fetch(`${base}/api/v1/extension/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(await parseApiError(res));
  }
  const data = (await res.json()) as ExtensionAuthResponse;
  const session: StoredSession = {
    apiBaseUrl: base,
    user: data.user,
    accessToken: data.accessToken,
    accessTokenExpiresAt: data.accessTokenExpiresAt,
    refreshToken: data.refreshToken,
  };
  await saveSession(session);
  return session;
}

async function refreshSession(session: StoredSession): Promise<StoredSession | null> {
  const res = await fetch(`${session.apiBaseUrl}/api/v1/extension/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: session.refreshToken }),
  });
  if (!res.ok) {
    await clearSession();
    return null;
  }
  const data = (await res.json()) as ExtensionAuthResponse;
  const updated: StoredSession = {
    apiBaseUrl: session.apiBaseUrl,
    user: data.user,
    accessToken: data.accessToken,
    accessTokenExpiresAt: data.accessTokenExpiresAt,
    refreshToken: data.refreshToken,
  };
  await saveSession(updated);
  return updated;
}

async function authedFetch<T>(
  session: StoredSession,
  path: string,
  init: RequestInit,
  onSessionUpdate: (s: StoredSession | null) => void,
  allowRefresh = true,
): Promise<T> {
  const res = await fetch(`${session.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.accessToken}`,
      ...(init.headers ?? {}),
    },
  });

  if (res.status === 401 && allowRefresh) {
    const next = await refreshSession(session);
    onSessionUpdate(next);
    if (!next) {
      throw new Error('Session expired. Please sign in again.');
    }
    return authedFetch<T>(next, path, init, onSessionUpdate, false);
  }

  if (!res.ok) {
    throw new Error(await parseApiError(res));
  }
  return (await res.json()) as T;
}

export async function extensionLogout(session: StoredSession): Promise<void> {
  await fetch(`${session.apiBaseUrl}/api/v1/extension/auth/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: session.refreshToken }),
  }).catch(() => {});
  await clearSession();
}

export async function listResumes(
  session: StoredSession,
  onSessionUpdate: (s: StoredSession | null) => void,
): Promise<ResumePublic[]> {
  const res = await authedFetch<{ resumes: ResumePublic[] }>(
    session,
    '/api/v1/resumes',
    { method: 'GET' },
    onSessionUpdate,
  );
  return res.resumes.filter((r) => r.status === 'READY');
}

export async function listSavedJobs(
  session: StoredSession,
  onSessionUpdate: (s: StoredSession | null) => void,
): Promise<SavedJobSummary[]> {
  const res = await authedFetch<{ jobs: SavedJobSummary[] }>(
    session,
    '/api/v1/jobs',
    { method: 'GET' },
    onSessionUpdate,
  );
  return res.jobs;
}

export async function mapAndResolveForm(
  session: StoredSession,
  payload: ExtensionMapRequest,
  onSessionUpdate: (s: StoredSession | null) => void,
): Promise<ExtensionMapResponse> {
  return authedFetch<ExtensionMapResponse>(
    session,
    '/api/v1/extension/map-and-resolve',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    onSessionUpdate,
  );
}

export async function markApplied(
  session: StoredSession,
  payload: ExtensionMarkAppliedRequest,
  onSessionUpdate: (s: StoredSession | null) => void,
): Promise<SavedJobSummary> {
  const res = await authedFetch<{ job: SavedJobSummary }>(
    session,
    '/api/v1/extension/mark-applied',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    onSessionUpdate,
  );
  return res.job;
}

export async function getFieldRegistry(
  session: StoredSession,
  onSessionUpdate: (s: StoredSession | null) => void,
): Promise<FieldRegistryResponse> {
  return authedFetch<FieldRegistryResponse>(
    session,
    '/api/v1/profile/field-registry',
    { method: 'GET' },
    onSessionUpdate,
  );
}

export async function updateSavedJob(
  session: StoredSession,
  jobId: string,
  input: { jobDescription?: string | null },
  onSessionUpdate: (s: StoredSession | null) => void,
): Promise<{ job: SavedJobSummary }> {
  return authedFetch<{ job: SavedJobSummary }>(
    session,
    `/api/v1/jobs/${encodeURIComponent(jobId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
    onSessionUpdate,
  );
}

export async function generateOutreach(
  session: StoredSession,
  jobId: string,
  input: { target: OutreachTarget; jobDescription?: string },
  onSessionUpdate: (s: StoredSession | null) => void,
): Promise<{ job: SavedJobSummary }> {
  return authedFetch<{ job: SavedJobSummary }>(
    session,
    `/api/v1/jobs/${encodeURIComponent(jobId)}/outreach/generate`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    onSessionUpdate,
  );
}

export async function downloadResumeAsBase64(downloadUrl: string): Promise<string> {
  const res = await fetch(downloadUrl);
  if (!res.ok) {
    throw new Error(`Resume download failed (HTTP ${res.status}).`);
  }
  const buffer = new Uint8Array(await res.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buffer.length; i += chunk) {
    binary += String.fromCharCode(...buffer.subarray(i, i + chunk));
  }
  return btoa(binary);
}
