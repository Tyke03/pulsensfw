import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';

import { POST } from '../../pages/api/content-removal';
import { resetRateLimiter } from './rate-limit';

/**
 * Endpoint-level tests for the content-removal intake, with the environment
 * unconfigured (no Supabase, no Turnstile): the exact local-dev and MVP
 * fallback posture. The handler is exercised through its real APIRoute
 * signature with stubbed Astro context.
 */

const ORIGIN = 'https://pulsensfw.test';
const VALID_FORM: Record<string, string> = {
  track: 'copyright',
  work_description: 'Photograph of the claimant',
  site_urls: 'https://pulsensfw.com/stars/someone',
  contact_name: 'Jane Doe',
  address: '1 Example St, Los Angeles, CA 90001',
  phone: '+1 555 555 0100',
  contact_email: 'jane@example.com',
  good_faith: 'on',
  accuracy_under_perjury: 'on',
  signature: 'Jane Doe',
};

function formRequest(body: Record<string, string>, origin = ORIGIN): Request {
  const params = new URLSearchParams(body);
  return new Request(`${ORIGIN}/api/content-removal`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
    body: params.toString(),
  });
}

function ctx(request: Request): { request: Request; redirect: (uri: string, status?: number) => Response } {
  return { request, redirect: (uri, status = 302) => new Response(null, { status, headers: { location: uri } }) };
}

function locationOf(response: Response): string {
  return response.headers.get('location') ?? '';
}

function validRequest(): Request {
  return formRequest({ ...VALID_FORM, 'cf-turnstile-response': 'tok' }, ORIGIN);
}

describe('/api/content-removal POST (unconfigured environment)', () => {
  beforeEach(() => {
    resetRateLimiter();
    for (const key of ['PUBLIC_SUPABASE_URL', 'PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'TURNSTILE_SECRET_KEY']) {
      delete process.env[key];
    }
  });

  it('rejects cross-origin posts with 403', async () => {
    const response = await POST(ctx(formRequest(VALID_FORM, 'https://evil.example')) as never);
    assert.equal(response.status, 403);
  });

  it('returns an invalid notice naming the first blocking error', async () => {
    const response = await POST(ctx(formRequest({ ...VALID_FORM, good_faith: '' })) as never);
    assert.equal(response.status, 303);
    const location = new URL(locationOf(response), ORIGIN);
    assert.equal(location.pathname, '/content-removal');
    assert.equal(location.searchParams.get('notice'), 'removal-invalid');
    assert.match(location.searchParams.get('why') ?? '', /good-faith/i);
    assert.equal(location.searchParams.get('track'), 'copyright');
  });

  it('falls back to the email contacts when Supabase is unconfigured (no insert, no crash)', async () => {
    const response = await POST(ctx(validRequest()) as never);
    assert.equal(response.status, 303);
    const location = new URL(locationOf(response), ORIGIN);
    assert.equal(location.searchParams.get('notice'), 'removal-unconfigured');
    assert.equal(location.searchParams.get('track'), 'copyright');
  });

  it('skips Turnstile gracefully when TURNSTILE_SECRET_KEY is unset even with a token present', async () => {
    const response = await POST(ctx(validRequest()) as never);
    assert.equal(response.status, 303);
    const location = new URL(locationOf(response), ORIGIN);
    assert.equal(location.searchParams.get('notice'), 'removal-unconfigured'); // reached the storage step
  });

  it('rate limits by hashed IP before validation', async () => {
    for (let i = 0; i < 6; i += 1) {
      const request = new Request(`${ORIGIN}/api/content-removal`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: ORIGIN,
          'cf-connecting-ip': '203.0.113.9',
        },
        body: new URLSearchParams({ track: 'bogus' }).toString(),
      });
      const response = await POST(ctx(request) as never);
      const notice = new URL(locationOf(response), ORIGIN).searchParams.get('notice');
      if (i < 5) assert.equal(notice, 'removal-invalid');
      else assert.equal(notice, 'removal-rate-limited');
    }
  });
});
