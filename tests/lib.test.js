import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, normalizeSettings, passesScanFilters, passesShowFilter } from '../web/lib.js';

test('normalizeSettings({}) gives defaults', () => {
  assert.deepEqual(normalizeSettings({}), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(DEFAULT_SETTINGS, {
    stores: [], scan: { minPercentOff: 0, inStockOnly: false }, show: { minOrigPrice: 0 }, checksPerDay: 1,
  });
});

test('normalizeSettings fills missing keys per key and clamps values', () => {
  const s = normalizeSettings({ scan: { minPercentOff: 95 }, checksPerDay: 5, show: { minOrigPrice: -3 } });
  assert.equal(s.scan.minPercentOff, 90);
  assert.equal(s.scan.inStockOnly, false);
  assert.equal(s.checksPerDay, 4);
  assert.equal(s.show.minOrigPrice, 0);
  assert.equal(normalizeSettings({ scan: { minPercentOff: 33.7 } }).scan.minPercentOff, 34);
  assert.equal(normalizeSettings({ checksPerDay: 100 }).checksPerDay, 6);
  assert.equal(normalizeSettings({ checksPerDay: 0 }).checksPerDay, 1);
});

test('normalizeSettings keeps valid stores with string ids, drops invalid', () => {
  const s = normalizeSettings({ stores: [{ id: 4645, name: 'Harrisonburg, VA', zip: '22801' }, { id: 'abc' }, { name: 'x' }, { id: '0121' }] });
  assert.deepEqual(s.stores, [
    { id: '4645', name: 'Harrisonburg, VA', zip: '22801' },
    { id: '0121', name: 'Store #0121', zip: '' },
  ]);
});

const it = (price, origPrice, stock) => ({ price, origPrice, stock });

test('passesScanFilters: percent off and in stock', () => {
  assert.equal(passesScanFilters(it(0.33, 5.51, 0), { minPercentOff: 90, inStockOnly: false }), true);
  assert.equal(passesScanFilters(it(0.33, 5.51, 0), { minPercentOff: 95, inStockOnly: false }), false);
  assert.equal(passesScanFilters(it(1, 10, 0), { minPercentOff: 0, inStockOnly: true }), false);
  assert.equal(passesScanFilters(it(1, 10, null), { minPercentOff: 0, inStockOnly: true }), false);
  assert.equal(passesScanFilters(it(1, 10, 2), { minPercentOff: 0, inStockOnly: true }), true);
});

test('passesShowFilter: original price minimum, unknown original shown', () => {
  assert.equal(passesShowFilter(it(1, 49.99, 1), { minOrigPrice: 50 }), false);
  assert.equal(passesShowFilter(it(1, 50, 1), { minOrigPrice: 50 }), true);
  assert.equal(passesShowFilter(it(1, null, 1), { minOrigPrice: 50 }), true);
});

import { slotTimes, dueSlot, formatSlot } from '../web/lib.js';

test('slotTimes spreads checks from 6am to 10pm Eastern', () => {
  assert.deepEqual(slotTimes(1), [360]);
  assert.deepEqual(slotTimes(2), [360, 1320]);
  assert.deepEqual(slotTimes(3), [360, 840, 1320]);
  assert.deepEqual(slotTimes(4), [360, 680, 1000, 1320]);
  assert.deepEqual(slotTimes(6), [360, 552, 744, 936, 1128, 1320]);
  assert.equal(formatSlot(840), '2:00 PM');
  assert.equal(formatSlot(552), '9:12 AM');
});

const D = (s) => new Date(s);

test('dueSlot: nothing due after today\'s check already ran', () => {
  assert.equal(dueSlot(1, '2026-12-09T11:05:00Z', D('2026-12-09T15:00:00Z')), null);
});

test('dueSlot: 6am EST (11:00Z) slot due once passed, including a late wake-up', () => {
  assert.deepEqual(dueSlot(1, '2026-12-08T11:05:00Z', D('2026-12-09T11:30:00Z')), D('2026-12-09T11:00:00Z'));
  assert.deepEqual(dueSlot(1, '2026-12-08T11:05:00Z', D('2026-12-09T13:59:00Z')), D('2026-12-09T11:00:00Z'));
  assert.equal(dueSlot(1, '2026-12-08T11:05:00Z', D('2026-12-09T10:30:00Z')), null);
});

test('dueSlot: summer uses EDT (6am = 10:00Z)', () => {
  assert.deepEqual(dueSlot(1, '2026-07-08T10:05:00Z', D('2026-07-09T10:20:00Z')), D('2026-07-09T10:00:00Z'));
});

test('dueSlot: first run is due; 3 a day picks the latest passed slot', () => {
  assert.ok(dueSlot(1, null, D('2026-12-09T05:00:00Z')) instanceof Date);
  // 2pm EST = 19:00Z
  assert.deepEqual(dueSlot(3, '2026-12-09T11:10:00Z', D('2026-12-09T19:20:00Z')), D('2026-12-09T19:00:00Z'));
  // 10pm EST = 03:00Z next day
  assert.deepEqual(dueSlot(3, '2026-12-09T19:10:00Z', D('2026-12-10T03:30:00Z')), D('2026-12-10T03:00:00Z'));
});

import { estimateMonthlyCost } from '../web/lib.js';

const mkItems = (n, pct) => Array.from({ length: n }, (_, i) => ({ id: String(i), price: 100 - pct, origPrice: 100, stock: 1 }));
const S = (o = {}) => normalizeSettings({ stores: [{ id: '1' }], ...o });

test('estimateMonthlyCost: 196 items, defaults = $4.38', () => {
  assert.equal(estimateMonthlyCost(S(), { 1: mkItems(196, 80) }), 4.38);
});

test('estimateMonthlyCost: % off filter lowers it; more checks raise it', () => {
  const items = [...mkItems(51, 70), ...mkItems(145, 40)];
  assert.equal(estimateMonthlyCost(S({ scan: { minPercentOff: 60 } }), { 1: items }), 1.43);
  assert.equal(estimateMonthlyCost(S({ checksPerDay: 3 }), { 1: mkItems(196, 80) }), 4.98);
});

test('estimateMonthlyCost: a new store without data is estimated like 200 items', () => {
  const two = normalizeSettings({ stores: [{ id: '1' }, { id: '2' }] });
  assert.equal(estimateMonthlyCost(two, { 1: mkItems(196, 80) }), 8.95); // 4.38 + 4.57 (200 items)
});
