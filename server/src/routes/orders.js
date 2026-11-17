import { Router } from 'express';
import { Order, Shop, Product } from '../models/index.js';
import { auth } from '../middleware/auth.js';
import { wrap, fail, str, numIn, needId, isId } from '../utils/http.js';
import { PAY_MODES } from '../config.js';
import { openNow } from '../utils/geo.js';
import { provider } from '../services/payments.js';
import {
  reserveStock, uniqueOrderNo, prepareDelivery, cancelOrder, present, nextStatus, notifyOrder,
} from '../services/orders.js';

const r = Router();
const ACTIVE = ['placed', 'accepted', 'ready', 'out_for_delivery'];

/** Accepts { items:[{productId, qty}] } or the original single-item form { productId }. */
function readLines(b) {
  let items = Array.isArray(b.items) ? b.items : b.productId ? [{ productId: b.productId, qty: 1 }] : [];
  if (!items.length) throw fail(400, 'Your cart is empty');
  if (items.length > 40) throw fail(400, 'Too many items in one order');
  const merged = new Map();
  for (const it of items) {
    const id = needId(String(it?.productId ?? ''), 'product id');
    const qty = numIn(it.qty ?? 1, { min: 1, max: 500, int: true, name: 'Quantity' });
    merged.set(id, (merged.get(id) || 0) + qty);
  }
  return [...merged].map(([productId, qty]) => ({ productId, qty }));
}

const sumItems = items => items.reduce((s, i) => s + i.price * i.qty, 0);

/* ---------- Customer: place an order (cart checkout) ---------- */
r.post('/', auth('customer'), wrap(async (req, res) => {
  const b = req.body || {};
  if (!PAY_MODES.includes(b.payMode)) throw fail(400, 'Select a payment mode');
  const fulfilment = b.fulfilment === 'delivery' ? 'delivery' : 'pickup';
  const lines = readLines(b);

  const first = await Product.findById(lines[0].productId).select('shop').lean();
  if (!first) throw fail(404, 'An item in your cart is no longer sold by this shop');
  const shop = await Shop.findById(first.shop);
  if (!shop || shop.status !== 'active') throw fail(409, 'This shop is not accepting orders right now');
  if (!openNow(shop)) throw fail(409, `${shop.name} is closed right now`);

  // Delivery rules are checked against current prices BEFORE stock is taken.
  let delivery = null, fee = 0;
  if (fulfilment === 'delivery') {
    const prods = await Product.find({ _id: { $in: lines.map(l => l.productId) }, shop: shop._id }).select('price').lean();
    const est = lines.reduce((s, l) => s + (prods.find(p => String(p._id) === l.productId)?.price || 0) * l.qty, 0);
    ({ enc: delivery, fee } = prepareDelivery(shop, est, b.delivery));
  }

  const items = await reserveStock(shop._id, lines); // atomic, rolls back on failure
  const subtotal = sumItems(items);
  if (fulfilment === 'delivery') fee = prepareDelivery(shop, subtotal, b.delivery).fee; // final fee on real prices

  const online = payMode => payMode !== 'Cash';
  const order = await Order.create({
    orderNo: await uniqueOrderNo(), shop: shop._id, customer: req.user.id, customerName: req.user.name,
    items, subtotal, deliveryFee: fee, total: subtotal + fee, fulfilment, payMode: b.payMode,
    payment: { status: 'pending', provider: online(b.payMode) ? provider() : 'cash' },
    note: str(b.note, { max: 200 }),
    delivery: { enc: delivery },
    history: [{ status: 'placed', at: new Date() }],
  });
  notifyOrder(order, 'order:new');
  res.status(201).json(await present(order, { withDelivery: true }));
}));

/* ---------- Shopkeeper: counter billing for walk-in customers ---------- */
r.post('/bill', auth('shopkeeper'), wrap(async (req, res) => {
  const b = req.body || {};
  if (!PAY_MODES.includes(b.payMode)) throw fail(400, 'Select a payment mode');
  const shop = (await Shop.findOne({ owner: req.user.id })) || (() => { throw fail(400, 'Register your shop first'); })();
  const items = await reserveStock(shop._id, readLines(b));
  const subtotal = sumItems(items);
  const now = new Date();
  const order = await Order.create({
    orderNo: await uniqueOrderNo(), shop: shop._id, customer: null, customerName: str(b.customerName, { max: 60 }) || 'Walk-in customer',
    items, subtotal, deliveryFee: 0, total: subtotal, fulfilment: 'counter', payMode: b.payMode,
    payment: { status: 'paid', provider: 'counter', paidAt: now, detail: b.payMode === 'Cash' ? 'Cash at counter' : `${b.payMode} at counter` },
    status: 'completed', history: [{ status: 'completed', at: now }],
  });
  notifyOrder(order, 'order:new');
  res.status(201).json(await present(order));
}));

/* ---------- Lists: role-aware ---------- */
r.get('/mine', auth('customer', 'shopkeeper'), wrap(async (req, res) => {
  const limit = Math.min(+req.query.limit || 30, 100);
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const f = {};
  if (req.user.role === 'customer') f.customer = req.user.id;
  else {
    const shop = await Shop.findOne({ owner: req.user.id }).select('_id').lean();
    if (!shop) return res.json([]);
    f.shop = shop._id;
  }
  if (status === 'active') f.status = { $in: ACTIVE };
  else if (['placed', 'accepted', 'ready', 'out_for_delivery', 'completed', 'cancelled'].includes(status)) f.status = status;
  const q = Order.find(f).sort('-createdAt').limit(limit);
  if (req.user.role === 'customer') q.populate('shop', 'name address phone location');
  const orders = await q;
  res.json(await Promise.all(orders.map(o => present(o, { withDelivery: true }))));
}));

r.get('/:id', auth(), wrap(async (req, res) => {
  if (!isId(req.params.id)) throw fail(400, 'Invalid order id');
  const o = await Order.findById(req.params.id).populate('shop', 'name address phone location owner delivery');
  if (!o) throw fail(404, 'Order not found');
  const isOwner = req.user.role === 'shopkeeper' && String(o.shop.owner) === req.user.id;
  const isBuyer = o.customer && String(o.customer) === req.user.id;
  if (!isOwner && !isBuyer && req.user.role !== 'admin') throw fail(403, 'Not allowed for your role');
  const out = await present(o, { withDelivery: isOwner || isBuyer });
  delete out.shop.owner;
  res.json(out);
}));

/* ---------- Shopkeeper: move an order to its next step ---------- */
r.patch('/:id/status', auth('shopkeeper'), wrap(async (req, res) => {
  const shop = await Shop.findOne({ owner: req.user.id }).select('_id').lean();
  const o = shop && (await Order.findOne({ _id: needId(req.params.id, 'order id'), shop: shop._id }));
  if (!o) throw fail(404, 'Order not found');
  const next = nextStatus(o);
  if (!next) throw fail(409, `Order is already ${o.status}`);
  if (req.body?.status && req.body.status !== next) throw fail(409, `Next step for this order is "${next}"`);
  if (o.payMode !== 'Cash' && o.payment.status !== 'paid') throw fail(409, 'Payment is still pending for this order');

  const updated = await Order.findOneAndUpdate(
    { _id: o._id, status: o.status },
    { $set: { status: next, ...(next === 'completed' && o.payment.status !== 'paid' ? { 'payment.status': 'paid', 'payment.paidAt': new Date(), 'payment.detail': 'Cash collected' } : {}) },
      $push: { history: { status: next, at: new Date() } } },
    { new: true },
  );
  if (!updated) throw fail(409, 'Order was just updated. Refresh and try again.');
  notifyOrder(updated);
  res.json(await present(updated, { withDelivery: true }));
}));

/* ---------- Cancel (customer while still "placed"; shopkeeper until completed) ---------- */
r.post('/:id/cancel', auth('customer', 'shopkeeper'), wrap(async (req, res) => {
  const o = await Order.findById(needId(req.params.id, 'order id')).populate('shop', 'owner');
  if (!o) throw fail(404, 'Order not found');
  const byShop = req.user.role === 'shopkeeper';
  if (byShop ? String(o.shop.owner) !== req.user.id : String(o.customer) !== req.user.id) throw fail(404, 'Order not found');
  if (!byShop && o.status !== 'placed') throw fail(409, 'The shop has already accepted this order. Please call the shop to cancel.');
  const done = await cancelOrder(o._id, str(req.body?.reason, { max: 120 }) || (byShop ? 'Cancelled by the shop' : 'Cancelled by the customer'));
  if (!done) throw fail(409, `Order is already ${o.status}`);
  notifyOrder(done);
  res.json(await present(done, { withDelivery: true }));
}));

export default r;
