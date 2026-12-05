/**
 * Cloudflare Turnstile server verification (optional).
 *
 * Configured via TURNSTILE_SECRET_KEY. When the key (or the submitted
 * token) is absent the verification is skipped gracefully — the MVP runs
 * without Turnstile in dev; production sets the secret via
 * `wrangler secret put` and the page renders the widget only when
 * PUBLIC_TURNSTILE_SITE_KEY is present.
 *
 * `fetchImpl` is injectable for tests.
 */

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

type TurnstileResponse = { success?: boolean; 'error-codes'?: string[] };

export type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

export async function verifyTurnstile(
  secret: string,
  token: string,
  remoteIp: string | null,
  fetchImpl: FetchImpl = fetch,
): Promise<{ ok: boolean; reason: string | null }> {
  if (!secret) return { ok: true, reason: null };
  if (!token) return { ok: false, reason: 'missing-token' };
  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);
  try {
    const res = await fetchImpl(VERIFY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) return { ok: false, reason: `siteverify-http-${res.status}` };
    const data = (await res.json()) as TurnstileResponse;
    if (data.success) return { ok: true, reason: null };
    return { ok: false, reason: (data['error-codes'] ?? ['unknown'])[0] ?? 'unknown' };
  } catch (error) {
    return { ok: false, reason: `siteverify-failed:${String(error).slice(0, 80)}` };
  }
}
