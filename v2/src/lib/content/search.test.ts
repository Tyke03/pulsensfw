import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { searchCatalog, suggestSearchQuery } from './present';
import type { Entity, EntityNomination, EntityType } from './entity-schema';
import type { Catalog, ReaderMode } from './types';

const reader: ReaderMode = { ageVerified: true, nsfw: true, discreet: false, blur: false, seed: 1 };

function entity(partial: Partial<Entity> & { slug: string; type: EntityType }): Entity {
  return {
    name: 'Test Thing',
    url: 'https://example.com/',
    affiliate_url: null,
    affiliate_status: 'no_program',
    monetization_methods: [],
    summary: `${partial.slug} summary line.`,
    tags: [],
    pricing: { model: 'Unknown', free_tier: null, from_price: null, currency: 'USD', plans: [], notes: null },
    platforms: [],
    score: null,
    pros: [],
    cons: [],
    image: null,
    facts: [],
    updated: '2026-01-01',
    ...partial,
  };
}

const catalog = (entities: Entity[]): Catalog => ({ entities } as unknown as Catalog);

const nom = (award: string, year: number, category: string): EntityNomination => ({
  award,
  year,
  category,
  status: 'nominated',
});

const pool = catalog([
  entity({
    slug: 'deovr',
    type: 'game',
    name: 'DeoVR',
    summary: 'Universal native VR video player across Meta Quest, PCVR and PICO; 8K passthrough on Quest 3.',
    tags: ['vr', 'headsets', 'player'],
    platforms: ['Meta Quest', 'PCVR', 'SteamVR'],
    score: 8,
  }),
  entity({
    slug: 'heresphere',
    type: 'game',
    name: 'HereSphere',
    summary: 'Enthusiast PCVR and Quest video player with real-time autofocus; best on Quest 3.',
    tags: ['vr', 'headsets', 'player'],
    platforms: ['Meta Quest', 'PCVR'],
    score: 8.5,
  }),
  entity({
    slug: 'monster-girl-quest',
    type: 'game',
    name: 'Monster Girl Quest (Complete)',
    summary: 'Sprawling 3-part monster-girl adventure saga with massive sequel RPGs.',
    tags: ['games', 'visual-novel', 'rpg'],
    score: 8,
    cons: ['Part 1-3 pacing drags'],
  }),
  entity({ slug: 'kiiroo-keon-2', type: 'product', name: 'Kiiroo Keon 2', score: 8.2, tags: ['stroker'] }),
  entity({ slug: 'kiiroo-keon', type: 'product', name: 'Kiiroo Keon', score: 7.5, tags: ['stroker'] }),
  entity({ slug: 'riley-evans', type: 'star', name: 'Riley Evans', tags: ['performer'], score: 7 }),
  entity({ slug: 'cassia-riley', type: 'star', name: 'Cassia Riley', tags: ['performer'], score: 6 }),
  entity({ slug: 'rileyville', type: 'star', name: 'Rileyville', tags: ['performer'], score: 9.9 }),
  entity({ slug: 'stripchat', type: 'site', name: 'Stripchat', tags: ['cams'], score: 8 }),
  entity({ slug: 'girlfriendgpt', type: 'ai_app', name: 'GirlfriendGPT', score: 6 }),
  entity({
    slug: 'ava-amira',
    type: 'star',
    name: 'Ava Amira',
    tags: ['performer'],
    score: 8,
    nominations: [nom('XMA Awards', 2027, 'Best New Performer'), nom('AVN Awards', 2027, 'Best New Starlet')],
  }),
]);

const titles = (query: string, options?: { suggest?: boolean }) =>
  searchCatalog([], pool, query, 'all', reader, options).map((hit) => hit.title);

describe('R1 prefix tier (suggest=1 only)', () => {
  it('matches a whole-word prefix in the suggestion feed', () => {
    assert.ok(titles('heresp', { suggest: true }).includes('HereSphere'));
    assert.ok(titles('heresph', { suggest: true }).includes('HereSphere'));
    assert.ok(titles('ril', { suggest: true }).includes('Riley Evans'));
    assert.ok(titles('stri', { suggest: true }).includes('Stripchat'));
  });

  it('stays exact-word without the flag (/search and the agent API)', () => {
    assert.deepEqual(titles('heresp'), []);
    assert.deepEqual(titles('ril'), []);
    assert.deepEqual(titles('stri'), []);
  });

  it('skips tokens shorter than three characters', () => {
    assert.deepEqual(titles('he', { suggest: true }), []);
  });

  it('never lets a prefix-only hit outrank an exact title match', () => {
    const ranked = titles('riley', { suggest: true });
    assert.equal(ranked[0], 'Riley Evans');
    assert.ok(ranked.indexOf('Riley Evans') < ranked.indexOf('Rileyville'));
  });
});

describe('R3 all-digit tokens must match title or tags', () => {
  it('keeps Quest 3 players above a body-only "3" (Monster Girl Quest)', () => {
    const ranked = titles('quest 3', { suggest: true });
    assert.ok(ranked.includes('Monster Girl Quest (Complete)'));
    assert.ok(ranked.indexOf('DeoVR') < ranked.indexOf('Monster Girl Quest (Complete)'));
    assert.ok(ranked.indexOf('HereSphere') < ranked.indexOf('Monster Girl Quest (Complete)'));
  });

  it('keeps Kiiroo Keon 2 first for "keon 2"', () => {
    assert.equal(titles('keon 2')[0], 'Kiiroo Keon 2');
  });

  it('does not let a body-only digit satisfy the all-match bonus', () => {
    // MGQ matches "quest" in its title but its only "3" is body prose.
    const ranked = searchCatalog([], pool, 'quest 3', 'all', reader, { suggest: true });
    const mgq = ranked.find((hit) => hit.title === 'Monster Girl Quest (Complete)');
    assert.ok(mgq);
    assert.ok(ranked.indexOf(mgq!) > 0);
  });
});

describe('R2 runtime did-you-mean (served vocab)', () => {
  it('suggests the nearest served token', () => {
    assert.equal(suggestSearchQuery(pool, 'girlfriendgptt'), 'girlfriendgpt');
    assert.equal(suggestSearchQuery(pool, 'kiiroa'), 'kiiroo');
  });

  it('stays quiet for garbage, short queries and exact matches', () => {
    assert.equal(suggestSearchQuery(pool, 'xqzvw'), null);
    assert.equal(suggestSearchQuery(pool, 'ril'), null);
    assert.equal(suggestSearchQuery(pool, 'kiiroo'), null);
  });
});

describe('R4 award labels from nominations[]', () => {
  it('reaches the nominee from award, year and category', () => {
    const ranked = searchCatalog([], pool, 'xma 2027 best new performer', 'all', reader);
    assert.equal(ranked[0]?.title, 'Ava Amira');
  });

  it('does not tag entities that only carry other awards', () => {
    const ranked = searchCatalog([], pool, 'cammy 2026 best boobs', 'all', reader);
    assert.ok(!ranked.some((hit) => hit.title === 'Ava Amira'));
  });
});
