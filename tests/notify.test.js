import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSummary, sendPushes } from '../scanner/notify.js';

const ev = (type, name, price = 19.03) => ({ type, item: { id: name, name, price } });

test('no events -> null', () => {
  assert.equal(buildSummary([], 'Harrisonburg, VA'), null);
});

test('summary title counts alerts and body lists up to 3 items', () => {
  const s = buildSummary(
    [ev('new_watch', 'Drill'), ev('new_watch', 'Faucet'), ev('vanished', 'Rug')],
    'Harrisonburg, VA',
  );
  assert.equal(s.title, 'Harrisonburg, VA: 3 penny alerts');
  assert.match(s.body, /Drill/);
  assert.match(s.body, /Faucet/);
  assert.match(s.body, /Rug/);
  assert.equal(s.url, './');
});

test('more than 3 items says "+N more"; singular title', () => {
  const evs = ['a', 'b', 'c', 'd', 'e'].map((n) => ev('drop', n, 4.02));
  assert.match(buildSummary(evs, 'X').body, /\+2 more/);
  assert.equal(buildSummary([ev('drop', 'a')], 'X').title, 'X: 1 penny alert');
});

test('sendPushes counts failures (expired 410) without throwing', async () => {
  const calls = [];
  const sender = async (sub) => {
    calls.push(sub.endpoint);
    if (sub.endpoint === 'gone') { const e = new Error('Gone'); e.statusCode = 410; throw e; }
  };
  const r = await sendPushes([{ endpoint: 'ok' }, { endpoint: 'gone' }], { title: 't' }, sender);
  assert.deepEqual(r, { sent: 1, failed: 1 });
  assert.deepEqual(calls, ['ok', 'gone']);
});

import { VAPID_SUBJECT } from '../scanner/notify.js';

test('VAPID subject is a real https URL (Apple rejects placeholder mailto domains)', () => {
  assert.match(VAPID_SUBJECT, /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//);
  assert.doesNotMatch(VAPID_SUBJECT, /example|invalid|localhost/);
});
