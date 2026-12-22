import type { Browser, BrowserContext, Page } from 'playwright';
import { validateNavigationUrl, type UrlGuardOptions } from '../security/url-guard.js';
import type {
  BrowserLauncher,
  LaunchOptions,
  ManagedBrowser,
  ManagedContext,
  ManagedPage,
} from './session-manager.js';

export const ORACLE_1GB_CHROMIUM_ARGS: readonly string[] = [
  '--disable-dev-shm-usage',
  '--disable-gpu',
  '--disable-extensions',
  '--disable-background-networking',
  '--disable-sync',
  '--no-first-run',
  '--no-default-browser-check',
  '--mute-audio',
];

function wrapPage(page: Page): ManagedPage {
  return {
    async goto(url: string, options?: { timeoutMs?: number }): Promise<void> {
      await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: options?.timeoutMs ?? 30000,
      });
    },
    async title(): Promise<string> {
      return page.title();
    },
    async close(): Promise<void> {
      if (!page.isClosed()) {
        await page.close();
      }
    },
  };
}

function wrapContext(context: BrowserContext, urlGuardOptions?: UrlGuardOptions): ManagedContext {
  return {
    async newPage(): Promise<ManagedPage> {
      const page = await context.newPage();
      // Revalidate every request and redirect through the SSRF guard.
      await page.route('**/*', async (route) => {
        const requestUrl = route.request().url();
        if (requestUrl === 'about:blank' || requestUrl.startsWith('data:text/html')) {
          await route.continue();
          return;
        }
        try {
          await validateNavigationUrl(requestUrl, urlGuardOptions);
          await route.continue();
        } catch {
          await route.abort('blockedbyclient');
        }
      });
      return wrapPage(page);
    },
    async close(): Promise<void> {
      await context.close();
    },
  };
}

function wrapBrowser(browser: Browser): ManagedBrowser {
  return {
    async newContext(options?: { urlGuardOptions?: UrlGuardOptions }): Promise<ManagedContext> {
      const context = await browser.newContext({
        ignoreHTTPSErrors: false,
        acceptDownloads: false,
        serviceWorkers: 'block',
        viewport: { width: 1280, height: 800 },
      });
      return wrapContext(context, options?.urlGuardOptions);
    },
    async close(): Promise<void> {
      if (browser.isConnected()) {
        await browser.close();
      }
    },
    onDisconnected(handler: () => void): void {
      browser.on('disconnected', handler);
    },
    isConnected(): boolean {
      return browser.isConnected();
    },
  };
}

export function getChromiumArgs(platform: NodeJS.Platform = process.platform): string[] {
  if (platform === 'win32') {
    // Windows does not use Linux /dev/shm.
    return ORACLE_1GB_CHROMIUM_ARGS.filter((arg) => arg !== '--disable-dev-shm-usage');
  }
  return [...ORACLE_1GB_CHROMIUM_ARGS];
}

export class PlaywrightBrowserLauncher implements BrowserLauncher {
  async launch(options: LaunchOptions): Promise<ManagedBrowser> {
    const { chromium } = await import('playwright');

    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined) {
        env[key] = value;
      }
    }
    // Only set DISPLAY on non-Windows platforms (e.g., Xvfb on Oracle Linux).
    // On Windows desktop dev, Chromium opens natively without DISPLAY/Xvfb.
    if (process.platform !== 'win32' && !options.headless && options.display) {
      env.DISPLAY = options.display;
    }

    const browser = await chromium.launch({
      headless: options.headless,
      timeout: options.launchTimeoutMs ?? 30000,
      args: getChromiumArgs(),
      env,
      ...(options.executablePath ? { executablePath: options.executablePath } : {}),
    });

    return wrapBrowser(browser);
  }
}
