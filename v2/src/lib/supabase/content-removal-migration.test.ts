import assert from 'node:assert/strict';
import { describe, it, before, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

/**
 * SQL integration test for 0011_content_removal_requests.sql.
 *
 * Real SQL against in-process Postgres (pglite), emulating the Supabase
 * grant posture (default anon/authenticated grants + BYPASSRLS service
 * role). Local only — no network, no service key.
 */
const here = dirname(fileURLToPath(import.meta.url));
const pglite = new PGlite();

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

before(async () => {
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await pglite.exec(`DO $do$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${role}') THEN
        CREATE ROLE ${role} NOLOGIN;
      END IF;
    END $do$;`);
  }
  // Emulate the Supabase default posture the migration must survive:
  // new public tables get anon/authenticated data-API grants automatically
  // (default privileges), so those grants exist BEFORE the migration runs
  // and its revoke must strip them. The service role holds full grants +
  // BYPASSRLS in production.
  await pglite.exec('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated;');
  const sql = readFileSync(join(here, '..', '..', '..', 'supabase', 'migrations', '0011_content_removal_requests.sql'), 'utf8');
  await pglite.exec(sql);
  await pglite.exec('GRANT ALL ON public.content_removal_requests TO service_role;');
  await pglite.exec('ALTER ROLE service_role NOLOGIN BYPASSRLS;');
});

beforeEach(async () => {
  await rowsOf('DELETE FROM public.content_removal_requests');
});

describe('0011 content_removal_requests (pglite integration)', () => {
  it('creates the table with RLS enabled and zero policies', async () => {
    const rls = await rowsOf("SELECT relrowsecurity FROM pg_class WHERE relname = 'content_removal_requests'");
    assert.equal(rls.at(0)?.relrowsecurity, true);
    const policies = await rowsOf("SELECT count(*)::int AS n FROM pg_policies WHERE tablename = 'content_removal_requests'");
    assert.equal(policies.at(0)?.n, 0);
  });

  it('denies the client roles: no grants survive the revoke', async () => {
    const grants = await rowsOf(`
      SELECT grantee FROM information_schema.table_privileges
      WHERE table_name = 'content_removal_requests' AND grantee IN ('anon', 'authenticated')`);
    assert.equal(grants.length, 0);
  });

  it('anon SELECT leaks nothing: RLS hides rows with a grant, and the revoke denies without one', async () => {
    await rowsOf(
      `INSERT INTO public.content_removal_requests (ticket_id, track, contact_name, contact_email, site_urls, payload)
       VALUES ('CR-AAAA0001', 'copyright', 'x', 'x@example.com', '{}', '{}')`,
    );
    // With a SELECT grant re-added (posture a misconfigured project could drift into):
    await pglite.exec('GRANT SELECT ON public.content_removal_requests TO anon;');
    const seen = (await asRole('anon', () => pglite.query('SELECT ticket_id FROM public.content_removal_requests'))) as Array<Record<string, unknown>>;
    assert.equal(seen.length, 0); // no policy: nothing leaks to anon
    // As the migration leaves it (grants stripped): hard denial.
    await pglite.exec('REVOKE SELECT ON public.content_removal_requests FROM anon;');
    let denied = false;
    try {
      await asRole('anon', () => pglite.query('SELECT ticket_id FROM public.content_removal_requests'));
    } catch (error) {
      denied = String((error as { code?: string }).code) === '42501';
    }
    assert.equal(denied, true);
  });

  it('anon INSERT is rejected by RLS (no policy)', async () => {
    let denied = false;
    try {
      await asRole('anon', () =>
        pglite.query(
          `INSERT INTO public.content_removal_requests (ticket_id, track, contact_name, contact_email, site_urls, payload)
           VALUES ('CR-BBBB0001', 'brand', 'x', 'x@example.com', '{}', '{}')`,
        ),
      );
    } catch (error) {
      denied = String((error as { code?: string }).code) === '42501';
    }
    assert.equal(denied, true);
  });

  it('service_role (the endpoint caller) inserts and reads end-to-end', async () => {
    // Session-level role switch (no transaction) so the insert persists,
    // mirroring how migrations.test.ts pins service-role writes.
    await pglite.query("SELECT set_config('role', 'service_role', false)");
    try {
      await pglite.query(
        `INSERT INTO public.content_removal_requests (ticket_id, track, contact_name, contact_email, site_urls, payload, ip_hash)
         VALUES ('CR-CCCC0001', 'performer', 'Jo Rivers', 'jo@example.com', ARRAY['https://pulsensfw.com/stars/someone'], $1::jsonb, 'aabbccdd'),
                ('CR-CCCC0002', 'brand', 'Studio', 'rights@studio.example', ARRAY['https://pulsensfw.com/stars/someone'], $1::jsonb, null)`,
        [JSON.stringify({ statement: 'not consensual' })],
      );
    } finally {
      await pglite.query("SELECT set_config('role', 'postgres', false)");
    }
    const all = await rowsOf('SELECT ticket_id, track, ip_hash, status, created_at FROM public.content_removal_requests ORDER BY ticket_id');
    assert.deepEqual(all.map((row) => row.ticket_id), ['CR-CCCC0001', 'CR-CCCC0002']);
    assert.equal(all.at(0)?.track, 'performer');
    assert.equal(all.at(0)?.status, 'open');
    assert.equal(all.at(0)?.ip_hash, 'aabbccdd');
    assert.equal(all.at(1)?.ip_hash, null);
    assert.ok(all.at(0)?.created_at, 'created_at defaults to now()');
  });

  it('enforces the track check constraint and ticket_id uniqueness', async () => {
    let badTrack = false;
    try {
      await rowsOf(
        `INSERT INTO public.content_removal_requests (ticket_id, track, contact_name, contact_email, site_urls, payload)
         VALUES ('CR-DDDD0001', 'other', 'x', 'x@example.com', '{}', '{}')`,
      );
    } catch {
      badTrack = true;
    }
    assert.equal(badTrack, true);

    let duplicate = false;
    try {
      await rowsOf(
        `INSERT INTO public.content_removal_requests (ticket_id, track, contact_name, contact_email, site_urls, payload)
         VALUES ('CR-CCCC0001', 'brand', 'x', 'x@example.com', '{}', '{}')`,
      );
      await rowsOf(
        `INSERT INTO public.content_removal_requests (ticket_id, track, contact_name, contact_email, site_urls, payload)
         VALUES ('CR-CCCC0001', 'brand', 'x', 'x@example.com', '{}', '{}')`,
      );
    } catch (error) {
      duplicate = String((error as { code?: string }).code) === '23505';
    }
    assert.equal(duplicate, true);
  });
});
