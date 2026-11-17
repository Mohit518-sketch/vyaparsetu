import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, signup, makeShop, makeAdmin } from './helpers.js';
import { Shop } from '../src/models/index.js';

before(start); after(stop);

const P = (name, price, qty, extra = {}) => ({ name, price, qty, ...extra });
let near, mid, far, cust;

test('setup: three shops at increasing distance', async () => {
  near = await makeShop({ name: 'Near Shop', lat: 28.4600, lng: 77.0270, products: [P('Maggi Noodles 70g', 14, 5, { category: 'Snacks', tags: 'noodles' }), P('Tata Salt 1kg', 28, 0, { category: 'Grocery' })] });
  mid = await makeShop({ name: 'Mid Shop', lat: 28.4700, lng: 77.0350, products: [P('Maggi Noodles 70g', 15, 9, { category: 'Snacks' })] });          // ~1.5 km
  far = await makeShop({ name: 'Far Shop', lat: 28.5200, lng: 77.1000, products: [P('Parle-G', 40, 5, { category: 'Snacks' })] });                          // ~9 km
  cust = await signup('customer');
});

test('shop: one per owner; coordinates required; stored as GeoJSON [lng, lat] with 2dsphere index', async () => {
  const again = await api('/shops', { method: 'POST', token: near.owner.token, body: { name: 'Second', lat: 28.1, lng: 77.1 } });
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'You already registered a shop');
  const bad = await api('/shops', { method: 'POST', token: (await signup('shopkeeper')).token, body: { name: 'NoCoords' } });
  assert.equal(bad.status, 400);
  const doc = await Shop.findById(near.shop._id).lean();
  assert.deepEqual(doc.location, { type: 'Point', coordinates: [77.0270, 28.4600] });
  const idx = await Shop.collection.indexes();
  assert.ok(idx.some(i => i.key.location === '2dsphere'), '2dsphere index missing');
});

test('nearby: requires lat/lng', async () => {
  const r = await api('/shops/nearby', { token: cust.token });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'lat and lng are required');
});

test('nearby: nearest first, with distance in metres, products attached', async () => {
  const r = await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=3&q=', { token: cust.token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.map(s => s.name), ['Near Shop', 'Mid Shop']);
  assert.ok(r.body[0].dist < r.body[1].dist);
  assert.ok(r.body[0].dist > 40 && r.body[0].dist < 150, 'distance ~ 65 m, got ' + r.body[0].dist);
  assert.equal(r.body[0].products.length, 2);
  assert.equal(r.body[0].owner, undefined, 'owner id must not leak');
  assert.equal(typeof r.body[0].openNow, 'boolean');
});

test('nearby: radius controls results; tiny radius gives an empty list', async () => {
  const big = await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=15', { token: cust.token });
  assert.equal(big.body.length, 3);
  const tiny = await api('/shops/nearby?lat=28.30&lng=77.30&radius=1', { token: cust.token });
  assert.deepEqual(tiny.body, []);
  const capped = await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=9999', { token: cust.token });
  assert.equal(capped.status, 200); // clamped to 50 km
});

test('nearby: product search keeps only shops that stock a match; case-insensitive; regex-safe', async () => {
  const r = await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=10&q=MAGGI', { token: cust.token });
  assert.deepEqual(r.body.map(s => s.name), ['Near Shop', 'Mid Shop']);
  assert.ok(r.body.every(s => s.products.every(p => /maggi/i.test(p.name))));
  const none = await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=10&q=zzzz', { token: cust.token });
  assert.deepEqual(none.body, []);
  const rx = await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=10&q=' + encodeURIComponent('.*'), { token: cust.token });
  assert.deepEqual(rx.body, [], 'regex characters must be escaped');
});

test('nearby: category, in-stock and shop-type filters (category search)', async () => {
  const g = await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=3&category=Grocery', { token: cust.token });
  assert.deepEqual(g.body.map(s => s.name), ['Near Shop']);
  const stock = await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=3&category=Grocery&inStock=1', { token: cust.token });
  assert.deepEqual(stock.body, [], 'Tata Salt is out of stock');
  const type = await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=15&shopType=' + encodeURIComponent('Stationery'), { token: cust.token });
  assert.deepEqual(type.body, []);
});

test('nearby: suspended shops are hidden', async () => {
  await Shop.updateOne({ _id: mid.shop._id }, { status: 'suspended' });
  const r = await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=3', { token: cust.token });
  assert.deepEqual(r.body.map(s => s.name), ['Near Shop']);
  await Shop.updateOne({ _id: mid.shop._id }, { status: 'active' });
});

test('shop profile: update info, hours, delivery settings and location', async () => {
  const r = await api('/shops/mine', { method: 'PATCH', token: near.owner.token, body: {
    description: 'Fresh stuff', phone: '9876543210', category: 'Grocery', isOpen: true,
    hours: { open: '07:30', close: '22:00' }, delivery: { enabled: true, radiusKm: 4, fee: 25, freeAbove: 300, minOrder: 80 },
  } });
  assert.equal(r.status, 200);
  assert.equal(r.body.delivery.enabled, true);
  assert.equal(r.body.hours.open, '07:30');
  const badHours = await api('/shops/mine', { method: 'PATCH', token: near.owner.token, body: { hours: { open: '25:99', close: '10:00' } } });
  assert.equal(badHours.status, 400);
  const moved = await api('/shops/mine', { method: 'PATCH', token: near.owner.token, body: { lat: 28.4601, lng: 77.0271 } });
  assert.deepEqual(moved.body.location.coordinates, [77.0271, 28.4601]);
});

test('shop detail: returns catalogue and distance; unknown id 404, bad id 400', async () => {
  const r = await api(`/shops/${mid.shop._id}?lat=28.4595&lng=77.0266`, { token: cust.token });
  assert.equal(r.status, 200);
  assert.equal(r.body.products.length, 1);
  assert.ok(r.body.dist > 1000);
  assert.equal((await api('/shops/64b64b64b64b64b64b64b64b', { token: cust.token })).status, 404);
  assert.equal((await api('/shops/not-an-id', { token: cust.token })).status, 400);
});

test('closed shop: openNow is false when the owner switches it off', async () => {
  await api('/shops/mine', { method: 'PATCH', token: far.owner.token, body: { isOpen: false } });
  const r = await api('/shops/nearby?lat=28.52&lng=77.10&radius=2', { token: cust.token });
  assert.equal(r.body[0].openNow, false);
});

test('report PoC alias: /shops/near?lat&lon&maxDistance (metres)', async () => {
  const r = await api('/shops/near?lat=28.4595&lon=77.0266&maxDistance=3000', { token: cust.token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.map(s => s.name), ['Near Shop', 'Mid Shop']);
  const small = await api('/shops/near?lat=28.4595&lon=77.0266&maxDistance=300', { token: cust.token });
  assert.deepEqual(small.body.map(s => s.name), ['Near Shop']);
});
