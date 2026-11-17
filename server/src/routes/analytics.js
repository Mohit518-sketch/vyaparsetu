import { Router } from 'express';
import { Shop, Product, Order, StockLog } from '../models/index.js';
import { auth } from '../middleware/auth.js';
import { wrap, fail, needId } from '../utils/http.js';
import { config } from '../config.js';

const r = Router();
const DAY = 86_400_000;

const myShop = async uid => (await Shop.findOne({ owner: uid }).select('_id').lean()) || Promise.reject(fail(400, 'Register your shop first'));

/** YYYY-MM-DD in the shop's timezone for the last `days` days (oldest first). */
function dayKeys(days) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return Array.from({ length: days }, (_, i) => f.format(new Date(Date.now() - (days - 1 - i) * DAY)));
}
const dayExpr = field => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone: config.timezone } });

// Counted as a sale: not cancelled, and either completed or paid.
const SOLD = { status: { $ne: 'cancelled' }, $or: [{ status: 'completed' }, { 'payment.status': 'paid' }] };

/**
 * Shopkeeper analytics.
 *  - inventory: total products, inventory value, low-stock and out-of-stock counts
 *  - sales: revenue, orders, average order, best sellers, daily sales, payment-mode split
 *  - stock: units in/out per day, reorder suggestions from the recent sales rate
 */
r.get('/mine', auth('shopkeeper'), wrap(async (req, res) => {
  const shop = await myShop(req.user.id);
  const days = Math.min(Math.max(parseInt(req.query.days) || 14, 7), 90);
  const since = new Date(Date.now() - days * DAY);

  const [products, byDay, best, modes, totals, flow, velocity, open] = await Promise.all([
    Product.find({ shop: shop._id }).select('name qty price lowStockAt category').lean(),
    Order.aggregate([{ $match: { shop: shop._id, createdAt: { $gte: since }, ...SOLD } },
      { $group: { _id: dayExpr('$createdAt'), revenue: { $sum: '$total' }, orders: { $sum: 1 } } }]),
    Order.aggregate([{ $match: { shop: shop._id, createdAt: { $gte: since }, ...SOLD } }, { $unwind: '$items' },
      { $group: { _id: '$items.name', units: { $sum: '$items.qty' }, revenue: { $sum: { $multiply: ['$items.price', '$items.qty'] } } } },
      { $sort: { units: -1, revenue: -1 } }, { $limit: 6 }]),
    Order.aggregate([{ $match: { shop: shop._id, createdAt: { $gte: since }, ...SOLD } },
      { $group: { _id: '$payMode', count: { $sum: 1 }, amount: { $sum: '$total' } } }]),
    Order.aggregate([{ $match: { shop: shop._id, createdAt: { $gte: since }, ...SOLD } },
      { $group: { _id: null, revenue: { $sum: '$total' }, orders: { $sum: 1 }, units: { $sum: { $sum: '$items.qty' } } } }]),
    StockLog.aggregate([{ $match: { shop: shop._id, createdAt: { $gte: since } } },
      { $group: { _id: dayExpr('$createdAt'),
          added: { $sum: { $cond: [{ $gt: ['$delta', 0] }, '$delta', 0] } },
          sold: { $sum: { $cond: [{ $eq: ['$reason', 'sale'] }, { $multiply: ['$delta', -1] }, 0] } } } }]),
    Order.aggregate([{ $match: { shop: shop._id, createdAt: { $gte: new Date(Date.now() - 14 * DAY) }, ...SOLD } }, { $unwind: '$items' },
      { $group: { _id: '$items.product', units: { $sum: '$items.qty' } } }]),
    Order.countDocuments({ shop: shop._id, status: { $in: ['placed', 'accepted', 'ready', 'out_for_delivery'] } }),
  ]);

  const inventory = {
    totalProducts: products.length,
    totalUnits: products.reduce((s, p) => s + p.qty, 0),
    inventoryValue: Math.round(products.reduce((s, p) => s + p.qty * p.price, 0) * 100) / 100,
    lowStock: products.filter(p => p.qty > 0 && p.qty <= (p.lowStockAt ?? 5)).length,
    outOfStock: products.filter(p => p.qty === 0).length,
  };

  const keys = dayKeys(days);
  const sm = new Map(byDay.map(d => [d._id, d])), fm = new Map(flow.map(d => [d._id, d]));
  const t = totals[0] || { revenue: 0, orders: 0, units: 0 };
  const today = sm.get(keys[keys.length - 1]) || { revenue: 0, orders: 0 };

  const vel = new Map(velocity.map(v => [String(v._id), v.units / 14]));
  const reorder = products
    .map(p => { const v = vel.get(String(p._id)) || 0; return { id: p._id, name: p.name, qty: p.qty, perDay: +v.toFixed(2), daysLeft: v > 0 ? +(p.qty / v).toFixed(1) : null, suggest: Math.max(0, Math.ceil(v * 14 - p.qty)) }; })
    .filter(p => (p.daysLeft !== null && p.daysLeft < 7) || (p.qty <= 5 && p.perDay > 0))
    .sort((a, b) => (a.daysLeft ?? 99) - (b.daysLeft ?? 99)).slice(0, 8);

  res.json({
    days, inventory, openOrders: open,
    sales: { revenue: t.revenue, orders: t.orders, units: t.units, avgOrder: t.orders ? Math.round(t.revenue / t.orders) : 0, todayRevenue: today.revenue, todayOrders: today.orders },
    salesByDay: keys.map(k => ({ date: k, revenue: sm.get(k)?.revenue || 0, orders: sm.get(k)?.orders || 0 })),
    stockFlow: keys.map(k => ({ date: k, added: fm.get(k)?.added || 0, sold: fm.get(k)?.sold || 0 })),
    bestSellers: best.map(b => ({ name: b._id, units: b.units, revenue: b.revenue })),
    payModes: modes.map(m => ({ mode: m._id, count: m.count, amount: m.amount })),
    reorder,
  });
}));

/** Daily closing stock of one product (stock trend), reconstructed from the stock log. */
r.get('/stock/:productId', auth('shopkeeper'), wrap(async (req, res) => {
  const shop = await myShop(req.user.id);
  const p = await Product.findOne({ _id: needId(req.params.productId, 'product id'), shop: shop._id }).select('name qty').lean();
  if (!p) throw fail(404, 'Product not found');
  const days = Math.min(Math.max(parseInt(req.query.days) || 30, 7), 90);
  const since = new Date(Date.now() - days * DAY);
  const [rows, before] = await Promise.all([
    StockLog.aggregate([{ $match: { product: p._id, createdAt: { $gte: since } } }, { $sort: { createdAt: 1 } },
      { $group: { _id: dayExpr('$createdAt'), close: { $last: '$qtyAfter' } } }]),
    StockLog.findOne({ product: p._id, createdAt: { $lt: since } }).sort('-createdAt').select('qtyAfter').lean(),
  ]);
  const m = new Map(rows.map(x => [x._id, x.close]));
  let last = before?.qtyAfter ?? (rows.length ? undefined : p.qty);
  const series = dayKeys(days).map(date => {
    if (m.has(date)) last = m.get(date);
    return { date, qty: last ?? null };
  });
  const firstKnown = series.find(s => s.qty !== null)?.qty ?? p.qty;
  res.json({ product: { id: p._id, name: p.name, qty: p.qty }, series: series.map(s => ({ ...s, qty: s.qty ?? firstKnown })) });
}));

export default r;
