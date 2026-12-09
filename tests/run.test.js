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

test('alerts respect the original-price filter; settings stores and scan filters are used', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'penny-'));
  const sent = [];
  let gotScan;
  const settings = { stores: [{ id: '9', name: 'S', zip: '1' }], scan: { minPercentOff: 50, inStockOnly: false }, show: { minOrigPrice: 50 }, checksPerDay: 1 };
  const scan = async (store, opts) => {
    gotScan = opts.scan;
    return { items: [
      { id: 'cheap', name: 'Cheap', price: 2, origPrice: 20, stock: 3 },
      { id: 'big', name: 'Big', price: 8, origPrice: 80, stock: 3 },
    ], complete: true };
  };
  await runAll({ settings, dataDir: dir, now, scan, notify: async (p) => sent.push(p) });
  assert.deepEqual(gotScan, settings.scan);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].title, 'S: 1 penny alert');
  assert.match(sent[0].body, /Big/);
  assert.ok(JSON.parse(readFileSync(join(dir, '9.json'))).items.cheap, 'cheap item still stored');
});

test('full scan with filters does not mark filtered-out watch items vanished', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'penny-'));
  writeFileSync(join(dir, '9.json'), JSON.stringify({ lastFullScan: '2026-11-01T00:00:00Z', items: {
    w: { id: 'w', name: 'W', price: 2.0, origPrice: 10, stock: 4, flags: ['watch'], vanished: false, priceSince: '2026-11-01T00:00:00Z', history: [] },
  } }));
  const settings = { stores: [{ id: '9', name: 'S', zip: '1' }], scan: { minPercentOff: 85, inStockOnly: false }, show: { minOrigPrice: 0 }, checksPerDay: 1 };
  const sent = [];
  await runAll({ settings, dataDir: dir, now, scan: async () => ({ items: [{ id: 'x', name: 'X', price: 1, origPrice: 100, stock: 1 }], complete: true }), notify: async (p) => sent.push(p) });
  const d = JSON.parse(readFileSync(join(dir, '9.json')));
  assert.equal(d.items.w.vanished, false); // 80% off < 85% filter: missing because filtered
});

test('changing scan filters triggers a full scan and records the filters used', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'penny-'));
  writeFileSync(join(dir, '9.json'), JSON.stringify({ lastFullScan: now.toISOString(), scanFilters: { minPercentOff: 0, inStockOnly: false }, items: {} }));
  const fulls = [];
  const scan = async (s, o) => { fulls.push(o.full); return { items: [], complete: o.full }; };
  const base = { stores: [{ id: '9', name: 'S', zip: '1' }], show: { minOrigPrice: 0 }, checksPerDay: 1 };
  await runAll({ settings: { ...base, scan: { minPercentOff: 0, inStockOnly: false } }, dataDir: dir, now, scan, notify: async () => {} });
  await runAll({ settings: { ...base, scan: { minPercentOff: 60, inStockOnly: false } }, dataDir: dir, now, scan, notify: async () => {} });
  assert.deepEqual(fulls, [false, true]);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, '9.json'))).scanFilters, { minPercentOff: 60, inStockOnly: false });
});

test('respectSchedule: skips a store whose slot already ran, scans when due, reports count', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'penny-'));
  const settings = { stores: [{ id: '9', name: 'S', zip: '1' }], checksPerDay: 1 };
  writeFileSync(join(dir, '9.json'), JSON.stringify({ lastScan: '2026-12-08T11:05:00Z', lastFullScan: '2026-12-08T11:05:00Z', items: { k: { id: 'k', price: 5 } } }));
  let calls = 0;
  const scan = async () => { calls++; return { items: [], complete: false }; };
  // 15:00Z Dec 8 = 10am EST, today's 6am slot already done
  let r = await runAll({ settings, dataDir: dir, now: new Date('2026-12-08T15:00:00Z'), scan, notify: async () => {}, respectSchedule: true });
  assert.equal(calls, 0);
  assert.equal(r.scanned, 0);
  assert.equal(JSON.parse(readFileSync(join(dir, '9.json'))).items.k.price, 5);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'index.json'))).stores.map((s) => s.id), ['9']);
  // next morning 11:20Z = 6:20am EST
  r = await runAll({ settings, dataDir: dir, now: new Date('2026-12-09T11:20:00Z'), scan, notify: async () => {}, respectSchedule: true });
  assert.equal(calls, 1);
  assert.equal(r.scanned, 1);
});
