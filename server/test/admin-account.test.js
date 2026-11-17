import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, signup, makeShop, makeAdmin } from './helpers.js';
import { User, Shop, Product, Order } from '../src/models/index.js';

let admin, s, cust;
before(async () => {
  await start();
  admin = await makeAdmin();
  s = await makeShop({ name: 'Admin Test Shop', products: [{ name: 'Pen', price: 10, qty: 50 }], shop: { delivery: { enabled: true, radiusKm: 3, fee: 10 } } });
  cust = await signup('customer');
});
after(stop);

test('admin: platform stats', async () => {
  const r = await api('/admin/stats', { token: admin.token });
  assert.equal(r.status, 200);
  assert.equal(r.body.users.admin, 1); assert.equal(r.body.users.shopkeeper, 1); assert.equal(r.body.users.customer, 1);
  assert.equal(r.body.shops.active, 1); assert.equal(r.body.products, 1);
});

test('admin: search users, block / unblock a user (not admins, not self)', async () => {
  const list = await api('/admin/users?role=customer', { token: admin.token });
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0].password, undefined, 'password hashes never leave the server');
  const blocked = await api(`/admin/users/${cust.user.id}`, { method: 'PATCH', token: admin.token, body: { blocked: true } });
  assert.equal(blocked.body.blocked, true);
  assert.equal((await api('/auth/me', { token: cust.token })).status, 403);
  await api(`/admin/users/${cust.user.id}`, { method: 'PATCH', token: admin.token, body: { blocked: false } });
  assert.equal((await api('/auth/me', { token: cust.token })).status, 200);
  assert.equal((await api(`/admin/users/${admin.user.id}`, { method: 'PATCH', token: admin.token, body: { blocked: true } })).status, 400);
});

test('admin: verify and suspend shops; suspended shops disappear from discovery and ordering', async () => {
  const v = await api(`/admin/shops/${s.shop._id}`, { method: 'PATCH', token: admin.token, body: { verified: true } });
  assert.equal(v.body.verified, true);
  assert.equal((await api('/admin/shops', { token: admin.token })).body[0].productCount, 1);
  await api(`/admin/shops/${s.shop._id}`, { method: 'PATCH', token: admin.token, body: { status: 'suspended' } });
  assert.deepEqual((await api('/shops/nearby?lat=28.4595&lng=77.0266&radius=3', { token: cust.token })).body, []);
  const o = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', productId: s.products[0]._id } });
  assert.equal(o.status, 409);
  assert.equal((await api(`/admin/shops/${s.shop._id}`, { method: 'PATCH', token: admin.token, body: { status: 'weird' } })).status, 400);
  await api(`/admin/shops/${s.shop._id}`, { method: 'PATCH', token: admin.token, body: { status: 'active' } });
});

test('admin: recent orders do not expose delivery data', async () => {
  const o = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', fulfilment: 'delivery', productId: s.products[0]._id, delivery: { address: 'House 9, Sector 14', lat: 28.4596, lng: 77.0267 } } });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  const list = await api('/admin/orders', { token: admin.token });
  assert.ok(list.body.length >= 1);
  assert.ok(!JSON.stringify(list.body).includes('"enc"'));
  assert.equal((await api('/admin/orders', { token: cust.token })).status, 403);
});

/* ---------------- Account / privacy ---------------- */
test('privacy: customer can export their data (incl. decrypted delivery info)', async () => {
  const r = await api('/account/export', { token: cust.token });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.email, cust.email);
  assert.equal(r.body.user.password, undefined);
  assert.equal(r.body.orders[0].delivery.address, 'House 9, Sector 14');
});

test('privacy: account deletion needs the password and no active orders', async () => {
  assert.equal((await api('/account', { method: 'DELETE', token: cust.token, body: { password: 'wrong' } })).status, 401);
  const active = await api('/account', { method: 'DELETE', token: cust.token, body: { password: 'secret123' } });
  assert.equal(active.status, 409);
  const mine = (await api('/orders/mine', { token: cust.token })).body;
  await api(`/orders/${mine[0].id}/cancel`, { method: 'POST', token: cust.token, body: {} });
  const del = await api('/account', { method: 'DELETE', token: cust.token, body: { password: 'secret123' } });
  assert.equal(del.status, 200);
  assert.equal(await User.countDocuments({ email: cust.email }), 0);
  const o = await Order.findOne({ shop: s.shop._id });
  assert.equal(o.customer, null); assert.equal(o.customerName, 'Deleted user'); assert.equal(o.delivery.enc, null);
  assert.equal((await api('/auth/me', { token: cust.token })).status, 401);
});

test('privacy: shopkeeper deletion removes shop, products and orders', async () => {
  const del = await api('/account', { method: 'DELETE', token: s.owner.token, body: { password: 'secret123' } });
  assert.equal(del.status, 200);
  assert.equal(await Shop.countDocuments(), 0); assert.equal(await Product.countDocuments(), 0); assert.equal(await Order.countDocuments(), 0);
});

test('admin: delete a user', async () => {
  const u = await signup('customer');
  assert.equal((await api(`/admin/users/${u.user.id}`, { method: 'DELETE', token: admin.token })).status, 200);
  assert.equal((await api(`/admin/users/${admin.user.id}`, { method: 'DELETE', token: admin.token })).status, 400);
});
