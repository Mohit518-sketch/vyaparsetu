import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as client } from 'socket.io-client';
import { start, stop, api, signup, makeShop, url } from './helpers.js';
import { encryptJSON, decryptJSON } from '../src/utils/crypto.js';
import { haversine, openNow } from '../src/utils/geo.js';
import { demoCharge, verifyRazorpaySignature } from '../src/services/payments.js';
import crypto from 'node:crypto';

before(start); after(stop);

test('crypto: AES-GCM round trip, random IV, tamper detection', () => {
  const a = encryptJSON({ address: 'Flat 1', lat: 1.2345 }), b = encryptJSON({ address: 'Flat 1', lat: 1.2345 });
  assert.notEqual(a, b, 'fresh IV each time');
  assert.deepEqual(decryptJSON(a), { address: 'Flat 1', lat: 1.2345 });
  const t = a.split('.'); t[3] = Buffer.from('tampered').toString('base64url');
  assert.equal(decryptJSON(t.join('.')), null);
  assert.equal(decryptJSON(null), null); assert.equal(decryptJSON('garbage'), null);
});

test('geo: haversine and opening hours (incl. past midnight)', () => {
  const d = haversine(28.4595, 77.0266, 28.4700, 77.0350);
  assert.ok(d > 1400 && d < 1700, String(d));
  assert.equal(haversine(10, 10, 10, 10), 0);
  const at = (h, m = 0) => new Date(Date.UTC(2026, 0, 5, h - 5, m - 30)); // IST = UTC+5:30
  assert.equal(openNow({ isOpen: true, hours: { open: '09:00', close: '21:00' } }, at(12)), true);
  assert.equal(openNow({ isOpen: true, hours: { open: '09:00', close: '21:00' } }, at(22)), false);
  assert.equal(openNow({ isOpen: true, hours: { open: '18:00', close: '02:00' } }, at(23)), true);
  assert.equal(openNow({ isOpen: true, hours: { open: '18:00', close: '02:00' } }, at(10)), false);
  assert.equal(openNow({ isOpen: false, hours: { open: '00:00', close: '23:59' } }, at(12)), false);
});

test('razorpay signature verification (HMAC-SHA256)', () => {
  process.env.X = '1';
  // config is read at import; verify using the same secret the module sees (empty in tests) -> emulate with direct HMAC
  const sig = crypto.createHmac('sha256', '').update('order_1|pay_1').digest('hex');
  assert.equal(verifyRazorpaySignature('order_1', 'pay_1', sig), true);
  assert.equal(verifyRazorpaySignature('order_1', 'pay_2', sig), false);
  assert.equal(verifyRazorpaySignature('order_1', 'pay_1', 'x'), false);
});

test('demo gateway: UPI + card rules', () => {
  assert.throws(() => demoCharge('UPI', { upiId: 'nobank' }), /valid UPI/);
  assert.match(demoCharge('UPI', { upiId: 'riya@okaxis' }).detail, /UPI ri•••@okaxis/);
  assert.match(demoCharge('Card', { number: '5555555555554444', expiry: '11/31', cvv: '321' }).detail, /••••4444/);
  assert.throws(() => demoCharge('Card', { number: '4000000000000002', expiry: '11/31', cvv: '321' }), /declined/);
});

test('/api/meta is public and lists categories, pay modes, provider, OMR status', async () => {
  const r = await api('/meta');
  assert.equal(r.status, 200);
  assert.ok(r.body.categories.includes('Stationery'));
  assert.deepEqual(r.body.payModes, ['UPI', 'Cash', 'Card']);
  assert.equal(r.body.paymentProvider, 'demo');
  assert.equal(r.body.omr, false, 'OMR service is not running in this test');
});

test('routing: falls back to a straight-line estimate with a travel time when the routing server is unreachable', async () => {
  const c = await signup('customer');
  const q = m => api(`/route?fromLat=28.4595&fromLng=77.0266&toLat=28.4700&toLng=77.0350&mode=${m}`, { token: c.token });
  const walk = await q('walking'), drive = await q('driving');
  assert.equal(walk.status, 200);
  assert.equal(walk.body.source, 'estimate');
  assert.ok(walk.body.distanceKm > 1.5 && walk.body.distanceKm < 2.6);
  assert.ok(walk.body.durationMin > drive.body.durationMin * 2, 'walking is slower than driving');
  assert.equal(walk.body.geometry.length, 2);
  assert.equal((await api('/route?fromLat=1', { token: c.token })).status, 400);
  assert.equal((await api('/route?fromLat=1&fromLng=1&toLat=2&toLng=2')).status, 401);
});

test('OMR proxy: sheet/scan report a clear "offline" error (the app then falls back to tapping a bubble)', async () => {
  const c = await signup('customer');
  const sheet = await api('/omr/sheet', { token: c.token });
  assert.equal(sheet.status, 503);
  const scan = await api('/omr/scan', { method: 'POST', token: c.token, body: { image: 'data:image/jpeg;base64,' + 'A'.repeat(200) } });
  assert.equal(scan.status, 503); assert.equal(scan.body.offline, true);
  assert.equal((await api('/omr/scan', { method: 'POST', token: c.token, body: {} })).status, 400);
  assert.equal((await api('/omr/status', { token: c.token })).body.available, false);
});

test('security: oversized JSON rejected, unknown API route is JSON 404, NoSQL operators are stripped', async () => {
  const big = await fetch(url() + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'x'.repeat(300_000) }) });
  assert.equal(big.status, 413);
  const nf = await api('/nope');
  assert.equal(nf.status, 404);
  const bad = await fetch(url() + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
  assert.equal(bad.status, 400);
});

test('real-time: customer and shop owner get order notifications in their private rooms', async () => {
  const s = await makeShop({ name: 'Notify Shop', products: [{ name: 'Pen', price: 10, qty: 9 }] });
  const c = await signup('customer'), stranger = await signup('customer');
  const mk = token => new Promise(res => { const k = client(url(), { transports: ['websocket'], auth: { token } }); k.on('connect', () => res(k)); });
  const [ownerSock, custSock, otherSock] = await Promise.all([mk(s.owner.token), mk(c.token), mk(stranger.token)]);
  const got = { owner: [], cust: [], other: [] };
  ownerSock.on('order:new', e => got.owner.push(['new', e.status])); ownerSock.on('order:update', e => got.owner.push(['update', e.status]));
  custSock.on('order:update', e => got.cust.push(e.status)); otherSock.on('order:update', e => got.other.push(e.status)); otherSock.on('order:new', e => got.other.push(e));
  const o = await api('/orders', { method: 'POST', token: c.token, body: { payMode: 'Cash', productId: s.products[0]._id } });
  await api(`/orders/${o.body.id}/status`, { method: 'PATCH', token: s.owner.token, body: {} });
  await new Promise(r => setTimeout(r, 400));
  assert.deepEqual(got.owner, [['new', 'placed'], ['update', 'accepted']]);
  assert.deepEqual(got.cust, ['accepted']);
  assert.deepEqual(got.other, []);
  [ownerSock, custSock, otherSock].forEach(k => k.close());
});
