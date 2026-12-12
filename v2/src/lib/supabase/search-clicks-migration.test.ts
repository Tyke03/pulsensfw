import assert from 'node:assert/strict';
import { describe, it, before } from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

/**
 * SQL integration test for 0012_search_events_clicks.sql (DEC-20261206-01):
 * click/rank columns, the unique search_id, surface validation, the
 * retention purge with daily aggregates, and the service-role-only posture.
 * Real SQL against in-process Postgres (pglite); local only.
 */
const here = dirname(fileURLToPath(import.meta.url));
const pglite = new PGlite();
const NOW = '2026-12-10T00:00:00Z';

async function rowsOf(statement: string, params?: unknown[]): Promise<Array<Record<string, any>>> {
  const result = await pglite.query(statement, params as never);
  return ((result as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? []) as Array<Record<string, any>>;
}

async function asRole<T>(role: string, fn: () => Promise<{ rows?: T[] } | void>): Promise<T[] | null> {
  await pglite.query('BEGIN');
  await pglite.query(`SET LOCAL ROLE ${role}`);
  try {
    const result = await fn();
    if (result && typeof result === 'object' && 'rows' in (result as Record<string, unknown>)) {
      return ((result as { rows?: T[] }).rows ?? []) as T[];
    }
    return null;
  } finally {
    await pglite.query('ROLLBACK');
  }
}

const migration = (file: string) =>
  readFileSync(join(here, '..', '..', '..', 'supabase', 'migrations', file), 'utf8');

before(async () => {
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await pglite.exec(`DO $do$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${role}') THEN
        CREATE ROLE ${role} NOLOGIN;
      END IF;
    END $do$;`);
  }
  // Supabase default privileges: new public tables get client grants before
  // migrations run; RLS plus the migration's revokes are the isolation line.
  await pglite.exec('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated;');
  await pglite.exec(migration('0010_search_events.sql'));
  // A pre-existing row must survive the additive ALTER and receive a search_id.
  await rowsOf("INSERT INTO public.search_events (query, results_shown, build_id) VALUES ('legacy', 3, 'b0')");
  await pglite.exec(migration('0012_search_events_clicks.sql'));
  await pglite.exec('GRANT ALL ON public.search_events TO service_role;');
  await pglite.exec('GRANT ALL ON public.search_events_daily TO service_role;');
  await pglite.exec('ALTER ROLE service_role NOLOGIN BYPASSRLS;');
});

describe('0012 search_events clicks + retention (pglite integration)', () => {
  it('adds the four columns and backfills search_id on existing rows', async () => {
    const cols = await rowsOf(`
      SELECT column_name, is_nullable FROM information_schema.columns
      WHERE table_name = 'search_events'
        AND column_name IN ('search_id', 'surface', 'clicked_slug', 'rank')
      ORDER BY column_name`);
    assert.deepEqual(cols.map((c) => c.column_name), ['clicked_slug', 'rank', 'search_id', 'surface']);
    const legacy = await rowsOf("SELECT search_id FROM public.search_events WHERE query = 'legacy'");
    assert.equal(legacy.length, 1);
    assert.match(String(legacy.at(0)?.search_id), /^[0-9a-f-]{36}$/);
  });

  it('generates unique search ids and enforces the unique constraint', async () => {
    const first = await rowsOf("INSERT INTO public.search_events (query, results_shown) VALUES ('q1', 2) RETURNING search_id");
    const second = await rowsOf("INSERT INTO public.search_events (query, results_shown) VALUES ('q1', 2) RETURNING search_id");
    assert.notEqual(first.at(0)?.search_id, second.at(0)?.search_id);
    let duplicate = false;
    try {
      await rowsOf('INSERT INTO public.search_events (query, search_id) VALUES ($1, $2)', ['dup', first.at(0)?.search_id]);
    } catch (error) {
      duplicate = String((error as { code?: string }).code) === '23505';
    }
    assert.equal(duplicate, true);
  });

  it('accepts only suggest/results surfaces and a one-shot click update', async () => {
    const defaulted = await rowsOf("INSERT INTO public.search_events (query) VALUES ('default-surface') RETURNING surface");
    assert.equal(defaulted.at(0)?.surface, 'suggest');

    let badSurface = false;
    try {
      await rowsOf("INSERT INTO public.search_events (query, surface) VALUES ('q', 'bogus')");
    } catch {
      badSurface = true;
    }
    assert.equal(badSurface, true);

    let badRank = false;
    try {
      await rowsOf("INSERT INTO public.search_events (query, rank) VALUES ('q', 101)");
    } catch {
      badRank = true;
    }
    assert.equal(badRank, true);

    const row = await rowsOf("INSERT INTO public.search_events (query, surface) VALUES ('clickable', 'suggest') RETURNING search_id");
    const id = row.at(0)?.search_id;
    const updated = await rowsOf(
      'UPDATE public.search_events SET clicked_slug = $1, rank = $2 WHERE search_id = $3 AND clicked_slug IS NULL RETURNING search_id',
      ['spicychat', 2, id],
    );
    assert.equal(updated.length, 1);
    const retry = await rowsOf(
      'UPDATE public.search_events SET clicked_slug = $1, rank = $2 WHERE search_id = $3 AND clicked_slug IS NULL RETURNING search_id',
      ['other', 4, id],
    );
    assert.equal(retry.length, 0); // first click wins, retries are idempotent
    const stored = await rowsOf('SELECT clicked_slug, rank FROM public.search_events WHERE search_id = $1', [id]);
    assert.equal(stored.at(0)?.clicked_slug, 'spicychat');
    assert.equal(stored.at(0)?.rank, 2);
  });

  it('purges clicked rows at 30 days and untouched rows at 14, folding daily aggregates', async () => {
    await rowsOf('DELETE FROM public.search_events');
    await rowsOf('DELETE FROM public.search_events_daily');
    const seed = async (query: string, daysAgo: number, clicked: boolean, results: number) => {
      const ts = `${NOW.slice(0, 10)}T00:00:00Z`;
      await rowsOf(
        `INSERT INTO public.search_events (query, ts, results_shown, clicked_slug, rank)
         VALUES ($1, ($2::timestamptz - ($3 || ' days')::interval), $4, $5, $6)`,
        [query, ts, String(daysAgo), results, clicked ? `${query}-target` : null, clicked ? 1 : null],
      );
    };
    await seed('old-clicked', 31, true, 5);
    await seed('recent-clicked', 10, true, 5);
    await seed('old-noclick', 20, false, 5);
    await seed('recent-noclick', 5, false, 5);
    await seed('old-zero', 20, false, 0);

    const removed = await rowsOf('SELECT public.purge_search_events($1::timestamptz) AS removed', [NOW]);
    assert.equal(removed.at(0)?.removed, 3);

    const left = await rowsOf('SELECT query FROM public.search_events ORDER BY query');
    assert.deepEqual(left.map((r) => r.query), ['recent-clicked', 'recent-noclick']);

    const daily = await rowsOf('SELECT day, query, queries, zero_result_queries, clicked_queries FROM public.search_events_daily ORDER BY query');
    assert.equal(daily.length, 3);
    const byQuery = new Map(daily.map((r) => [r.query, r]));
    assert.equal(byQuery.get('old-clicked')?.clicked_queries, 1);
    assert.equal(byQuery.get('old-noclick')?.zero_result_queries, 0);
    assert.equal(byQuery.get('old-zero')?.zero_result_queries, 1);

    const again = await rowsOf('SELECT public.purge_search_events($1::timestamptz) AS removed', [NOW]);
    assert.equal(again.at(0)?.removed, 0);
    const after = await rowsOf('SELECT sum(queries)::int AS q FROM public.search_events_daily');
    assert.equal(after.at(0)?.q, 3); // aggregates are not double-counted
  });

  it('keeps client roles out and lets service_role run the purge', async () => {
    // RLS with no policies hides rows even where a lease grant exists; the
    // hard denial below is the migration/tuning posture (grants stripped).
    await pglite.exec('GRANT SELECT ON public.search_events TO anon;');
    const seen = (await asRole('anon', () => pglite.query('SELECT query FROM public.search_events'))) as Array<Record<string, unknown>>;
    assert.equal(seen.length, 0);
    await pglite.exec('REVOKE SELECT ON public.search_events FROM anon;');
    let denied = false;
    try {
      await asRole('anon', () => pglite.query('SELECT query FROM public.search_events'));
    } catch (error) {
      denied = String((error as { code?: string }).code) === '42501';
    }
    assert.equal(denied, true);

    let dailyDenied = false;
    try {
      await asRole('authenticated', () => pglite.query('SELECT day FROM public.search_events_daily'));
    } catch (error) {
      dailyDenied = String((error as { code?: string }).code) === '42501';
    }
    assert.equal(dailyDenied, true);

    await pglite.query("SELECT set_config('role', 'service_role', false)");
    try {
      await rowsOf('SELECT public.purge_search_events($1::timestamptz)', [NOW]);
    } finally {
      await pglite.query("SELECT set_config('role', 'postgres', false)");
    }
  });

  it('leaves pg_cron un-scheduled when the extension is unavailable (pglite)', async () => {
    const ext = await rowsOf("SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'");
    assert.equal(ext.length, 0);
  });
});
