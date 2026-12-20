import type {
  ApiErrorCode,
  ApiErrorDetail,
  ApiErrorEnvelope,
  AuthSessionResponse,
  FieldRegistryResponse,
  UserProfile,
  UserPublic,
} from '@applymate/shared-types';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly requestId: string;
  public readonly details: ApiErrorDetail[];

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    requestId: string,
    details: ApiErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

const configuredBase = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
  ?.VITE_API_BASE_URL;
const API_BASE = configuredBase ? configuredBase.replace(/\/+$/, '') : '';

let inflightRefresh: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (!inflightRefresh) {
    inflightRefresh = fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        inflightRefresh = null;
      });
  }
  return inflightRefresh;
}

async function parseError(res: Response): Promise<ApiClientError> {
  try {
    const json = (await res.json()) as Partial<ApiErrorEnvelope>;
    if (json?.error?.code && json.error.message) {
      return new ApiClientError(
        res.status,
        json.error.code,
        json.error.message,
        json.error.requestId ?? '',
        json.error.details ?? [],
      );
    }
  } catch {
    // Non-JSON response body
  }
  return new ApiClientError(
    res.status,
    res.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR',
    res.statusText || 'Request failed.',
    res.headers.get('x-request-id') ?? '',
  );
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  allowRefresh?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, allowRefresh = true } = options;
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    credentials: 'include',
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if (res.status === 401 && allowRefresh) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return request<T>(path, { method, body, allowRefresh: false });
    }
  }

  if (!res.ok) {
    throw await parseError(res);
  }

  return (await res.json()) as T;
}

export const api = {
  async register(input: {
    email: string;
    password: string;
    displayName: string;
  }): Promise<AuthSessionResponse> {
    return request<AuthSessionResponse>('/api/v1/auth/register', {
      method: 'POST',
      body: input,
      allowRefresh: false,
    });
  },

  async login(input: { email: string; password: string }): Promise<AuthSessionResponse> {
    return request<AuthSessionResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: input,
      allowRefresh: false,
    });
  },

  async logout(): Promise<void> {
    await request<{ ok: boolean }>('/api/v1/auth/logout', {
      method: 'POST',
      allowRefresh: false,
    });
  },

  async getMe(): Promise<{ user: UserPublic }> {
    return request<{ user: UserPublic }>('/api/v1/auth/me');
  },

  async getProfile(): Promise<{ profile: UserProfile }> {
    return request<{ profile: UserProfile }>('/api/v1/profile');
  },

  async putProfile(input: {
    personal: UserProfile['personal'];
    education: UserProfile['education'];
    experience: UserProfile['experience'];
    skills: UserProfile['skills'];
    projects: UserProfile['projects'];
    customAnswers: UserProfile['customAnswers'];
  }): Promise<{ profile: UserProfile }> {
    return request<{ profile: UserProfile }>('/api/v1/profile', {
      method: 'PUT',
      body: input,
    });
  },

  async patchProfile(
    input: Partial<{
      personal: UserProfile['personal'];
      education: UserProfile['education'];
      experience: UserProfile['experience'];
      skills: UserProfile['skills'];
      projects: UserProfile['projects'];
      customAnswers: UserProfile['customAnswers'];
    }>,
  ): Promise<{ profile: UserProfile }> {
    return request<{ profile: UserProfile }>('/api/v1/profile', {
      method: 'PATCH',
      body: input,
    });
  },

  async getFieldRegistry(): Promise<FieldRegistryResponse> {
    return request<FieldRegistryResponse>('/api/v1/profile/field-registry');
  },
};
