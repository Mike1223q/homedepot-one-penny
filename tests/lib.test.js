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
