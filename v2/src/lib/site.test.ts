import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DESK_LABEL, TOPIC_LABEL } from './site';

describe('desk labels', () => {
  it('covers every topic and uses the named desk labels', () => {
    assert.deepEqual(Object.keys(DESK_LABEL).sort(), Object.keys(TOPIC_LABEL).sort());
    assert.equal(DESK_LABEL.sites, 'Sites desk');
    assert.equal(DESK_LABEL.stars, 'Stars & Creators desk');
    assert.equal(DESK_LABEL.vr, 'VR & Games desk');
    assert.equal(DESK_LABEL.toys, 'Toys & Tech desk');
    assert.equal(DESK_LABEL.ai, 'AI Companions desk');
    assert.equal(DESK_LABEL.news, 'News & Guides desk');
  });
});
