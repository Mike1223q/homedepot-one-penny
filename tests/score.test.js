import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceStage, scoreItem } from '../scanner/score.js';

const DAY = 86400000;
const now = new Date('2026-12-08T12:00:00Z');
const item = (price, daysAtPrice, extra = {}) => ({
  price, priceSince: new Date(now - daysAtPrice * DAY).toISOString(), vanished: false, ...extra,
});

test('priceStage maps clearance endings', () => {
  assert.equal(priceStage(0.01), 'penny');
  assert.equal(priceStage(5.02), 'final');
  assert.equal(priceStage(19.03), 'late');
  assert.equal(priceStage(24.04), 'mid');
  assert.equal(priceStage(30.06), 'early');
  assert.equal(priceStage(12.97), 'other');
});

test('priceStage uses integer cents for float noise', () => {
  assert.equal(priceStage(0.1 + 0.2 + 18.73), 'late'); // 19.029999...
  assert.equal(priceStage(19.029999), 'late');
});

test('.03 under 14 days is watch only', () => {
  assert.deepEqual(scoreItem(item(19.03, 13), now), { stage: 'late', flags: ['watch'] });
});

test('.03 for 14+ days is hot', () => {
  assert.deepEqual(scoreItem(item(19.03, 14), now).flags, ['watch', 'hot']);
});

test('.02 is always hot', () => {
  assert.deepEqual(scoreItem(item(5.02, 0), now).flags, ['watch', 'hot']);
});

test('penny price is watch + hot', () => {
  assert.deepEqual(scoreItem(item(0.01, 0), now).flags, ['watch', 'hot']);
});

test('non-watch price has no flags; vanished flag carried', () => {
  assert.deepEqual(scoreItem(item(30.06, 40), now).flags, []);
  assert.deepEqual(scoreItem(item(19.03, 1, { vanished: true }), now).flags, ['watch', 'vanished']);
});
