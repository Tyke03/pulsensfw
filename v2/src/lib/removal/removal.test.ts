import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';

import { parseRemovalRequest, toRow, type RemovalRequest } from './schema';
import { newTicketId, isTicketId } from './ticket';
import { rateLimit, resetRateLimiter, sweep } from './rate-limit';
import { verifyTurnstile } from './turnstile';

const COPYRIGHT_VALID: Record<string, string> = {
  track: 'copyright',
  work_description: 'Photograph of the claimant, source: https://example.com/work.jpg',
  site_urls: 'https://pulsensfw.com/stars/someone\nhttps://pulsensfw.com/media/entities/stars/someone.jpg',
  contact_name: 'Jane Doe',
  claimant_org: 'Doe Media LLC',
  address: '1 Example St, Los Angeles, CA 90001',
  phone: '+1 555 555 0100',
  contact_email: 'jane@example.com',
  good_faith: 'on',
  accuracy_under_perjury: 'on',
  signature: 'Jane Doe',
};

const PERFORMER_VALID: Record<string, string> = {
  track: 'performer',
  site_urls: 'https://pulsensfw.com/stars/someone',
  media_description: 'An editorial portrait on the linked profile page.',
  contact_name: 'Jo Rivers',
  relationship: 'depicted',
  statement: 'The depiction was not consensual; please remove it.',
  contact_email: 'jo@example.com',
  signature: 'Jo Rivers',
};

const BRAND_VALID: Record<string, string> = {
  track: 'brand',
  contact_name: 'Studio Brand',
  contact_email: 'rights@studio.example',
  site_urls: 'https://pulsensfw.com/stars/someone',
  action: 'update-credit',
  reason: 'Credit should name the studio.',
};

function valueOf(result: ReturnType<typeof parseRemovalRequest>): RemovalRequest {
  assert.equal(result.ok, true);
  return (result as { ok: true; value: RemovalRequest }).value;
}

function errorOf(result: ReturnType<typeof parseRemovalRequest>): string {
  assert.equal(result.ok, false);
  return (result as { ok: false; error: string }).error;
}

describe('removal request validation (three tracks)', () => {
  it('accepts a complete § 512(c)(3)(A) copyright notice', () => {
    const value = valueOf(parseRemovalRequest(COPYRIGHT_VALID));
    assert.equal(value.track, 'copyright');
    assert.equal(value.siteUrls.length, 2);
    assert.deepEqual(value.siteUrls[0], 'https://pulsensfw.com/stars/someone');
    if (value.track === 'copyright') {
      assert.equal(value.goodFaith, true);
      assert.equal(value.accuracyUnderPerjury, true);
      assert.equal(value.claimantOrg, 'Doe Media LLC');
    }
  });

  it('accepts a TAKE IT DOWN Act four-field performer notice', () => {
    const value = valueOf(parseRemovalRequest(PERFORMER_VALID));
    if (value.track === 'performer') {
      assert.equal(value.relationship, 'depicted');
      assert.match(value.statement, /not consensual/);
    }
  });

  it('accepts a brand attribution request with a known action', () => {
    const value = valueOf(parseRemovalRequest(BRAND_VALID));
    if (value.track === 'brand') assert.equal(value.action, 'update-credit');
  });

  it('rejects an unknown track', () => {
    assert.match(errorOf(parseRemovalRequest({ ...COPYRIGHT_VALID, track: 'other' })), /track/i);
  });

  it('rejects a copyright notice missing the good-faith or perjury confirmation', () => {
    assert.match(errorOf(parseRemovalRequest({ ...COPYRIGHT_VALID, good_faith: '' })), /good-faith/i);
    assert.match(errorOf(parseRemovalRequest({ ...COPYRIGHT_VALID, accuracy_under_perjury: '' })), /perjury/i);
  });

  it('rejects a copyright signature that does not match the claimant name', () => {
    assert.match(errorOf(parseRemovalRequest({ ...COPYRIGHT_VALID, signature: 'Someone Else' })), /signature/i);
  });

  it('rejects a performer notice with an unknown relationship', () => {
    assert.match(errorOf(parseRemovalRequest({ ...PERFORMER_VALID, relationship: 'fan' })), /depicted|representative/);
  });

  it('rejects a brand request with an unknown action', () => {
    assert.match(errorOf(parseRemovalRequest({ ...BRAND_VALID, action: 'delete-everything' })), /action/i);
  });

  it('rejects missing or malformed contact fields and URL lists', () => {
    assert.match(errorOf(parseRemovalRequest({ ...PERFORMER_VALID, contact_name: '' })), /contact name/i);
    assert.match(errorOf(parseRemovalRequest({ ...PERFORMER_VALID, contact_email: 'not-an-email' })), /email/i);
    assert.match(errorOf(parseRemovalRequest({ ...PERFORMER_VALID, site_urls: '' })), /URLs/i);
    assert.match(errorOf(parseRemovalRequest({ ...PERFORMER_VALID, site_urls: 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk' })), /URLs/i);
  });

  it('normalizes the email and stores urls in both the column and payload', () => {
    const value = valueOf(parseRemovalRequest({ ...PERFORMER_VALID, contact_email: 'JO@Example.COM' }));
    assert.equal(value.contactEmail, 'jo@example.com');
    const row = toRow(value, 'CR-TEST0000');
    assert.equal(row.track, 'performer');
    assert.equal(row.ticket_id, 'CR-TEST0000');
    assert.deepEqual(row.site_urls, value.siteUrls);
    assert.deepEqual(row.payload.site_urls, value.siteUrls);
  });
});

describe('ticket ids', () => {
  it('produces CR- prefixed unambiguous base32 ids and validates only that shape', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const id = newTicketId();
      assert.equal(isTicketId(id), true);
      assert.equal(/^[0-9A-HJKMNP-TV-Z]{8}$/.test(id.slice(3)), true);
      seen.add(id);
    }
    assert.ok(seen.size > 190); // collision-improbable, sanity only
  });

  it('rejects lookalike or wrong shapes', () => {
    assert.equal(isTicketId('CR-ILOU0000'), false);
    assert.equal(isTicketId('CR-short'), false);
    assert.equal(isTicketId(null), false);
  });
});

describe('rate limiter', () => {
  beforeEach(() => resetRateLimiter());

  it('allows five requests per window per key and blocks the sixth', () => {
    for (let i = 0; i < 5; i += 1) assert.equal(rateLimit('ip-a', 1000).allowed, true);
    const blocked = rateLimit('ip-a', 1001);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds > 0);
    assert.equal(rateLimit('ip-b', 1002).allowed, true);
  });

  it('opens a fresh window after resetAt', () => {
    for (let i = 0; i < 5; i += 1) rateLimit('ip-a', 1000);
    assert.equal(rateLimit('ip-a', 1000 + 15 * 60 * 1000 + 1).allowed, true);
  });

  it('sweep drops expired keys only', () => {
    rateLimit('ip-a', 1000);
    rateLimit('ip-b', 20 * 60 * 1000);
    sweep(20 * 60 * 1000 + 1);
    assert.equal(rateLimit('ip-a', 20 * 60 * 1000 + 2).allowed, true); // fresh start
  });
});

describe('turnstile verification', () => {
  it('skips gracefully when no secret is configured', async () => {
    const result = await verifyTurnstile('', 'token', null, async () => new Response('{}'));
    assert.equal(result.ok, true);
  });

  it('fails closed on a missing token when a secret exists', async () => {
    const result = await verifyTurnstile('secret', '', null, async () => new Response('{}'));
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'missing-token');
  });

  it('verifies against the siteverify contract through the injectable fetch', async () => {
    let captured: RequestInit | undefined;
    const ok = await verifyTurnstile('secret', 'tok', '1.2.3.4', async (_url, init) => {
      captured = init;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });
    assert.equal(ok.ok, true);
    const body = String(captured?.body);
    assert.match(body, /secret=secret/);
    assert.match(body, /response=tok/);
    assert.match(body, /remoteip=1\.2\.3\.4/);

    const bad = await verifyTurnstile('secret', 'tok', null, async () =>
      new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }), { status: 200 }));
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'invalid-input-response');
  });
});
