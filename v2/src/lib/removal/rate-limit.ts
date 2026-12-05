/**
 * Minimal abuse control for the content-removal intake: fixed-window
 * per-key (hashed IP) limiter kept in module memory. Best effort on
 * Cloudflare Workers (per isolate); the durable backstop is Turnstile when
 * configured plus Supabase-side row limits. No plaintext IP is stored —
 * callers pass a hash.
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_WINDOW = 5;

const hits = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
  const entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  entry.count += 1;
  if (entry.count > MAX_PER_WINDOW) {
    return { allowed: false, retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

/** Periodic sweep so long-lived isolates do not grow the map unbounded. */
export function sweep(now = Date.now()): void {
  for (const [key, entry] of hits) {
    if (entry.resetAt <= now) hits.delete(key);
  }
}

export function resetRateLimiter(): void {
  hits.clear();
}
