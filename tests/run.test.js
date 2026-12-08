import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAll } from '../scanner/run.js';

const stores = [{ id: '1', name: 'A', zip: '1' }, { id: '2', name: 'B', zip: '2' }];
const now = new Date('2026-12-08T12:00:00Z');

test('runAll writes data per store, sends one push per store with events, survives a failing store', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'penny-'));
  const sent = [];
  const scan = async (store) => {
    if (store.id === '2') throw new Error('blocked');
    return { items: [{ id: 'x', name: 'Drill', price: 19.03, origPrice: 79, stock: 2 }], complete: true, log: [] };
  };
  await runAll({ stores, sources: [], dataDir: dir, now, scan, notify: async (p) => sent.push(p) });

  const a = JSON.parse(readFileSync(join(dir, '1.json')));
  assert.equal(a.scanOk, true);
  assert.equal(a.items.x.stage, 'late');
  const b = JSON.parse(readFileSync(join(dir, '2.json')));
  assert.equal(b.scanOk, false);
  assert.match(b.error, /blocked/);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'index.json'))).stores.map((s) => s.id), ['1', '2']);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].title, 'A: 1 penny alert');
});

test('failed scan keeps previous items', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'penny-'));
  writeFileSync(join(dir, '1.json'), JSON.stringify({ items: { x: { id: 'x', price: 5 } } }));
  await runAll({ stores: [stores[0]], sources: [], dataDir: dir, now, scan: async () => { throw new Error('x'); }, notify: async () => {} });
  assert.equal(JSON.parse(readFileSync(join(dir, '1.json'))).items.x.price, 5);
});

import { needsFullScan } from '../scanner/run.js';

test('needsFullScan: first run and every 14 days', () => {
  assert.equal(needsFullScan({}, now), true);
  assert.equal(needsFullScan({ lastFullScan: '2026-11-25T12:00:00Z' }, now), false); // 13 days
  assert.equal(needsFullScan({ lastFullScan: '2026-11-24T12:00:00Z' }, now), true); // 14 days
});

test('runAll passes full flag, records lastFullScan, and a changes-only scan with 0 items is still ok', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'penny-'));
  const seen = [];
  const scan = async (store, opts) => { seen.push(opts.full); return { items: [], complete: opts.full, log: [] }; };
  await runAll({ stores: [stores[0]], dataDir: dir, now, scan, notify: async () => {} });
  let d = JSON.parse(readFileSync(join(dir, '1.json')));
  assert.equal(d.lastFullScan, now.toISOString());
  const later = new Date(now.getTime() + 86400000);
  await runAll({ stores: [stores[0]], dataDir: dir, now: later, scan, notify: async () => {} });
  d = JSON.parse(readFileSync(join(dir, '1.json')));
  assert.deepEqual(seen, [true, false]);
  assert.equal(d.scanOk, true);
  assert.equal(d.lastFullScan, now.toISOString());
  assert.equal(d.lastScan, later.toISOString());
});

test('forceFull overrides the schedule', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'penny-'));
  writeFileSync(join(dir, '1.json'), JSON.stringify({ items: {}, lastFullScan: now.toISOString() }));
  let full;
  await runAll({ stores: [stores[0]], dataDir: dir, now, forceFull: true, scan: async (s, o) => { full = o.full; return { items: [], complete: true }; }, notify: async () => {} });
  assert.equal(full, true);
});
