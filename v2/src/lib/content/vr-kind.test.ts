import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { vrKind, type VrKind } from './vr-kind';

const ROOT = fs.existsSync(path.resolve(process.cwd(), 'src/content/entities'))
  ? process.cwd()
  : path.resolve(process.cwd(), 'v2');
const DIR = path.join(ROOT, 'src/content/entities');

type Raw = { slug: string; type: string; tags?: string[] };

const all = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')) as Raw);

const vr = all.filter(
  (entity) =>
    entity.type === 'game' ||
    (entity.type === 'site' && (entity.tags ?? []).some((tag) => tag.toLowerCase() === 'vr')),
);

test('VR hub derives a clean partition from existing fields', () => {
  const counts: Record<VrKind, number> = { studio: 0, game: 0, player: 0, headset: 0 };
  for (const entity of vr) counts[vrKind({ slug: entity.slug, type: entity.type, tags: entity.tags ?? [] })] += 1;
  assert.equal(vr.length, 137);
  assert.deepEqual(counts, { studio: 56, game: 68, player: 11, headset: 2 });
  assert.equal(counts.studio + counts.game + counts.player + counts.headset, vr.length);
});

test('every VR entity lands in exactly one section', () => {
  const seen = new Set<string>();
  for (const entity of vr) {
    const kind = vrKind({ slug: entity.slug, type: entity.type, tags: entity.tags ?? [] });
    assert.ok(['studio', 'game', 'player', 'headset'].includes(kind));
    assert.equal(seen.has(entity.slug), false, `${entity.slug} classified twice`);
    seen.add(entity.slug);
  }
  assert.equal(seen.size, vr.length);
});
