import type { APIRoute } from 'astro';
import { searchCatalog, suggestSearchQuery } from '../../lib/content/present';
import { getContentRepository } from '../../lib/content/local-repository';
import { readReader } from '../../lib/reader/cookies';
import { SEARCH_TYPES, type SearchType } from '../../lib/content/types';
import { logSearchEvent } from '../../lib/search/events';

/** Live suggestion feed for the header / home search forms. Read-only, sends no state. */
const LIVE_LIMIT = 8;

export const GET: APIRoute = async ({ request, cookies }) => {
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
  // DEC-20261206-01: one row per served suggest query, keyed by search_id.
  // Zero-result suggest rows are not logged.
  const searchId = q && hits.length > 0
    ? await logSearchEvent(q, hits.length, 'suggest')
    : null;
  return Response.json(
    { q, type, count: hits.length, hits, suggestion, search_id: searchId },
    { headers: { 'cache-control': 'no-store' } },
  );
};
