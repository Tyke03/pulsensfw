import type { APIRoute } from 'astro';
import { SEARCH_ID_PATTERN, logSearchClick } from '../../../lib/search/events';

/**
 * Click capture for search results (DEC-20261206-01). POST only, no cookies, no
 * identifiers from the client except the opaque server-issued search_id, the
 * clicked href slug and the rank the client rendered. The row is updated once
 * (clicked_slug is null), so retries and duplicate beacons are harmless.
 * Always 204 - a logging write must never surface an error to the reader.
 */
const SLUG_PATTERN = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

function noContent(): Response {
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}

export const POST: APIRoute = async ({ request }) => {
  try {
    const origin = request.headers.get('origin');
    if (origin) {
      const expected = new URL(request.url).origin;
      if (origin !== expected) return new Response(null, { status: 403 });
    }
    const raw = await request.text();
    if (!raw || raw.length > 1024) return noContent();
    const body = JSON.parse(raw) as { search_id?: unknown; slug?: unknown; rank?: unknown };
    const searchId = typeof body.search_id === 'string' ? body.search_id.trim() : '';
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    const rank = Number(body.rank);
    if (!SEARCH_ID_PATTERN.test(searchId)) return noContent();
    if (!SLUG_PATTERN.test(slug) || slug.length > 96) return noContent();
    if (!Number.isInteger(rank) || rank < 1 || rank > 100) return noContent();
    await logSearchClick(searchId, slug, rank);
  } catch {
    // fail open: malformed body, missing env, network - the reader sees nothing.
  }
  return noContent();
};
