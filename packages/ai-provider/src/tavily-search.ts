import type { JobAnalysisSource } from '@applymate/shared-types';
import type { FetchLike } from './gemini-provider.js';
import type { JobAnalysisRequestInput } from './job-analyzer.js';

export interface WebSearchSnippet {
  title: string;
  url: string;
  content: string;
  kind: 'company' | 'platform';
}

export interface JobWebContext {
  companyHint: string;
  snippets: WebSearchSnippet[];
  sources: JobAnalysisSource[];
  companySourcesFound: boolean;
  searchProvider: string;
}

export interface InterviewSearchInput {
  companyName: string;
  roleTitle: string;
  applicationUrl: string;
}

export interface InterviewWebContext {
  companyName: string;
  snippets: WebSearchSnippet[];
  sources: JobAnalysisSource[];
  companySourcesFound: boolean;
  searchProvider: string;
}

export interface SalarySearchInput {
  companyName: string;
  roleTitle: string;
  locationHint?: string;
}

export interface SalaryWebContext {
  companyName: string;
  snippets: WebSearchSnippet[];
  sources: JobAnalysisSource[];
  companySourcesFound: boolean;
  searchProvider: string;
}

export interface WebSearchClient {
  searchCompanyForJob(input: JobAnalysisRequestInput): Promise<JobWebContext>;
  searchInterviewReportsForJob?(input: InterviewSearchInput): Promise<InterviewWebContext>;
  searchSalaryDataForJob?(input: SalarySearchInput): Promise<SalaryWebContext>;
}

export interface TavilySearchOptions {
  apiKey: string;
  timeoutMs?: number;
  fetchFn?: FetchLike;
}

interface TavilyApiResponse {
  results?: Array<{
    title?: string;
    url?: string;
    content?: string;
  }>;
}

const JOB_BOARD_NAME_PATTERN =
  /\b(frontrunner|jobs?\s*frontrunner|naukri|indeed|linkedin|glassdoor|wellfound|angellist|internshala|cutshort|instahyre|foundit|monster|ziprecruiter|hirist|dice|reed|careerbuilder|simplyhired|jobs?|careers?|hiring|boards?|portal|recruitment|talent)\b/i;

const GENERIC_ATS_HOSTS = new Set([
  'boards.greenhouse.io',
  'job-boards.greenhouse.io',
  'jobs.lever.co',
  'jobs.ashbyhq.com',
  'www.linkedin.com',
  'linkedin.com',
  'in.indeed.com',
  'www.indeed.com',
  'www.naukri.com',
  'www.glassdoor.com',
  'www.glassdoor.co.in',
  'www.wellfound.com',
  'wellfound.com',
  'apply.workable.com',
  'jobsfrontrunner.com',
  'www.jobsfrontrunner.com',
  'www.instahyre.com',
  'cutshort.io',
  'www.cutshort.io',
  'www.foundit.in',
  'internshala.com',
  'www.internshala.com',
]);

const ROLE_STOPWORDS = new Set([
  'node',
  'nodejs',
  'js',
  'react',
  'reactjs',
  'next',
  'nextjs',
  'backend',
  'frontend',
  'fullstack',
  'full',
  'stack',
  'software',
  'engineer',
  'developer',
  'senior',
  'junior',
  'lead',
  'staff',
  'principal',
  'intern',
  'internship',
  'sde',
  'swe',
  'devops',
  'data',
  'analyst',
  'manager',
  'product',
  'designer',
  'qa',
  'test',
  'python',
  'java',
  'golang',
  'go',
  'rust',
  'ruby',
  'remote',
  'hybrid',
  'india',
  'delhi',
  'bangalore',
  'bengaluru',
  'mumbai',
  'hyderabad',
  'pune',
  'gurugram',
  'noida',
  'job',
  'jobs',
]);

function isLikelyJobBoardHost(host: string): boolean {
  const clean = host.toLowerCase().replace(/^www\./, '');
  if (GENERIC_ATS_HOSTS.has(clean) || GENERIC_ATS_HOSTS.has(`www.${clean}`)) {
    return true;
  }
  return /^(jobs|careers|apply|hire|talent)\b|jobs\./i.test(clean);
}

function isLikelyJobBoardName(name: string): boolean {
  return JOB_BOARD_NAME_PATTERN.test(name.trim());
}

function extractLeadingCompanyFromSlug(slug: string): string | undefined {
  const parts = slug
    .toLowerCase()
    .split(/[-_]+/)
    .filter((p) => (p.length > 0 && !/^[a-z0-9]{5,}$/.test(p) ? true : /^[a-z]+$/.test(p)));
  const companyWords: string[] = [];
  for (const part of parts) {
    if (ROLE_STOPWORDS.has(part) || /^[ivx]+$/i.test(part) || /^\d+$/.test(part)) {
      break;
    }
    companyWords.push(part);
    if (companyWords.length >= 2) break;
  }
  if (companyWords.length === 0) return undefined;
  return companyWords.join(' ');
}

export function inferCompanySearchHint(input: JobAnalysisRequestInput): string {
  // 1. Structured JSON-LD JobPosting.hiringOrganization.name is the most trustworthy source.
  const hiringCompany = input.pageMetadata?.hiringCompany?.trim();
  if (hiringCompany && hiringCompany.length >= 2 && hiringCompany.length <= 80) {
    return hiringCompany;
  }

  // 2. Parse explicit "Role at Company" or "Company - Role" patterns from title, skipping portals.
  const title = input.pageMetadata?.title?.trim();
  if (title) {
    const atMatch = title.match(/\bat\s+([^|\-—–()]{2,50})/i);
    if (atMatch?.[1]) {
      const candidate = atMatch[1].trim();
      if (!isLikelyJobBoardName(candidate)) {
        return candidate;
      }
    }
    const parts = title
      .split(/\s+[|\-—–]\s+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 2 && p.length <= 60 && !isLikelyJobBoardName(p));
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const candidate = parts[i];
      if (!candidate) continue;
      const words = candidate.toLowerCase().split(/\s+/);
      const allRoleWords = words.every((w) => ROLE_STOPWORDS.has(w.replace(/[^a-z]/g, '')));
      if (!allRoleWords) {
        return candidate;
      }
    }
  }

  // 3. Use og:site_name ONLY when it does not look like a job board / aggregator.
  const siteName = input.pageMetadata?.siteName?.trim();
  if (
    siteName &&
    siteName.length >= 2 &&
    siteName.length <= 80 &&
    !isLikelyJobBoardName(siteName)
  ) {
    return siteName;
  }

  // 4. Inspect URL path/subdomain.
  try {
    const parsed = new URL(input.applicationUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const segments = parsed.pathname.split('/').filter(Boolean);

    if (GENERIC_ATS_HOSTS.has(host) || isLikelyJobBoardHost(host)) {
      // e.g. boards.greenhouse.io/stripe/jobs/123 -> stripe
      if (
        segments[0] &&
        segments[0] !== 'jobs' &&
        segments[0] !== 'job' &&
        segments[0].length >= 2
      ) {
        return segments[0].replace(/[-_]+/g, ' ');
      }
      // e.g. jobsfrontrunner.com/jobs/altraize-node-js-developer-1nq2u -> altraize
      if ((segments[0] === 'jobs' || segments[0] === 'job') && segments[1]) {
        const fromSlug = extractLeadingCompanyFromSlug(segments[1]);
        if (fromSlug) return fromSlug;
      }
    }

    const labels = host.split('.');
    // e.g. citymall.freshteam.com -> citymall; careers.acme.com -> acme
    const meaningful = labels.find(
      (lbl) =>
        lbl.length >= 2 &&
        ![
          'careers',
          'career',
          'jobs',
          'job',
          'apply',
          'hire',
          'talent',
          'work',
          'freshteam',
          'greenhouse',
          'lever',
          'ashbyhq',
          'workday',
          'myworkdayjobs',
          'smartrecruiters',
          'bamboohr',
          'com',
          'in',
          'io',
          'co',
          'org',
          'net',
          'ai',
        ].includes(lbl),
    );
    if (meaningful) {
      return meaningful.replace(/[-_]+/g, ' ');
    }
  } catch {
    // ignore invalid URL
  }

  return input.applicationUrl.slice(0, 120);
}

function matchesCompanyTokens(text: string, companyHint: string): boolean {
  const hay = text.toLowerCase();
  const tokens = companyHint
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  if (tokens.length === 0) {
    return hay.includes(companyHint.toLowerCase().trim());
  }
  return tokens.every((tok) => hay.includes(tok));
}

function isPlatformSource(
  url: string,
  title: string,
  applicationUrl: string,
  siteName?: string,
): boolean {
  try {
    const srcHost = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    const appHost = new URL(applicationUrl).hostname.toLowerCase().replace(/^www\./, '');
    if (srcHost === appHost && isLikelyJobBoardHost(appHost)) {
      return true;
    }
    if (
      siteName &&
      isLikelyJobBoardName(siteName) &&
      title.toLowerCase().includes(siteName.toLowerCase().split(/\s+/)[0] ?? '')
    ) {
      return true;
    }
  } catch {
    // ignore malformed URL
  }
  return false;
}

export class TavilySearchClient implements WebSearchClient {
  public readonly name = 'tavily';
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: FetchLike;

  constructor(options: TavilySearchOptions) {
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.fetchFn = options.fetchFn ?? ((url, init) => globalThis.fetch(url, init));
  }

  private async runQuery(
    query: string,
    maxResults = 5,
  ): Promise<Array<Omit<WebSearchSnippet, 'kind'>>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();

    try {
      const response = await this.fetchFn('https://api.tavily.com/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          query,
          search_depth: 'basic',
          max_results: maxResults,
          include_answer: false,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return [];
      }

      const data = (await response.json()) as TavilyApiResponse;
      if (!Array.isArray(data.results)) {
        return [];
      }

      const out: Array<Omit<WebSearchSnippet, 'kind'>> = [];
      for (const item of data.results) {
        const url = item.url?.trim();
        if (!url || (!url.startsWith('https://') && !url.startsWith('http://'))) {
          continue;
        }
        const title = (item.title?.trim() || new URL(url).hostname).slice(0, 200);
        const content = (item.content?.trim() ?? '').replace(/\s+/g, ' ').slice(0, 400);
        out.push({ title, url: url.slice(0, 2000), content });
      }
      return out;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  async searchCompanyForJob(input: JobAnalysisRequestInput): Promise<JobWebContext> {
    const companyHint = inferCompanySearchHint(input);
    const [linkedinResults, overviewResults, reviewResults] = await Promise.all([
      this.runQuery(`"${companyHint}" site:linkedin.com/company`, 4),
      this.runQuery(`"${companyHint}" company size funding overview mission`, 5),
      this.runQuery(`"${companyHint}" employee reviews rating AmbitionBox Glassdoor`, 4),
    ]);

    const seen = new Set<string>();
    const companyItems: WebSearchSnippet[] = [];
    const platformItems: WebSearchSnippet[] = [];

    for (const item of [...linkedinResults, ...overviewResults, ...reviewResults]) {
      if (seen.has(item.url)) {
        continue;
      }
      seen.add(item.url);

      // Match against title + URL only so unrelated pages mentioning the company
      // in a LinkedIn "Similar pages" / footer snippet aren't misclassified as company sources.
      const primaryIdentityText = `${item.title} ${item.url}`;
      const isCompanyMatch = matchesCompanyTokens(primaryIdentityText, companyHint);
      if (isCompanyMatch) {
        companyItems.push({ ...item, kind: 'company' });
      } else if (
        isPlatformSource(item.url, item.title, input.applicationUrl, input.pageMetadata?.siteName)
      ) {
        platformItems.push({ ...item, kind: 'platform' });
      }
    }

    // Prioritize independent company sources (LinkedIn, site, reviews) first; cap platform refs at 2.
    const merged = [...companyItems.slice(0, 7), ...platformItems.slice(0, 2)].slice(0, 8);
    const snippets = merged;
    const sources: JobAnalysisSource[] = merged.map((s) => ({
      title: s.title,
      url: s.url,
      kind: s.kind,
    }));

    return {
      companyHint,
      snippets,
      sources,
      companySourcesFound: companyItems.length > 0,
      searchProvider: this.name,
    };
  }

  async searchInterviewReportsForJob(input: InterviewSearchInput): Promise<InterviewWebContext> {
    const companyName = input.companyName.trim().slice(0, 120);
    const roleTitle = input.roleTitle.trim().slice(0, 120);

    const [roleInterviewResults, generalInterviewResults] = await Promise.all([
      this.runQuery(`"${companyName}" "${roleTitle}" interview questions experience glassdoor`, 5),
      this.runQuery(`"${companyName}" interview experience leetcode ambitionbox`, 5),
    ]);

    const seen = new Set<string>();
    const companyItems: WebSearchSnippet[] = [];
    const otherItems: WebSearchSnippet[] = [];

    for (const item of [...roleInterviewResults, ...generalInterviewResults]) {
      if (seen.has(item.url)) {
        continue;
      }
      seen.add(item.url);

      const primaryIdentityText = `${item.title} ${item.url}`;
      if (matchesCompanyTokens(primaryIdentityText, companyName)) {
        companyItems.push({ ...item, kind: 'company' });
      } else {
        otherItems.push({ ...item, kind: 'platform' });
      }
    }

    const merged = [...companyItems.slice(0, 7), ...otherItems.slice(0, 1)].slice(0, 8);
    const sources: JobAnalysisSource[] = merged.map((s) => ({
      title: s.title,
      url: s.url,
      kind: s.kind,
    }));

    return {
      companyName,
      snippets: merged,
      sources,
      companySourcesFound: companyItems.length > 0,
      searchProvider: this.name,
    };
  }

  async searchSalaryDataForJob(input: SalarySearchInput): Promise<SalaryWebContext> {
    const companyName = input.companyName.trim().slice(0, 120);
    const roleTitle = input.roleTitle.trim().slice(0, 120);
    const loc = input.locationHint?.trim().slice(0, 80);
    const locSuffix = loc ? ` ${loc}` : '';

    const [levelsResults, reviewSiteResults] = await Promise.all([
      this.runQuery(
        `"${companyName}" "${roleTitle}"${locSuffix} salary levels.fyi ambitionbox glassdoor`,
        5,
      ),
      this.runQuery(
        `"${companyName}" "${roleTitle}"${locSuffix} compensation base bonus equity`,
        5,
      ),
    ]);

    const seen = new Set<string>();
    const companyItems: WebSearchSnippet[] = [];
    const otherItems: WebSearchSnippet[] = [];

    for (const item of [...levelsResults, ...reviewSiteResults]) {
      if (seen.has(item.url)) {
        continue;
      }
      seen.add(item.url);

      const primaryIdentityText = `${item.title} ${item.url}`;
      if (matchesCompanyTokens(primaryIdentityText, companyName)) {
        companyItems.push({ ...item, kind: 'company' });
      } else {
        otherItems.push({ ...item, kind: 'platform' });
      }
    }

    const merged = [...companyItems.slice(0, 7), ...otherItems.slice(0, 1)].slice(0, 8);
    const sources: JobAnalysisSource[] = merged.map((s) => ({
      title: s.title,
      url: s.url,
      kind: s.kind,
    }));

    return {
      companyName,
      snippets: merged,
      sources,
      companySourcesFound: companyItems.length > 0,
      searchProvider: this.name,
    };
  }
}
