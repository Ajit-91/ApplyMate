import type { TaskSummary } from '@applymate/shared-types';

export class ApplyMateApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'ApplyMateApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ApplyMateApiClient {
  completeLink(code: string, telegramUserId: string): Promise<{ linked: boolean }>;
  getTask(taskId: string, telegramUserId: string): Promise<TaskSummary>;
  pauseTask(taskId: string, telegramUserId: string): Promise<TaskSummary>;
  resumeTask(taskId: string, telegramUserId: string): Promise<TaskSummary>;
  cancelTask(taskId: string, telegramUserId: string): Promise<TaskSummary>;
}

export interface HttpApplyMateApiClientOptions {
  apiBaseUrl: string;
  serviceToken: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 10_000;

export class HttpApplyMateApiClient implements ApplyMateApiClient {
  private readonly apiBaseUrl: string;
  private readonly serviceToken: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpApplyMateApiClientOptions) {
    this.apiBaseUrl = options.apiBaseUrl.replace(/\/+$/, '');
    this.serviceToken = options.serviceToken;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const url = `${this.apiBaseUrl}${path}`;
    const response = await this.fetchImpl(url, {
      ...init,
      headers: {
        'content-type': 'application/json',
        'x-telegram-service-token': this.serviceToken,
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      let code = 'INTERNAL_ERROR';
      let message = 'Request failed.';
      try {
        const body = (await response.json()) as {
          error?: { code?: string; message?: string };
        };
        if (body.error?.code) {
          code = body.error.code;
        }
        if (body.error?.message) {
          message = body.error.message;
        }
      } catch {
        // Keep safe generic fallback message when error response is non-JSON.
      }
      throw new ApplyMateApiError(response.status, code, message);
    }

    return (await response.json()) as T;
  }

  async completeLink(code: string, telegramUserId: string): Promise<{ linked: boolean }> {
    return this.request<{ linked: boolean }>('/api/v1/internal/telegram/complete-link', {
      method: 'POST',
      body: JSON.stringify({ code, telegramUserId }),
    });
  }

  async getTask(taskId: string, telegramUserId: string): Promise<TaskSummary> {
    const qs = new URLSearchParams({ telegramUserId }).toString();
    const res = await this.request<{ task: TaskSummary }>(
      `/api/v1/internal/telegram/tasks/${encodeURIComponent(taskId)}?${qs}`,
      { method: 'GET' },
    );
    return res.task;
  }

  async pauseTask(taskId: string, telegramUserId: string): Promise<TaskSummary> {
    const res = await this.request<{ task: TaskSummary }>(
      `/api/v1/internal/telegram/tasks/${encodeURIComponent(taskId)}/pause`,
      {
        method: 'POST',
        body: JSON.stringify({ telegramUserId }),
      },
    );
    return res.task;
  }

  async resumeTask(taskId: string, telegramUserId: string): Promise<TaskSummary> {
    const res = await this.request<{ task: TaskSummary }>(
      `/api/v1/internal/telegram/tasks/${encodeURIComponent(taskId)}/resume`,
      {
        method: 'POST',
        body: JSON.stringify({ telegramUserId }),
      },
    );
    return res.task;
  }

  async cancelTask(taskId: string, telegramUserId: string): Promise<TaskSummary> {
    const res = await this.request<{ task: TaskSummary }>(
      `/api/v1/internal/telegram/tasks/${encodeURIComponent(taskId)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ telegramUserId }),
      },
    );
    return res.task;
  }
}
