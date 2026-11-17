import { Router } from 'express';
import { User, Shop, Product, Order, StockLog } from '../models/index.js';
import { auth } from '../middleware/auth.js';
import { wrap, fail, str, needId, escapeRx } from '../utils/http.js';

const r = Router();
r.use(auth('admin'));

r.get('/stats', wrap(async (_req, res) => {
  const week = new Date(Date.now() - 7 * 86_400_000);
  const [users, shops, products, orders, rev, week7, signups] = await Promise.all([
    User.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }]),
    Shop.aggregate([{ $group: { _id: '$status', n: { $sum: 1 }, verified: { $sum: { $cond: ['$verified', 1, 0] } } } }]),
    Product.countDocuments(),
    Order.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Order.aggregate([{ $match: { status: { $ne: 'cancelled' }, $or: [{ status: 'completed' }, { 'payment.status': 'paid' }] } }, { $group: { _id: null, total: { $sum: '$total' } } }]),
    Order.aggregate([{ $match: { createdAt: { $gte: week }, status: { $ne: 'cancelled' } } }, { $group: { _id: null, n: { $sum: 1 }, total: { $sum: '$total' } } }]),
    User.countDocuments({ createdAt: { $gte: week } }),
  ]);
  const by = (arr, k = 'n') => Object.fromEntries(arr.map(x => [x._id, x[k]]));
  res.json({
    users: { customer: 0, shopkeeper: 0, admin: 0, ...by(users) },
    shops: { active: 0, suspended: 0, ...by(shops), verified: shops.reduce((s, x) => s + x.verified, 0) },
    products,
    orders: { total: orders.reduce((s, x) => s + x.n, 0), ...by(orders) },
    revenue: rev[0]?.total || 0,
    last7days: { orders: week7[0]?.n || 0, revenue: week7[0]?.total || 0, signups },
  });
}));

r.get('/users', wrap(async (req, res) => {
  const f = {};
  const q = str(req.query.q, { max: 60 });
  if (q) f.$or = [{ name: { $regex: escapeRx(q), $options: 'i' } }, { email: { $regex: escapeRx(q), $options: 'i' } }];
  if (['customer', 'shopkeeper', 'admin'].includes(req.query.role)) f.role = req.query.role;
  res.json(await User.find(f).select('-password').sort('-createdAt').limit(100).lean());
}));

r.patch('/users/:id', wrap(async (req, res) => {
  const id = needId(req.params.id, 'user id');
  if (id === req.user.id) throw fail(400, 'You cannot block your own account');
  const u = await User.findById(id);
  if (!u) throw fail(404, 'User not found');
  if (u.role === 'admin') throw fail(400, 'Admin accounts cannot be changed here');
  u.blocked = !!req.body?.blocked;
  await u.save();
  res.json({ ...u.toObject(), password: undefined });
}));

r.delete('/users/:id', wrap(async (req, res) => {
  const u = await User.findById(needId(req.params.id, 'user id'));
  if (!u) throw fail(404, 'User not found');
  if (u.role === 'admin') throw fail(400, 'Admin accounts cannot be deleted here');
  if (u.role === 'shopkeeper') {
    const s = await Shop.findOne({ owner: u._id });
    if (s) await Promise.all([Product.deleteMany({ shop: s._id }), StockLog.deleteMany({ shop: s._id }), Order.deleteMany({ shop: s._id }), s.deleteOne()]);
  } else {
    await Order.updateMany({ customer: u._id }, { $set: { customer: null, customerName: 'Deleted user', 'delivery.enc': null, 'delivery.scrubbedAt': new Date() } });
  }
  await u.deleteOne();
  res.json({ ok: true });
}));

r.get('/shops', wrap(async (req, res) => {
  const f = {};
  const q = str(req.query.q, { max: 60 });
  if (q) f.name = { $regex: escapeRx(q), $options: 'i' };
  const shops = await Shop.find(f).populate('owner', 'name email blocked').sort('-createdAt').limit(100).lean();
  const counts = await Product.aggregate([{ $match: { shop: { $in: shops.map(s => s._id) } } }, { $group: { _id: '$shop', n: { $sum: 1 } } }]);
  const cm = new Map(counts.map(c => [String(c._id), c.n]));
  res.json(shops.map(s => ({ ...s, productCount: cm.get(String(s._id)) || 0 })));
}));

r.patch('/shops/:id', wrap(async (req, res) => {
  const set = {};
  if (req.body?.verified !== undefined) set.verified = !!req.body.verified;
  if (req.body?.status !== undefined) {
    if (!['active', 'suspended'].includes(req.body.status)) throw fail(400, 'Status must be active or suspended');
    set.status = req.body.status;
  }
  const s = await Shop.findByIdAndUpdate(needId(req.params.id, 'shop id'), { $set: set }, { new: true });
  if (!s) throw fail(404, 'Shop not found');
  res.json(s);
}));

r.get('/orders', wrap(async (_req, res) => {
  const orders = await Order.find().sort('-createdAt').limit(60).populate('shop', 'name').select('-delivery').lean();
  res.json(orders);
}));

export default r;
