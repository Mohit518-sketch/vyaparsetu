import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, signup, makeAdmin } from './helpers.js';
import { User } from '../src/models/index.js';

before(start); after(stop);

test('register: customer and shopkeeper get a token; password is hashed', async () => {
  const r = await api('/auth/register', { method: 'POST', body: { name: 'Riya', email: 'Riya@Example.com', password: 'secret1', role: 'shopkeeper' } });
  assert.equal(r.status, 201);
  assert.ok(r.body.token);
  assert.equal(r.body.user.role, 'shopkeeper');
  const u = await User.findOne({ email: 'riya@example.com' });
  assert.ok(u.password.startsWith('$2'), 'bcrypt hash expected');
});

test('register: validation and duplicates', async () => {
  const bad = await api('/auth/register', { method: 'POST', body: { name: 'A', email: 'a@b.in', password: '123', role: 'customer' } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /6\+ character password/);
  const email = await api('/auth/register', { method: 'POST', body: { name: 'A', email: 'nope', password: 'secret1', role: 'customer' } });
  assert.equal(email.status, 400);
  await signup('customer', {});
  const dup = await api('/auth/register', { method: 'POST', body: { name: 'X', email: 'riya@example.com', password: 'secret1', role: 'customer' } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'Email already registered');
});

test('register: admin role cannot be self-assigned', async () => {
  const r = await api('/auth/register', { method: 'POST', body: { name: 'Evil', email: 'evil@x.in', password: 'secret1', role: 'admin' } });
  assert.equal(r.status, 400);
});

test('login: success, wrong password, NoSQL-injection attempt', async () => {
  const ok = await api('/auth/login', { method: 'POST', body: { email: 'riya@example.com', password: 'secret1' } });
  assert.equal(ok.status, 200);
  const bad = await api('/auth/login', { method: 'POST', body: { email: 'riya@example.com', password: 'wrong-pass' } });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error, 'Wrong email or password');
  const inj = await api('/auth/login', { method: 'POST', body: { email: { $gt: '' }, password: { $gt: '' } } });
  assert.equal(inj.status, 401);
});

test('protected routes: 401 without/with bad token, 403 for wrong role', async () => {
  assert.equal((await api('/shops/mine')).status, 401);
  assert.equal((await api('/shops/mine', { token: 'garbage' })).status, 401);
  const c = await signup('customer');
  const r = await api('/shops', { method: 'POST', token: c.token, body: { name: 'X', lat: 28, lng: 77 } });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Not allowed for your role');
  assert.equal((await api('/admin/stats', { token: c.token })).status, 403);
});

test('blocked users lose access immediately and cannot log in', async () => {
  const c = await signup('customer');
  await User.updateOne({ email: c.email }, { blocked: true });
  assert.equal((await api('/auth/me', { token: c.token })).status, 403);
  const l = await api('/auth/login', { method: 'POST', body: { email: c.email, password: 'secret123' } });
  assert.equal(l.status, 403);
});

test('profile update and password change', async () => {
  const c = await signup('customer');
  const p = await api('/auth/me', { method: 'PATCH', token: c.token, body: { name: 'New Name', phone: '9999999999' } });
  assert.equal(p.body.user.name, 'New Name');
  assert.equal((await api('/auth/password', { method: 'POST', token: c.token, body: { current: 'nope', next: 'newsecret' } })).status, 401);
  assert.equal((await api('/auth/password', { method: 'POST', token: c.token, body: { current: 'secret123', next: 'newsecret' } })).status, 200);
  assert.equal((await api('/auth/login', { method: 'POST', body: { email: c.email, password: 'newsecret' } })).status, 200);
});

test('admin can log in (created out-of-band)', async () => {
  const a = await makeAdmin();
  assert.equal(a.user.role, 'admin');
  assert.equal((await api('/admin/stats', { token: a.token })).status, 200);
});
