import { describe, expect, it } from 'vitest';
import { formatRelativeTime, formatUrlDisplay } from './task-utils';

describe('display utilities', () => {
  it('formats and truncates URLs safely', () => {
    expect(formatUrlDisplay('https://careers.example.com/jobs/123')).toBe(
      'careers.example.com/jobs/123',
    );
    expect(formatUrlDisplay(`https://example.com/${'a'.repeat(100)}`)).toHaveLength(70);
    expect(formatUrlDisplay('not-a-url')).toBe('not-a-url');
  });

  it('formats relative timestamps concisely', () => {
    const now = Date.parse('2026-12-26T12:00:00.000Z');
    expect(formatRelativeTime('2026-12-26T11:59:58.000Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-12-26T11:55:00.000Z', now)).toBe('5m ago');
    expect(formatRelativeTime('2026-12-26T10:00:00.000Z', now)).toBe('2h ago');
  });
});
