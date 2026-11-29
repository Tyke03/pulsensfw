import type { APIRoute } from 'astro';
import { searchCatalog } from '../../lib/content/present';
import { getContentRepository } from '../../lib/content/local-repository';
import { readReader } from '../../lib/reader/cookies';
import { SEARCH_TYPES, type SearchType } from '../../lib/content/types';
import { supabaseAdmin, supabaseConfigured } from '../../lib/auth/supabase';
import { runtimeEnv } from '../../lib/env';

/** Live suggestion feed for the header / home search forms. Read-only, sends no state. */
const LIVE_LIMIT = 8;

/**
 * Search-events log (search-weekly, Search Engineer lane): one row per served
 * query lands in Supabase `search_events` (migration 0010, service-role only).
 * Best-effort and fail-open — a logging failure never breaks the search
 * response. Empty queries (the initial suggestion fetch, nothing typed yet)
 * are not logged. The optional WAIT-until hook keeps the write off the
 * response's critical path; without it the write is awaited inside its own
 * try/catch.
 */
async function logSearchEvent(
  q: string,
  resultsShown: number,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<void> {
  const write = (async () => {
    try {
      if (!supabaseConfigured() || !runtimeEnv('SUPABASE_SERVICE_ROLE_KEY')) return;
      const buildId = runtimeEnv('SEARCH_INDEX_BUILD') ?? null;
      const { error } = await supabaseAdmin()
        .from('search_events')
        .insert({ query: q, results_shown: resultsShown, build_id: buildId });
      if (error) console.warn('search_events insert failed:', error.message);
    } catch (e) {
      console.warn('search_events insert failed:', e instanceof Error ? e.message : e);
    }
  })();
  if (waitUntil) {
    waitUntil(write);
    return;
  }
  await write;
}

export const GET: APIRoute = async ({ request, cookies, locals }) => {
  const url = new URL(request.url);
  const secure = url.protocol === 'https:';
  const reader = readReader(cookies, secure);
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 96);
  const requested = url.searchParams.get('type') ?? 'all';
  const type: SearchType = (SEARCH_TYPES as readonly string[]).includes(requested) ? requested as SearchType : 'all';
  const repo = getContentRepository();
  const hits = !q && type === 'all'
    ? []
    : searchCatalog(await repo.listArticles(), await repo.listCatalog(), q, type, reader).slice(0, LIVE_LIMIT);
  if (q) {
    const waitUntil = (locals as {
      runtime?: { ctx?: { waitUntil?: (p: Promise<unknown>) => void } };
    }).runtime?.ctx?.waitUntil;
    const logged = logSearchEvent(q, hits.length, waitUntil);
    if (!waitUntil) await logged;
  }
  return Response.json(
    { q, type, count: hits.length, hits },
    { headers: { 'cache-control': 'no-store' } },
  );
};
