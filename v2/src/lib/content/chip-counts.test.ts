import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { matchesSubtopicFilter } from './present';

/**
 * Known-good chip snapshot for the four entity hubs. The point is not the
 * numbers for their own sake: a dropped alias word in SUBTOPIC_ALIASES or a
 * chip removed from topics.json changes a filter silently. These assertions
 * name the chip, so a failure says which filter broke and by how much.
 *
 * When a chip is added or an entity is recategorised on purpose, update the
 * expected value here in the same change - the failure is the reminder.
 */

const here = dirname(fileURLToPath(import.meta.url));
const CONTENT = join(here, '..', '..', 'content');
const ENTITIES = join(CONTENT, 'entities');

type RawEntity = { slug: string; type: string; tags?: string[] };
type RawTopic = { id: string; subtopics: Array<{ id: string; label: string }> };

const entities: RawEntity[] = readdirSync(ENTITIES)
  .filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(readFileSync(join(ENTITIES, file), 'utf8')) as RawEntity);

const topics = JSON.parse(readFileSync(join(CONTENT, 'topics.json'), 'utf8')) as RawTopic[];

function chipsFor(topicId: string): RawTopic['subtopics'] {
  const topic = topics.find((candidate) => candidate.id === topicId);
  assert.ok(topic, `topics.json is missing the "${topicId}" topic`);
  return topic.subtopics;
}

const HUBS: Array<{
  topic: string;
  type: string;
  total: number;
  chips: Record<string, number>;
  zeroChip: number;
}> = [
  { topic: 'sites', type: 'site', total: 889, chips: { stores: 54, forums: 92 }, zeroChip: 0 },
  { topic: 'stars', type: 'star', total: 2067, chips: { veterans: 1720 }, zeroChip: 259 },
  { topic: 'ai', type: 'ai_app', total: 143, chips: { cloud: 30 }, zeroChip: 1 },
  { topic: 'toys', type: 'product', total: 103, chips: { strokers: 22, insertables: 10, vibrators: 22 }, zeroChip: 0 },
];

for (const hub of HUBS) {
  test(`${hub.topic} chip snapshot: totals and named chip counts hold`, () => {
    const rows = entities.filter((entity) => entity.type === hub.type);
    assert.equal(
      rows.length,
      hub.total,
      `${hub.topic}: expected ${hub.total} ${hub.type} rows, found ${rows.length} - a type changed or a row was added/removed`,
    );

    const subtopics = chipsFor(hub.topic);

    for (const [chipId, expected] of Object.entries(hub.chips)) {
      const chip = subtopics.find((candidate) => candidate.id === chipId);
      assert.ok(
        chip,
        `${hub.topic}: chip "${chipId}" is missing from topics.json - add it back or update this snapshot deliberately`,
      );
      const actual = rows.filter((row) => matchesSubtopicFilter(row.tags ?? [], chipId)).length;
      assert.equal(
        actual,
        expected,
        `${hub.topic} chip "${chip.label}" (${chipId}) expected ${expected} rows, got ${actual} - check the alias words in SUBTOPIC_ALIASES`,
      );
    }

    const unmatched = rows.filter(
      (row) => !subtopics.some((chip) => matchesSubtopicFilter(row.tags ?? [], chip.id)),
    );
    assert.equal(
      unmatched.length,
      hub.zeroChip,
      `${hub.topic}: ${unmatched.length} rows match no chip, expected ${hub.zeroChip} - first examples: ${unmatched
        .slice(0, 5)
        .map((row) => row.slug)
        .join(', ')}`,
    );
  });
}
