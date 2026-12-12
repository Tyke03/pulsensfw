import type { APIRoute } from 'astro';
import { isSameOrigin } from '../../lib/http/same-origin';
import { profileTablesConfigured, supabaseAdmin } from '../../lib/auth/supabase';
import { parseRemovalRequest, toRow } from '../../lib/removal/schema';
import { newTicketId } from '../../lib/removal/ticket';
import { rateLimit } from '../../lib/removal/rate-limit';
import { verifyTurnstile } from '../../lib/removal/turnstile';
import { runtimeEnv } from '../../lib/env';

/**
 * Content-removal intake (Priority 1 MVP).
 *
 * Same-origin + strict per-track validation + optional Turnstile (graceful
 * skip when TURNSTILE_SECRET_KEY is unset) + best-effort per-IP rate limit.
 * Inserts through the service-role client into content_removal_requests
 * (RLS closed; 0011). Returns the ticket id + UTC timestamp on screen via
 * redirect — no outbound email. When Supabase is unconfigured (local dev)
 * the request falls back to the direct email contacts on the page.
 */

const MAX_FIELD_BYTES = 100_000;

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest).slice(0, 16))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export const POST: APIRoute = async ({ request, redirect }) => {
  if (!isSameOrigin(request)) return new Response('Forbidden', { status: 403 });

  const form = await request.formData();
  const fields: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value !== 'string') continue;
    fields[key] = value.length > MAX_FIELD_BYTES ? value.slice(0, MAX_FIELD_BYTES) : value;
  }
  const track = (fields.track ?? '').trim();
  const back = (notice: string) => redirect(`/content-removal?notice=${notice}&track=${encodeURIComponent(track)}`, 303);

  const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
  const ipHash = ip ? await sha256Hex(ip) : null;
  if (ipHash) {
    const limit = rateLimit(ipHash);
    if (!limit.allowed) return back('removal-rate-limited');
  }

  const parsed = parseRemovalRequest(fields);
  if (!parsed.ok) {
    return redirect(`/content-removal?notice=removal-invalid&why=${encodeURIComponent(parsed.error)}&track=${encodeURIComponent(track)}`, 303);
  }

  const turnstile = await verifyTurnstile(
    String(runtimeEnv('TURNSTILE_SECRET_KEY') ?? ''),
    fields['cf-turnstile-response'] ?? '',
    ip,
  );
  if (!turnstile.ok) return back('removal-captcha');

  if (!profileTablesConfigured()) return back('removal-unconfigured');

  const ticketId = newTicketId();
  const row = toRow(parsed.value, ticketId);
  const { error } = await supabaseAdmin()
    .from('content_removal_requests')
    .insert({ ...row, ip_hash: ipHash });
  if (error) return back('removal-unconfigured');

  const submittedAt = new Date().toISOString();
  return redirect(`/content-removal?submitted=${encodeURIComponent(ticketId)}&at=${encodeURIComponent(submittedAt)}`, 303);
};
