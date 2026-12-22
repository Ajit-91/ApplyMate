import { randomUUID } from 'node:crypto';
import type { Logger } from '@applymate/logger';
import type { UrlGuardOptions } from '../security/url-guard.js';

export class SessionLimitError extends Error {
  constructor(message = 'Browser worker is already running its maximum active session (1).') {
    super(message);
    this.name = 'SessionLimitError';
  }
}

export interface ManagedPage {
  goto(url: string, options?: { timeoutMs?: number }): Promise<void>;
  title(): Promise<string>;
  close(): Promise<void>;
}

export interface ManagedContext {
  newPage(): Promise<ManagedPage>;
  close(): Promise<void>;
}

export interface ManagedBrowser {
  newContext(options?: { urlGuardOptions?: UrlGuardOptions }): Promise<ManagedContext>;
  close(): Promise<void>;
  onDisconnected(handler: () => void): void;
  isConnected(): boolean;
}

export interface LaunchOptions {
  headless: boolean;
  display?: string;
  executablePath?: string;
  launchTimeoutMs?: number;
}

export interface BrowserLauncher {
  launch(options: LaunchOptions): Promise<ManagedBrowser>;
}

export interface BrowserSessionManagerOptions {
  launcher: BrowserLauncher;
  logger: Logger;
  defaultHeadless?: boolean;
  sessionTimeoutMs?: number;
  idleTimeoutMs?: number;
  closeTimeoutMs?: number;
  executablePath?: string;
  remoteViewEnabled?: boolean;
  remoteViewDisplay?: string;
}

export interface ResourceMetrics {
  rssBytes: number;
  heapUsedBytes: number;
  externalBytes: number;
  peakRssBytes: number;
  activeSessions: number;
  maxConcurrentSessions: 1;
  totalSessionsStarted: number;
  totalSessionsClosed: number;
  totalSessionsFailed: number;
  uptimeSeconds: number;
}

export interface ActiveSessionSummary {
  sessionId: string;
  taskId: string;
  headless: boolean;
  startedAt: string;
  lastActivityAt: string;
  expiresAt: string;
}

export interface AcquiredBrowserSession {
  sessionId: string;
  taskId: string;
  headless: boolean;
  context: ManagedContext;
  touch: () => void;
  release: (reason?: string) => Promise<void>;
}

interface InternalActiveSession {
  sessionId: string;
  taskId: string;
  headless: boolean;
  browser: ManagedBrowser;
  context: ManagedContext;
  startedAt: Date;
  lastActivityAt: Date;
  expiresAt: Date;
  leaseTimer: NodeJS.Timeout | null;
  idleTimer: NodeJS.Timeout | null;
  closing: boolean;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class BrowserSessionManager {
  private readonly launcher: BrowserLauncher;
  private readonly logger: Logger;
  private readonly defaultHeadless: boolean;
  private readonly sessionTimeoutMs: number;
  private readonly idleTimeoutMs: number;
  private readonly closeTimeoutMs: number;
  private readonly executablePath: string | undefined;
  private readonly remoteViewEnabled: boolean;
  private readonly remoteViewDisplay: string;

  private active: InternalActiveSession | null = null;
  private acquiring = false;
  private peakRssBytes = process.memoryUsage().rss;
  private totalSessionsStarted = 0;
  private totalSessionsClosed = 0;
  private totalSessionsFailed = 0;

  constructor(options: BrowserSessionManagerOptions) {
    this.launcher = options.launcher;
    this.logger = options.logger;
    this.defaultHeadless = options.defaultHeadless ?? true;
    this.sessionTimeoutMs = options.sessionTimeoutMs ?? 180000;
    this.idleTimeoutMs = options.idleTimeoutMs ?? 60000;
    this.closeTimeoutMs = options.closeTimeoutMs ?? 5000;
    this.executablePath = options.executablePath;
    this.remoteViewEnabled = options.remoteViewEnabled ?? false;
    this.remoteViewDisplay = options.remoteViewDisplay ?? ':99';
  }

  private sampleMemory(): NodeJS.MemoryUsage {
    const usage = process.memoryUsage();
    if (usage.rss > this.peakRssBytes) {
      this.peakRssBytes = usage.rss;
    }
    return usage;
  }

  async acquire(input: {
    taskId: string;
    requireVisibleDisplay?: boolean;
    urlGuardOptions?: UrlGuardOptions;
  }): Promise<AcquiredBrowserSession> {
    if (this.active !== null || this.acquiring) {
      throw new SessionLimitError();
    }

    const useHeadless =
      input.requireVisibleDisplay && this.remoteViewEnabled ? false : this.defaultHeadless;

    this.acquiring = true;
    let browser: ManagedBrowser | null = null;
    let context: ManagedContext | null = null;
    const sessionId = randomUUID();

    try {
      const launchOptions: LaunchOptions = {
        headless: useHeadless,
        ...(useHeadless ? {} : { display: this.remoteViewDisplay }),
        ...(this.executablePath ? { executablePath: this.executablePath } : {}),
        launchTimeoutMs: 30000,
      };
      browser = await this.launcher.launch(launchOptions);
      context = await browser.newContext(
        input.urlGuardOptions ? { urlGuardOptions: input.urlGuardOptions } : undefined,
      );

      const now = new Date();
      const expiresAt = new Date(now.getTime() + this.sessionTimeoutMs);
      const internal: InternalActiveSession = {
        sessionId,
        taskId: input.taskId,
        headless: useHeadless,
        browser,
        context,
        startedAt: now,
        lastActivityAt: now,
        expiresAt,
        leaseTimer: null,
        idleTimer: null,
        closing: false,
      };

      internal.leaseTimer = setTimeout(() => {
        void this.release(sessionId, 'lease_timeout');
      }, this.sessionTimeoutMs);
      internal.leaseTimer.unref();

      this.resetIdleTimer(internal);

      browser.onDisconnected(() => {
        if (!internal.closing) {
          this.logger.warn(
            { sessionId, taskId: input.taskId, event: 'browser.disconnected' },
            'Browser process disconnected unexpectedly; clearing active session',
          );
          void this.release(sessionId, 'browser_disconnected');
        }
      });

      this.active = internal;
      this.totalSessionsStarted += 1;
      const mem = this.sampleMemory();

      this.logger.info(
        {
          sessionId,
          taskId: input.taskId,
          headless: useHeadless,
          rssBytes: mem.rss,
          event: 'browser.session_started',
        },
        'Browser session started',
      );

      return {
        sessionId,
        taskId: input.taskId,
        headless: useHeadless,
        context,
        touch: () => this.touch(sessionId),
        release: (reason = 'completed') => this.release(sessionId, reason),
      };
    } catch (error) {
      this.totalSessionsFailed += 1;
      if (context) {
        await withTimeout(context.close(), this.closeTimeoutMs, 'context.close').catch(() => {});
      }
      if (browser) {
        await withTimeout(browser.close(), this.closeTimeoutMs, 'browser.close').catch(() => {});
      }
      throw error;
    } finally {
      this.acquiring = false;
    }
  }

  touch(sessionId: string): void {
    if (!this.active || this.active.sessionId !== sessionId || this.active.closing) {
      return;
    }
    this.active.lastActivityAt = new Date();
    this.resetIdleTimer(this.active);
    this.sampleMemory();
  }

  async release(sessionId: string, reason = 'manual_release'): Promise<void> {
    const current = this.active;
    if (!current || current.sessionId !== sessionId || current.closing) {
      return;
    }

    current.closing = true;
    if (current.leaseTimer) {
      clearTimeout(current.leaseTimer);
      current.leaseTimer = null;
    }
    if (current.idleTimer) {
      clearTimeout(current.idleTimer);
      current.idleTimer = null;
    }

    try {
      await withTimeout(current.context.close(), this.closeTimeoutMs, 'context.close').catch(
        (err) => {
          this.logger.warn(
            { sessionId, reason, errorName: err instanceof Error ? err.name : 'UnknownError' },
            'Error closing browser context',
          );
        },
      );
      await withTimeout(current.browser.close(), this.closeTimeoutMs, 'browser.close').catch(
        (err) => {
          this.logger.warn(
            { sessionId, reason, errorName: err instanceof Error ? err.name : 'UnknownError' },
            'Error closing browser process',
          );
        },
      );
    } finally {
      this.active = null;
      this.totalSessionsClosed += 1;
      const mem = this.sampleMemory();
      this.logger.info(
        {
          sessionId,
          taskId: current.taskId,
          reason,
          rssBytes: mem.rss,
          event: 'browser.session_closed',
        },
        'Browser session closed',
      );
    }
  }

  async shutdown(): Promise<void> {
    if (this.active) {
      await this.release(this.active.sessionId, 'worker_shutdown');
    }
  }

  getActiveSessionSummary(): ActiveSessionSummary | null {
    if (!this.active) return null;
    return {
      sessionId: this.active.sessionId,
      taskId: this.active.taskId,
      headless: this.active.headless,
      startedAt: this.active.startedAt.toISOString(),
      lastActivityAt: this.active.lastActivityAt.toISOString(),
      expiresAt: this.active.expiresAt.toISOString(),
    };
  }

  getMetrics(): ResourceMetrics {
    const usage = this.sampleMemory();
    return {
      rssBytes: usage.rss,
      heapUsedBytes: usage.heapUsed,
      externalBytes: usage.external,
      peakRssBytes: this.peakRssBytes,
      activeSessions: this.active ? 1 : 0,
      maxConcurrentSessions: 1,
      totalSessionsStarted: this.totalSessionsStarted,
      totalSessionsClosed: this.totalSessionsClosed,
      totalSessionsFailed: this.totalSessionsFailed,
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  private resetIdleTimer(session: InternalActiveSession): void {
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
    }
    session.idleTimer = setTimeout(() => {
      void this.release(session.sessionId, 'idle_timeout');
    }, this.idleTimeoutMs);
    session.idleTimer.unref();
  }
}
