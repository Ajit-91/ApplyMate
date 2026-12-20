import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('ApplyMate web Phase 1 views', () => {
  it('renders the landing page with auth CTAs and no OAuth buttons', () => {
    const html = renderToStaticMarkup(<App initialPath="/" skipInitialAuthFetch />);
    expect(html).toContain('ApplyMate');
    expect(html).toContain('Create free account');
    expect(html).toContain('Sign in with email');
    expect(html).not.toContain('Google');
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
});
