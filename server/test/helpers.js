import './env.js';
import http from 'node:http';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { initSocket } from '../src/socket.js';
import { ensureIndexes, User } from '../src/models/index.js';

let server, base;

export async function start() {
  await mongoose.connect(process.env.MONGO_URI);
  await mongoose.connection.dropDatabase();
  await ensureIndexes();
  server = http.createServer(createApp());
  initSocket(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  return base;
}

export async function stop() {
  await new Promise(r => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

export const url = () => base;

/** Minimal API client: returns { status, body }. */
export async function api(path, { method = 'GET', body, token } = {}) {
  const r = await fetch(base + '/api' + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

let n = 0;
export async function signup(role, extra = {}) {
  const email = `${role}${++n}_${Date.now()}@test.in`;
  const r = await api('/auth/register', { method: 'POST', body: { name: `${role} ${n}`, email, password: 'secret123', role, ...extra } });
  if (r.status !== 201) throw new Error('signup failed: ' + JSON.stringify(r.body));
  return { token: r.body.token, user: r.body.user, email };
}

export async function makeAdmin() {
  const email = `admin${++n}@test.in`;
  await User.create({ name: 'Admin', email, role: 'admin', password: await bcrypt.hash('secret123', 10) });
  const r = await api('/auth/login', { method: 'POST', body: { email, password: 'secret123' } });
  return { token: r.body.token, user: r.body.user };
}

/** Shopkeeper with a shop at (lat,lng) and some products. */
export async function makeShop({ lat = 28.4595, lng = 77.0266, name = 'Test Store', products = [], shop = {} } = {}) {
  const owner = await signup('shopkeeper');
  const s = await api('/shops', { method: 'POST', token: owner.token, body: { name, address: 'Sector 14, Gurugram', lat, lng, hours: { open: '00:00', close: '00:00' }, ...shop } }); // 00:00-00:00 = open 24h, so tests never depend on the clock
  if (s.status !== 201) throw new Error('shop failed: ' + JSON.stringify(s.body));
  const prods = [];
  for (const p of products) {
    const r = await api('/products', { method: 'POST', token: owner.token, body: p });
    if (r.status > 201) throw new Error('product failed: ' + JSON.stringify(r.body));
    prods.push(r.body);
  }
  return { owner, shop: s.body, products: prods };
}
