import assert from 'node:assert/strict';
import test from 'node:test';
import { returnPath } from './return-path';
import { safePath } from './safe-path';

test('returnPath keeps the query string the gate used to drop', () => {
  assert.equal(returnPath(new URL('https://pulsensfw.com/stars?topic=rising')), '/stars?topic=rising');
  assert.equal(returnPath(new URL('https://pulsensfw.com/search?q=nomi')), '/search?q=nomi');
});

test('returnPath without a query is the bare path', () => {
  assert.equal(returnPath(new URL('https://pulsensfw.com/hubs')), '/hubs');
});

test('the gate can carry a filtered URL back through safePath', () => {
  for (const url of ['https://pulsensfw.com/stars?topic=rising', 'https://pulsensfw.com/sites?topic=tube&page=2']) {
    const back = safePath(returnPath(new URL(url)));
    assert.equal(back, new URL(url).pathname + new URL(url).search);
  }
});

test('safePath still blocks an off-site return', () => {
  assert.equal(safePath('//evil.example/stars'), '/');
});
