import type { APIRoute } from 'astro';
import { searchCatalog, suggestSearchQuery } from '../../lib/content/present';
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
 * Awaited inline (verified live: the background waitUntil path silently
 * dropped the write), fail-open — a logging failure never breaks the search
 * response, and the Supabase env simply being unset skips the write so local
 * dev keeps working. Empty queries (the initial suggestion fetch, nothing
 * typed yet) are not logged.
 */
async function logSearchEvent(q: string, resultsShown: number): Promise<void> {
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
}

export const GET: APIRoute = async ({ request, cookies, locals }) => {
  const url = new URL(request.url);
  const secure = url.protocol === 'https:';
  const reader = readReader(cookies, secure);
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 96);
  const requested = url.searchParams.get('type') ?? 'all';
  const type: SearchType = (SEARCH_TYPES as readonly string[]).includes(requested) ? requested as SearchType : 'all';
  const repo = getContentRepository();
  const articles = await repo.listArticles();
  const catalog = await repo.listCatalog();
  // R1: the prefix tier is opt-in and only the header feed asks for it.
  const suggest = url.searchParams.get('suggest') === '1';
  const hits = !q && type === 'all'
    ? []
    : searchCatalog(articles, catalog, q, type, reader, { suggest }).slice(0, LIVE_LIMIT);
  // R2: advisory only, capped at one, and only when the query returned nothing.
  const correction = hits.length === 0 && q.length >= 4 ? suggestSearchQuery(catalog, q) : null;
  const alt = correction ? searchCatalog(articles, catalog, correction, type, reader).slice(0, LIVE_LIMIT) : [];
  const suggestion = correction && alt.length > 0 ? { query: correction, count: alt.length, hits: alt } : null;
  if (q) {
    await logSearchEvent(q, hits.length);
  }
  return Response.json(
    { q, type, count: hits.length, hits, suggestion },
    { headers: { 'cache-control': 'no-store' } },
  );
};
