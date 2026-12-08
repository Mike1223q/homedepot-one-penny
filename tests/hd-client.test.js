import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseProducts, buildPageBody } from '../scanner/hd-client.js';

const raw = JSON.parse(readFileSync(new URL('./fixtures/search.json', import.meta.url)));

test('parseProducts maps HD fields to ScannedItem', () => {
  const [drill] = parseProducts(raw, '4645');
  assert.deepEqual(drill, {
    id: '312345678',
    name: 'RYOBI 20V Cordless Drill',
    url: 'https://www.homedepot.com/p/RYOBI-20V-Drill/312345678',
    image: 'https://images.thdstatic.com/productImages/abc/drill_300.jpg',
    dept: 'Tools',
    price: 19.03,
    origPrice: 79,
    clearance: true,
    stock: 4,
    aisle: 'Aisle 17, Bay 008',
  });
});

test('parseProducts tolerates missing optional fields and skips no-price items', () => {
  const items = parseProducts(raw, '4645');
  assert.equal(items.length, 2);
  assert.deepEqual(items[1], {
    id: '205551111', name: 'Faucet Chrome', url: 'https://www.homedepot.com/p/Faucet/205551111',
    image: null, dept: null, price: 45, origPrice: null, clearance: false, stock: null, aisle: null,
  });
});

test('parseProducts returns [] for blocked/empty responses', () => {
  assert.deepEqual(parseProducts({ data: null }, '4645'), []);
  assert.deepEqual(parseProducts(null, '4645'), []);
});

test('buildPageBody overrides store, zip and paging but keeps the captured query', () => {
  const captured = JSON.stringify({ operationName: 'searchModel', query: 'Q', variables: { storeId: '121', zipCode: '30339', startIndex: 0, pageSize: 24, navParam: 'N-x' } });
  const body = JSON.parse(buildPageBody(captured, { id: '4645', zip: '22801' }, 48, 48));
  assert.equal(body.query, 'Q');
  assert.deepEqual(body.variables, { storeId: '4645', zipCode: '22801', startIndex: 48, pageSize: 48, navParam: 'N-x' });
});
