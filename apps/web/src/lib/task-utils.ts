export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) {
    return iso;
  }
  const diffSec = Math.round((nowMs - target) / 1000);
  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function formatUrlDisplay(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const trimmedPath = parsed.pathname === '/' ? '' : parsed.pathname;
    const combined = `${parsed.host}${trimmedPath}`;
    return combined.length > 72 ? `${combined.slice(0, 69)}…` : combined;
  } catch {
    return rawUrl.length > 72 ? `${rawUrl.slice(0, 69)}…` : rawUrl;
  }
}
