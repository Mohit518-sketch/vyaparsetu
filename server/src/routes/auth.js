import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../models/index.js';
import { auth, sign, publicUser } from '../middleware/auth.js';
import { wrap, fail, str } from '../utils/http.js';

const r = Router();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

r.post('/register', wrap(async (req, res) => {
  const b = req.body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  if (!name || !email || password.length < 6) throw fail(400, 'Name, email and a 6+ character password are required');
  if (!EMAIL.test(email)) throw fail(400, 'Enter a valid email address');
  if (!['shopkeeper', 'customer'].includes(b.role)) throw fail(400, 'Choose a role'); // admin accounts cannot be self-registered
  if (await User.exists({ email })) throw fail(409, 'Email already registered');
  const u = await User.create({ name: name.slice(0, 80), email, role: b.role, phone: str(b.phone, { max: 20, name: 'Phone' }), password: await bcrypt.hash(password, 10) });
  res.status(201).json({ token: sign(u), user: publicUser(u) });
}));

r.post('/login', wrap(async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const u = email && (await User.findOne({ email }));
  if (!u || !(await bcrypt.compare(password, u.password))) throw fail(401, 'Wrong email or password');
  if (u.blocked) throw fail(403, 'This account has been blocked. Contact support.');
  res.json({ token: sign(u), user: publicUser(u) });
}));

r.get('/me', auth(), wrap(async (req, res) => res.json({ user: publicUser(await User.findById(req.user.id)) })));

r.patch('/me', auth(), wrap(async (req, res) => {
  const u = await User.findById(req.user.id);
  if (req.body.name !== undefined) u.name = str(req.body.name, { max: 80, min: 1, name: 'Name', required: true });
  if (req.body.phone !== undefined) u.phone = str(req.body.phone, { max: 20, name: 'Phone' });
  await u.save();
  res.json({ user: publicUser(u) });
}));

r.post('/password', auth(), wrap(async (req, res) => {
  const { current, next } = req.body || {};
  const u = await User.findById(req.user.id);
  if (typeof current !== 'string' || !(await bcrypt.compare(current, u.password))) throw fail(401, 'Current password is wrong');
  if (typeof next !== 'string' || next.length < 6) throw fail(400, 'New password must be at least 6 characters');
  u.password = await bcrypt.hash(next, 10);
  await u.save();
  res.json({ ok: true });
}));

export default r;
