import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseApifyItems, scanStoreApify, ACTOR } from '../scanner/apify-client.js';

const rows = JSON.parse(readFileSync(new URL('./fixtures/apify-clearance.json', import.meta.url)));
const store = { id: '4645', name: 'Harrisonburg, VA', zip: '22801' };

test('parseApifyItems maps clearance rows to ScannedItem', () => {
  const [a] = parseApifyItems(rows);
  assert.deepEqual(a, {
    id: '204693138',
    name: 'Cutter 6 oz. Backwoods Insect and Mosquito Repellent Aerosol Bug Spray',
    url: 'https://www.homedepot.com/p/Cutter-6-oz-Backwoods-Insect-and-Mosquito-Repellent-Aerosol-Bug-Spray-HG-96280-3/204693138',
    image: null,
    dept: null,
    price: 0.33,
    origPrice: 5.51,
    clearance: true,
    stock: 0,
    aisle: null,
  });
});

test('parseApifyItems: missing stock -> null; rows without price or id skipped', () => {
  const items = parseApifyItems([...rows, { item_id: '1', title: 'x' }, { price: 3, title: 'y' }]);
  assert.equal(items.length, 3);
  assert.equal(items[2].stock, null);
});

function fakeFetch(response, calls) {
  return async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body), auth: opts.headers.Authorization });
    return { ok: response.ok ?? true, status: response.status ?? 201, json: async () => response.body, text: async () => JSON.stringify(response.body) };
  };
}

test('full scan sends all-items input and reports complete', async () => {
  const calls = [];
  const res = await scanStoreApify(store, { full: true, token: 'T', fetch: fakeFetch({ body: rows }, calls) });
  assert.match(calls[0].url, new RegExp(`/acts/${ACTOR}/run-sync-get-dataset-items\\?`));
  assert.match(calls[0].url, /maxTotalChargeUsd=/);
  assert.equal(calls[0].auth, 'Bearer T');
  assert.deepEqual(calls[0].body, { stores: ['4645'], maxResults: 1000, minPercentOff: 0, inStockOnly: false, onlyNew: false, sortBy: 'percent_off' });
  assert.equal(res.items.length, 3);
  assert.equal(res.complete, true);
});

test('changes-only scan sets onlyNew and is not complete', async () => {
  const calls = [];
  const res = await scanStoreApify(store, { full: false, token: 'T', fetch: fakeFetch({ body: [] }, calls) });
  assert.equal(calls[0].body.onlyNew, true);
  assert.deepEqual(res, { items: [], complete: false, log: ['changes-only scan: 0 new items/prices'] });
});

test('failed Apify run throws with the error message', async () => {
  const f = fakeFetch({ ok: false, status: 400, body: { error: { message: 'Actor run did not succeed' } } }, []);
  await assert.rejects(scanStoreApify(store, { full: true, token: 'T', fetch: f }), /Actor run did not succeed/);
});

test('missing token throws a clear error', async () => {
  await assert.rejects(scanStoreApify(store, { full: true, token: '' }), /APIFY_TOKEN/);
});

test('scan filters are passed to Apify', async () => {
  const calls = [];
  await scanStoreApify(store, { full: false, scan: { minPercentOff: 60, inStockOnly: true }, token: 'T', fetch: fakeFetch({ body: [] }, calls) });
  assert.equal(calls[0].body.minPercentOff, 60);
  assert.equal(calls[0].body.inStockOnly, true);
});
