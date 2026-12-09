import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeScan } from '../scanner/history.js';

const t0 = new Date('2026-12-01T12:00:00Z');
const t1 = new Date('2026-12-02T12:00:00Z');
const t2 = new Date('2026-12-03T12:00:00Z');
const s = (id, price, extra = {}) => ({ id, name: `Item ${id}`, price, origPrice: 50, stock: 3, ...extra });
const ok = { complete: true };
const types = (r) => r.events.map((e) => `${e.type}:${e.item.id}`);

test('new item gets firstSeen and priceSince = now', () => {
  const { items } = mergeScan({}, [s('a', 30.06)], t0, ok);
  assert.equal(items.a.firstSeen, t0.toISOString());
  assert.equal(items.a.priceSince, t0.toISOString());
  assert.deepEqual(items.a.history, [{ date: t0.toISOString(), price: 30.06 }]);
  assert.equal(items.a.stage, 'early');
});

test('same price keeps priceSince and history; updates lastSeen and stock', () => {
  const a = mergeScan({}, [s('a', 30.06)], t0, ok).items;
  const { items } = mergeScan(a, [s('a', 30.06, { stock: 1 })], t1, ok);
  assert.equal(items.a.priceSince, t0.toISOString());
  assert.equal(items.a.history.length, 1);
  assert.equal(items.a.lastSeen, t1.toISOString());
  assert.equal(items.a.stock, 1);
});

test('price change appends history and resets priceSince', () => {
  const a = mergeScan({}, [s('a', 30.06)], t0, ok).items;
  const { items } = mergeScan(a, [s('a', 24.04)], t1, ok);
  assert.equal(items.a.priceSince, t1.toISOString());
  assert.equal(items.a.history.length, 2);
});

test('new item already at .03 emits new_watch', () => {
  assert.deepEqual(types(mergeScan({}, [s('a', 19.03)], t0, ok)), ['new_watch:a']);
});

test('drop into .03 emits new_watch; .03 -> .02 emits drop', () => {
  let r = mergeScan({}, [s('a', 24.04)], t0, ok);
  assert.deepEqual(types(r), []);
  r = mergeScan(r.items, [s('a', 19.03)], t1, ok);
  assert.deepEqual(types(r), ['new_watch:a']);
  r = mergeScan(r.items, [s('a', 9.02)], t2, ok);
  assert.deepEqual(types(r), ['drop:a']);
});

test('watch item missing from complete scan with stock > 0 vanishes once', () => {
  const a = mergeScan({}, [s('a', 19.03), s('b', 9.99)], t0, ok).items;
  let r = mergeScan(a, [s('b', 9.99)], t1, ok);
  assert.deepEqual(types(r), ['vanished:a']);
  assert.equal(r.items.a.vanished, true);
  assert.ok(r.items.a.flags.includes('vanished'));
  r = mergeScan(r.items, [s('b', 9.99)], t2, ok);
  assert.deepEqual(types(r), []);
});

test('missing watch item with stock 0 does not vanish', () => {
  const a = mergeScan({}, [s('a', 19.03, { stock: 0 }), s('b', 9.99)], t0, ok).items;
  assert.deepEqual(types(mergeScan(a, [s('b', 9.99)], t1, ok)), []);
});

test('incomplete or empty scan never marks vanished', () => {
  const a = mergeScan({}, [s('a', 19.03)], t0, ok).items;
  assert.deepEqual(types(mergeScan(a, [], t1, ok)), []);
  assert.ok(!types(mergeScan(a, [s('z', 5)], t1, { complete: false })).some((t) => t.startsWith('vanished')));
});

test('vanished item reappearing emits back and clears flag', () => {
  let r = mergeScan({}, [s('a', 19.03), s('b', 9.99)], t0, ok);
  r = mergeScan(r.items, [s('b', 9.99)], t1, ok);
  r = mergeScan(r.items, [s('a', 19.03), s('b', 9.99)], t2, ok);
  assert.deepEqual(types(r), ['back:a']);
  assert.equal(r.items.a.vanished, false);
});

test('mergeScan does not mutate prev', () => {
  const a = mergeScan({}, [s('a', 30.06)], t0, ok).items;
  const snap = JSON.stringify(a);
  mergeScan(a, [s('a', 19.03)], t1, ok);
  assert.equal(JSON.stringify(a), snap);
});

test('watch item with unknown stock (null) can still vanish', () => {
  const a = mergeScan({}, [s('a', 19.03, { stock: null }), s('b', 9.99)], t0, ok).items;
  assert.deepEqual(types(mergeScan(a, [s('b', 9.99)], t1, ok)), ['vanished:a']);
});

test('canVanish=false keeps a missing watch item from vanishing (filtered out, not gone)', () => {
  const a = mergeScan({}, [s('a', 19.03), s('b', 9.99)], t0, ok).items;
  const r = mergeScan(a, [s('b', 9.99)], t1, { complete: true, canVanish: () => false });
  assert.deepEqual(types(r), []);
  assert.equal(r.items.a.vanished, false);
});
