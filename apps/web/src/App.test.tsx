import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SavedJobSummary } from '@applymate/shared-types';
import { App } from './App';
import { TelegramLinkCard } from './components/TelegramLinkCard';
import { RouterProvider } from './lib/router';
import { DashboardPage } from './pages/DashboardPage';

const sampleNow = '2026-12-26T12:00:00.000Z';

function sampleJob(overrides: Partial<SavedJobSummary> = {}): SavedJobSummary {
  return {
    jobId: '507f1f77bcf86cd799439011',
    applicationUrl: 'https://careers.acme.example/jobs/1',
    source: 'web',
    status: 'SAVED',
    selectedResumeId: null,
    notes: null,
    jobAnalysis: {
      companyName: 'Acme Corp',
      roleTitle: 'Backend Engineer',
      companySize: '400 employees',
      fundingAndOutlook: 'Series B',
      reviewsAndRatings: '4.1/5 Glassdoor',
      onlinePresenceAndTrust: 'Verified LinkedIn & site',
      companyOverviewAndGoals: 'Cloud observability platform',
      recommendation: 'Strong Apply',
      score: 8.4,
      sources: [{ title: 'Glassdoor', url: 'https://glassdoor.example/acme' }],
      groundedWithSearch: true,
      provider: 'groq',
      model: 'llama-3.3-70b-versatile',
      analyzedAt: sampleNow,
    },
    appliedAt: null,
    createdAt: sampleNow,
    updatedAt: sampleNow,
    ...overrides,
  };
}

describe('ApplyMate web views', () => {
  it('renders the landing page with auth CTAs, GitHub extension link, and no technical jargon or OAuth buttons', () => {
    const html = renderToStaticMarkup(<App initialPath="/" skipInitialAuthFetch />);
    expect(html).toContain('ApplyMate');
    expect(html).toContain('Create free account');
    expect(html).toContain('Sign in with email');
    expect(html).toContain('https://github.com/Ajit-91/ApplyMate/releases/latest');
    expect(html).toContain('Download from GitHub');
    expect(html).not.toContain('Google');
    expect(html).not.toContain('JWT');
    expect(html).not.toContain('CSRF');
    expect(html).not.toContain('bcrypt');
    expect(html).not.toContain('HttpOnly');
    expect(html).not.toContain('Phase 1');
  });

  it('renders the email/password login page', () => {
    const html = renderToStaticMarkup(<App initialPath="/login" skipInitialAuthFetch />);
    expect(html).toContain('Sign in');
    expect(html).toContain('login-email');
    expect(html).toContain('login-password');
    expect(html).not.toContain('Google');
  });

  it('renders the email/password registration page with password rule hint', () => {
    const html = renderToStaticMarkup(<App initialPath="/register" skipInitialAuthFetch />);
    expect(html).toContain('Create account');
    expect(html).toContain('register-name');
    expect(html).toContain('register-email');
    expect(html).toContain('register-password');
    expect(html).toContain('12 characters');
    expect(html).not.toContain('Google');
  });

  it('renders the Saved Jobs Dashboard empty state and Telegram linking card', () => {
    const html = renderToStaticMarkup(
      <RouterProvider initialPath="/dashboard">
        <DashboardPage
          initialSavedJobs={[]}
          initialTelegramStatus={{ linked: false, linkedAt: null }}
          skipInitialFetch
        />
      </RouterProvider>,
    );
    expect(html).toContain('Saved Jobs');
    expect(html).toContain('Analyze a Job URL');
    expect(html).toContain('No saved jobs yet');
    expect(html).toContain('Telegram Connection');
    expect(html).toContain('Generate link code');
    expect(html).not.toContain('Legacy Automation Tasks');
  });

  it('renders populated Saved Jobs with company, score pill, and status badge', () => {
    const html = renderToStaticMarkup(
      <RouterProvider initialPath="/dashboard">
        <DashboardPage
          initialSavedJobs={[
            sampleJob(),
            sampleJob({
              jobId: '507f1f77bcf86cd799439012',
              status: 'APPLIED',
              source: 'extension',
            }),
          ]}
          initialTelegramStatus={{ linked: true, linkedAt: sampleNow }}
          skipInitialFetch
        />
      </RouterProvider>,
    );
    expect(html).toContain('Acme Corp');
    expect(html).toContain('8.4/10');
    expect(html).toContain('Applied');
    expect(html).toContain('Connected');
    expect(html).toContain('Unlink Telegram');
  });

  it('renders TelegramLinkCard unlinked and linked states', () => {
    const unlinked = renderToStaticMarkup(
      <TelegramLinkCard initialStatus={{ linked: false, linkedAt: null }} skipInitialFetch />,
    );
    expect(unlinked).toContain('Not linked');
    expect(unlinked).toContain('Generate link code');

    const linked = renderToStaticMarkup(
      <TelegramLinkCard initialStatus={{ linked: true, linkedAt: sampleNow }} skipInitialFetch />,
    );
    expect(linked).toContain('Connected');
    expect(linked).toContain('Unlink Telegram');
  });
});
