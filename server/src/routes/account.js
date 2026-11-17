import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User, Shop, Product, Order, StockLog } from '../models/index.js';
import { auth } from '../middleware/auth.js';
import { wrap, fail } from '../utils/http.js';
import { present } from '../services/orders.js';

const r = Router();

/** Right to access: everything stored about the logged-in user, as JSON. */
r.get('/export', auth(), wrap(async (req, res) => {
  const user = await User.findById(req.user.id).select('-password').lean();
  const data = { exportedAt: new Date().toISOString(), user };
  if (req.user.role === 'shopkeeper') {
    data.shop = await Shop.findOne({ owner: req.user.id }).lean();
    data.products = data.shop ? await Product.find({ shop: data.shop._id }).lean() : [];
    data.orders = data.shop ? await Promise.all((await Order.find({ shop: data.shop._id }).lean()).map(o => present(o))) : [];
  } else if (req.user.role === 'customer') {
    data.orders = await Promise.all((await Order.find({ customer: req.user.id })).map(o => present(o, { withDelivery: true })));
  }
  res.set('Content-Disposition', 'attachment; filename="vyaparsetu-my-data.json"');
  res.json(data);
}));

/** Right to erasure: removes the account. Customer orders stay for the shop's records but lose all personal data. */
r.delete('/', auth(), wrap(async (req, res) => {
  const u = await User.findById(req.user.id);
  if (u.role === 'admin') throw fail(400, 'Admin accounts cannot be deleted here');
  if (typeof req.body?.password !== 'string' || !(await bcrypt.compare(req.body.password, u.password))) throw fail(401, 'Password is incorrect');

  if (u.role === 'customer') {
    const open = await Order.countDocuments({ customer: u._id, status: { $in: ['placed', 'accepted', 'ready', 'out_for_delivery'] } });
    if (open) throw fail(409, 'You still have active orders. Cancel them or wait until they are completed.');
    await Order.updateMany({ customer: u._id }, { $set: { customer: null, customerName: 'Deleted user', 'delivery.enc': null, 'delivery.scrubbedAt': new Date(), note: '' } });
  } else {
    const shop = await Shop.findOne({ owner: u._id });
    if (shop) {
      const open = await Order.countDocuments({ shop: shop._id, status: { $in: ['placed', 'accepted', 'ready', 'out_for_delivery'] } });
      if (open) throw fail(409, 'You still have active orders. Complete or cancel them first.');
      await Promise.all([Product.deleteMany({ shop: shop._id }), StockLog.deleteMany({ shop: shop._id }), Order.deleteMany({ shop: shop._id }), shop.deleteOne()]);
    }
  }
  await u.deleteOne();
  res.json({ ok: true });
}));

export default r;
