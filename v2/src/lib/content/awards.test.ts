import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AWARDS, awardHref, awardNomineeCount, awardSlug, findAward } from './awards';

const here = dirname(fileURLToPath(import.meta.url));
const ENTITIES_DIR = join(here, '..', '..', 'content', 'entities');

/**
 * Guards the in-repo awards data (copied from the verified R4 nominations
 * package) and its link to entity nomination arrays. Read-only over repo
 * content — no network, no catalog DB.
 */

type RawEntity = {
  slug: string;
  nominations?: Array<{ award: string; year: number; category: string; status: string }>;
};

function entityFiles(): RawEntity[] {
  return readdirSync(ENTITIES_DIR)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(join(ENTITIES_DIR, file), 'utf8')) as RawEntity);
}

describe('awards hub data', () => {
  it('has the three verified award-years and nothing else', () => {
    assert.deepEqual(AWARDS.map((award) => award.slug).sort(), [
      'avn-awards-2027',
      'cammy-awards-2026',
      'xma-awards-2027',
    ]);
  });

  for (const award of AWARDS) {
    it(`${award.slug}: slug, categories and nominee shape are consistent`, () => {
      assert.equal(award.slug, awardSlug(award.award, award.year));
      assert.equal(awardHref(award.award, award.year), `/awards/${award.slug}`);
      assert.equal(findAward(award.slug)?.award, award.award);
      assert.ok(award.categories.length > 0, 'at least one category');
      const categories = new Set<string>();
      for (const category of award.categories) {
        assert.ok(category.name.length > 0);
        assert.ok(!categories.has(category.name), `duplicate category ${category.name}`);
        categories.add(category.name);
        assert.ok(category.nominees.length > 0, `no nominees in ${category.name}`);
        const seen = new Set<string>();
        for (const nominee of category.nominees) {
          assert.match(nominee.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `bad nominee slug ${nominee.slug}`);
          assert.ok(nominee.name.length > 0);
          assert.ok(!seen.has(nominee.slug), `duplicate nominee ${nominee.slug} in ${category.name}`);
          seen.add(nominee.slug);
        }
      }
      assert.ok(awardNomineeCount(award) > 0);
    });
  }

  it('every entity nomination appears in the hub data (no drift, never held tags)', () => {
    const hubs = new Map(AWARDS.map((award) => [award.slug, award]));
    let checked = 0;
    for (const entity of entityFiles()) {
      for (const nomination of entity.nominations ?? []) {
        const hub = hubs.get(awardSlug(nomination.award, nomination.year));
        assert.ok(hub, `${entity.slug}: missing hub for ${nomination.award} ${nomination.year}`);
        const category = hub.categories.find((row) => row.name === nomination.category);
        assert.ok(category, `${entity.slug}: missing category ${nomination.category}`);
        assert.ok(
          category.nominees.some((nominee) => nominee.slug === entity.slug),
          `${entity.slug}: not listed under ${nomination.category}`,
        );
        assert.equal(nomination.status, 'nominated', `${entity.slug}: status must be nominated`);
        checked += 1;
      }
    }
    assert.ok(checked > 0, 'expected at least one entity nomination to compare');
  });

  it('keeps the five subset-note rows out of any "complete slate" claim', () => {
    // The hub data itself carries no note field; the page copy labels the
    // array as the verified award-tag subset. This test pins that the data
    // has no field pretending to be a full slate.
    for (const award of AWARDS) {
      assert.equal('note' in award, false, 'hub entries carry only verified rows');
    }
  });
});
