import type {
  AnalyzeJobResponse,
  ApiErrorCode,
  ApiErrorDetail,
  ApiErrorEnvelope,
  AuthSessionResponse,
  FieldRegistryResponse,
  OutreachTarget,
  ResumeDownloadResponse,
  ResumePublic,
  ResumeUploadIntentResponse,
  SaveJobFromAnalysisResponse,
  SavedJobStatus,
  SavedJobSummary,
  TelegramAccountStatusResponse,
  TelegramLinkCodeResponse,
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
  headers?: Record<string, string>;
  allowRefresh?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers: extraHeaders, allowRefresh = true } = options;
  const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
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
      return request<T>(path, {
        method,
        body,
        ...(extraHeaders ? { headers: extraHeaders } : {}),
        allowRefresh: false,
      });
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
    fieldPolicyOverrides?: UserProfile['fieldPolicyOverrides'];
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
      fieldPolicyOverrides: UserProfile['fieldPolicyOverrides'];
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

  async listResumes(): Promise<{ resumes: ResumePublic[] }> {
    return request<{ resumes: ResumePublic[] }>('/api/v1/resumes');
  },

  async createResumeUploadIntent(input: {
    name: string;
    originalFilename: string;
    mimeType: 'application/pdf';
    size: number;
  }): Promise<ResumeUploadIntentResponse> {
    return request<ResumeUploadIntentResponse>('/api/v1/resumes/upload-intent', {
      method: 'POST',
      body: input,
    });
  },

  async completeResumeUpload(resumeId: string): Promise<{ resume: ResumePublic }> {
    return request<{ resume: ResumePublic }>('/api/v1/resumes/complete', {
      method: 'POST',
      body: { resumeId },
    });
  },

  async updateResume(
    resumeId: string,
    input: { name?: string; isDefault?: boolean },
  ): Promise<{ resume: ResumePublic }> {
    return request<{ resume: ResumePublic }>(`/api/v1/resumes/${encodeURIComponent(resumeId)}`, {
      method: 'PATCH',
      body: input,
    });
  },

  async getResumeDownloadUrl(resumeId: string): Promise<ResumeDownloadResponse> {
    return request<ResumeDownloadResponse>(
      `/api/v1/resumes/${encodeURIComponent(resumeId)}/download`,
    );
  },

  async deleteResume(resumeId: string): Promise<{ deleted: true; resumeId: string }> {
    return request<{ deleted: true; resumeId: string }>(
      `/api/v1/resumes/${encodeURIComponent(resumeId)}`,
      { method: 'DELETE' },
    );
  },

  async analyzeJob(applicationUrl: string): Promise<AnalyzeJobResponse> {
    return request<AnalyzeJobResponse>('/api/v1/jobs/analyze', {
      method: 'POST',
      body: { applicationUrl },
    });
  },

  async saveAnalyzedJob(
    analysisId: string,
    resumeId?: string,
  ): Promise<SaveJobFromAnalysisResponse> {
    return request<SaveJobFromAnalysisResponse>('/api/v1/jobs/from-analysis', {
      method: 'POST',
      body: { analysisId, ...(resumeId ? { resumeId } : {}) },
    });
  },

  async listSavedJobs(status?: SavedJobStatus): Promise<{ jobs: SavedJobSummary[] }> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ jobs: SavedJobSummary[] }>(`/api/v1/jobs${query}`);
  },

  async getSavedJob(jobId: string): Promise<{ job: SavedJobSummary }> {
    return request<{ job: SavedJobSummary }>(`/api/v1/jobs/${encodeURIComponent(jobId)}`);
  },

  async updateSavedJob(
    jobId: string,
    input: {
      status?: SavedJobStatus;
      notes?: string | null;
      jobDescription?: string | null;
      selectedResumeId?: string | null;
    },
  ): Promise<{ job: SavedJobSummary }> {
    return request<{ job: SavedJobSummary }>(`/api/v1/jobs/${encodeURIComponent(jobId)}`, {
      method: 'PATCH',
      body: input,
    });
  },

  async generateOutreach(
    jobId: string,
    input: { target: OutreachTarget; jobDescription?: string },
  ): Promise<{ job: SavedJobSummary }> {
    return request<{ job: SavedJobSummary }>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}/outreach/generate`,
      {
        method: 'POST',
        body: input,
      },
    );
  },

  async generateInterviewPrep(
    jobId: string,
    input: { companyName?: string; roleTitle?: string; jobDescription?: string },
  ): Promise<{ job: SavedJobSummary }> {
    return request<{ job: SavedJobSummary }>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}/interview-prep/generate`,
      {
        method: 'POST',
        body: input,
      },
    );
  },

  async updateInterviewChecklist(
    jobId: string,
    items: Array<{ id: string; completed: boolean }>,
  ): Promise<{ job: SavedJobSummary }> {
    return request<{ job: SavedJobSummary }>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}/interview-prep/checklist`,
      {
        method: 'PATCH',
        body: { items },
      },
    );
  },

  async generateStarPrep(
    jobId: string,
    input: {
      confirmOptIn: true;
      companyName?: string;
      roleTitle?: string;
      jobDescription?: string;
    },
  ): Promise<{ job: SavedJobSummary }> {
    return request<{ job: SavedJobSummary }>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}/star-prep/generate`,
      {
        method: 'POST',
        body: input,
      },
    );
  },

  async generateSalaryPrep(
    jobId: string,
    input: { companyName?: string; roleTitle?: string; locationHint?: string },
  ): Promise<{ job: SavedJobSummary }> {
    return request<{ job: SavedJobSummary }>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}/salary-prep/generate`,
      {
        method: 'POST',
        body: input,
      },
    );
  },

  async deleteSavedJob(jobId: string): Promise<{ deleted: true; jobId: string }> {
    return request<{ deleted: true; jobId: string }>(`/api/v1/jobs/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
    });
  },

  async getTelegramStatus(): Promise<TelegramAccountStatusResponse> {
    return request<TelegramAccountStatusResponse>('/api/v1/telegram/status');
  },

  async createTelegramLinkCode(): Promise<TelegramLinkCodeResponse> {
    return request<TelegramLinkCodeResponse>('/api/v1/telegram/link-code', { method: 'POST' });
  },

  async unlinkTelegram(): Promise<{ unlinked: boolean }> {
    return request<{ unlinked: boolean }>('/api/v1/telegram/link', { method: 'DELETE' });
  },
};
