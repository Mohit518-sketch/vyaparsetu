import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as client } from 'socket.io-client';
import { start, stop, api, signup, makeShop, url } from './helpers.js';
import { StockLog, CatalogueItem } from '../src/models/index.js';

let s, other, cust;
before(async () => { await start(); s = await makeShop({ name: 'Riya General Store' }); other = await makeShop({ name: 'Other', lat: 28.5, lng: 77.1 }); cust = await signup('customer'); });
after(stop);

test('add product: SKU auto-generated, category/tags/unit saved, stock logged', async () => {
  const r = await api('/products', { method: 'POST', token: s.owner.token, body: { name: 'Maggi Noodles 70g', price: 14, qty: 10, barcode: '8901058000290', category: 'Snacks', tags: 'Noodles, instant ,noodles', unit: '70 g' } });
  assert.equal(r.status, 201);
  assert.match(r.body.sku, /^RIY-[A-Z0-9]{5}$/);
  assert.deepEqual(r.body.tags, ['noodles', 'instant']);
  assert.equal(r.body.category, 'Snacks');
  assert.equal(await StockLog.countDocuments({ product: r.body._id, reason: 'add' }), 1);
});

test('add same product again: quantity increases and price updates (restock)', async () => {
  const r = await api('/products', { method: 'POST', token: s.owner.token, body: { name: 'maggi noodles 70g', price: 15, qty: 5 } });
  assert.equal(r.status, 200);
  assert.equal(r.body.restocked, true);
  assert.equal(r.body.qty, 15);
  assert.equal(r.body.price, 15);
  const list = await api('/products/mine', { token: s.owner.token });
  assert.equal(list.body.length, 1);
});

test('add product: validation', async () => {
  assert.equal((await api('/products', { method: 'POST', token: s.owner.token, body: { name: 'X' } })).status, 400);
  assert.equal((await api('/products', { method: 'POST', token: s.owner.token, body: { name: 'X', price: -1, qty: 1 } })).status, 400);
  assert.equal((await api('/products', { method: 'POST', token: s.owner.token, body: { name: 'X', price: 1, qty: 1.5 } })).status, 400);
  assert.equal((await api('/products', { method: 'POST', token: s.owner.token, body: { name: 'X', price: 1, qty: 1, category: 'Nonsense' } })).status, 400);
  assert.equal((await api('/products', { method: 'POST', token: s.owner.token, body: { name: { $ne: 1 }, price: 1, qty: 1 } })).status, 400);
});

test('add product before registering a shop -> 400', async () => {
  const lone = await signup('shopkeeper');
  const r = await api('/products', { method: 'POST', token: lone.token, body: { name: 'X', price: 1, qty: 1 } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Register your shop first');
});

test('stock: +/- adjust, cannot go below zero, set absolute value', async () => {
  const [p] = (await api('/products/mine', { token: s.owner.token })).body;
  const up = await api(`/products/${p._id}/stock`, { method: 'PATCH', token: s.owner.token, body: { delta: 1 } });
  assert.equal(up.body.qty, 16);
  const down = await api(`/products/${p._id}/stock`, { method: 'PATCH', token: s.owner.token, body: { delta: -16 } });
  assert.equal(down.body.qty, 0);
  const neg = await api(`/products/${p._id}/stock`, { method: 'PATCH', token: s.owner.token, body: { delta: -1 } });
  assert.equal(neg.status, 400);
  assert.equal(neg.body.error, 'Stock cannot go below zero');
  const set = await api(`/products/${p._id}/stock`, { method: 'PATCH', token: s.owner.token, body: { set: 40 } });
  assert.equal(set.body.qty, 40);
  const logs = await StockLog.find({ product: p._id }).sort('createdAt');
  assert.deepEqual(logs.map(l => l.delta), [10, 5, 1, -16, 40]);
  assert.equal(logs.at(-1).qtyAfter, 40);
});

test('ownership: another shopkeeper or a customer cannot edit/delete', async () => {
  const [p] = (await api('/products/mine', { token: s.owner.token })).body;
  assert.equal((await api(`/products/${p._id}/stock`, { method: 'PATCH', token: other.owner.token, body: { delta: 1 } })).status, 404);
  assert.equal((await api(`/products/${p._id}`, { method: 'PUT', token: other.owner.token, body: { name: 'Hacked' } })).status, 404);
  assert.equal((await api(`/products/${p._id}`, { method: 'DELETE', token: other.owner.token })).body.ok, true); // no-op for non-owner
  assert.equal((await api('/products/mine', { token: s.owner.token })).body.length, 1, 'product must still exist');
  assert.equal((await api(`/products/${p._id}/stock`, { method: 'PATCH', token: cust.token, body: { delta: 1 } })).status, 403);
});

test('edit details (PUT): name, price, category, tags, low-stock level', async () => {
  const [p] = (await api('/products/mine', { token: s.owner.token })).body;
  const r = await api(`/products/${p._id}`, { method: 'PUT', token: s.owner.token, body: { price: 16, category: 'Grocery', tags: ['quick'], lowStockAt: 8, mrp: 18 } });
  assert.equal(r.status, 200);
  assert.equal(r.body.price, 16); assert.equal(r.body.lowStockAt, 8); assert.deepEqual(r.body.tags, ['quick']);
});

test('barcode lookup: built-in catalogue, community catalogue, unknown -> 404', async () => {
  const ok = await api('/barcode/8901058000290', { token: s.owner.token });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.name, 'Maggi Noodles 70g'); assert.equal(ok.body.price, 14);
  // a shopkeeper adds an unknown barcode -> it becomes available to everyone
  await api('/products', { method: 'POST', token: s.owner.token, body: { name: 'Britannia Good Day 100g', price: 25, qty: 4, barcode: 'LOCAL-1234', category: 'Snacks' } });
  assert.ok(await CatalogueItem.findOne({ barcode: 'LOCAL-1234' }));
  const shared = await api('/barcode/LOCAL-1234', { token: other.owner.token });
  assert.equal(shared.body.name, 'Britannia Good Day 100g'); assert.equal(shared.body.source, 'community');
  const none = await api('/barcode/000', { token: s.owner.token });
  assert.equal(none.status, 404);
  assert.equal(none.body.error, 'Barcode not in catalogue');
  assert.equal((await api('/barcode/8901058000290', { token: cust.token })).status, 403);
});

test('bulk import: adds new rows, restocks existing, reports bad rows', async () => {
  const r = await api('/products/import', { method: 'POST', token: s.owner.token, body: { items: [
    { name: 'Tata Salt 1kg', price: 28, qty: 20, category: 'Grocery' },
    { name: 'Maggi Noodles 70g', price: 16, qty: 2 },
    { name: '', price: 1, qty: 1 },
  ] } });
  assert.equal(r.status, 200);
  assert.equal(r.body.added, 1); assert.equal(r.body.restocked, 1); assert.equal(r.body.errors.length, 1);
});

test('search inside own inventory + delete', async () => {
  const q = await api('/products/mine?q=salt', { token: s.owner.token });
  assert.equal(q.body.length, 1);
  const del = await api(`/products/${q.body[0]._id}`, { method: 'DELETE', token: s.owner.token });
  assert.equal(del.status, 200);
  assert.equal((await api('/products/mine?q=salt', { token: s.owner.token })).body.length, 0);
});

test('real-time: join-shop room receives inventory:update; other shops and non-members do not', async () => {
  const [p] = (await api('/products/mine?q=maggi', { token: s.owner.token })).body;
  const mk = () => new Promise(res => { const c = client(url(), { transports: ['websocket'] }); c.on('connect', () => res(c)); });
  const watcher = await mk(), stranger = await mk(), elsewhere = await mk();
  watcher.emit('join-shop', s.shop._id);
  elsewhere.emit('join-shop', other.shop._id);
  await new Promise(r => setTimeout(r, 150));
  const got = { watcher: [], stranger: [], elsewhere: [], alias: [] };
  watcher.on('inventory:update', e => got.watcher.push(e));
  watcher.on('inventory_update', e => got.alias.push(e));
  stranger.on('inventory:update', e => got.stranger.push(e));
  elsewhere.on('inventory:update', e => got.elsewhere.push(e));
  await api(`/products/${p._id}/stock`, { method: 'PATCH', token: s.owner.token, body: { delta: 3 } });
  await new Promise(r => setTimeout(r, 250));
  assert.equal(got.watcher.length, 1);
  assert.equal(got.watcher[0].product, p._id);
  const fresh = (await api('/products/mine?q=maggi', { token: s.owner.token })).body[0];
  assert.equal(got.watcher[0].qty, fresh.qty - 0 === got.watcher[0].qty ? fresh.qty : -1, 'event carries the new quantity');
  assert.equal(got.alias.length, 1, 'inventory_update alias also emitted');
  assert.equal(got.stranger.length, 0);
  assert.equal(got.elsewhere.length, 0);
  // leave-shop stops events
  watcher.emit('leave-shop', s.shop._id);
  await new Promise(r => setTimeout(r, 100));
  await api(`/products/${p._id}/stock`, { method: 'PATCH', token: s.owner.token, body: { delta: 1 } });
  await new Promise(r => setTimeout(r, 200));
  assert.equal(got.watcher.length, 1);
  [watcher, stranger, elsewhere].forEach(c => c.close());
});
