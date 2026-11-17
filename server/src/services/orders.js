import { Order, Product, Shop, User } from '../models/index.js';
import { config, ORDER_FLOW } from '../config.js';
import { encryptJSON, decryptJSON } from '../utils/crypto.js';
import { fail } from '../utils/http.js';
import { coarse, haversine } from '../utils/geo.js';
import { logStock, notifyStock } from './inventory.js';
import { emitUser } from '../socket.js';
import { refundRazorpay } from './payments.js';

const rand4 = () => Math.random().toString(36).slice(2, 6).toUpperCase();
const stamp = (d = new Date()) => `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

/**
 * Atomically take stock for every line. Each line uses ONE findOneAndUpdate guarded by `qty >= wanted`,
 * so two buyers can never take the last unit. If a later line fails, earlier lines are rolled back.
 */
export async function reserveStock(shopId, lines) {
  const taken = [];
  try {
    for (const l of lines) {
      const p = await Product.findOneAndUpdate(
        { _id: l.productId, shop: shopId, qty: { $gte: l.qty } },
        { $inc: { qty: -l.qty } }, { new: true },
      );
      if (!p) {
        const cur = await Product.findOne({ _id: l.productId, shop: shopId }).select('name qty').lean();
        if (!cur) throw fail(404, 'An item in your cart is no longer sold by this shop');
        throw fail(409, cur.qty === 0 ? 'Sorry, this item just went out of stock' : `Only ${cur.qty} left of ${cur.name}`);
      }
      taken.push({ p, qty: l.qty });
    }
  } catch (e) {
    for (const t of taken) await Product.updateOne({ _id: t.p._id }, { $inc: { qty: t.qty } });
    throw e;
  }
  for (const t of taken) { await logStock(t.p, -t.qty, 'sale'); notifyStock(t.p); }
  return taken.map(t => ({ product: t.p._id, name: t.p.name, sku: t.p.sku, price: t.p.price, qty: t.qty }));
}

/** Put stock back (cancelled orders). */
export async function restock(order) {
  for (const it of order.items) {
    const p = await Product.findOneAndUpdate({ _id: it.product }, { $inc: { qty: it.qty } }, { new: true });
    if (p) { await logStock(p, it.qty, 'cancel'); notifyStock(p); }
  }
}

export async function uniqueOrderNo() {
  for (let i = 0; i < 6; i++) {
    const no = `VS${stamp()}-${rand4()}`;
    if (!(await Order.exists({ orderNo: no }))) return no;
  }
  return `VS${stamp()}-${Date.now().toString(36).toUpperCase()}`;
}

export function deliveryFee(shop, subtotal) {
  const d = shop.delivery || {};
  return d.freeAbove > 0 && subtotal >= d.freeAbove ? 0 : d.fee || 0;
}

/** Validates the delivery request and returns the encrypted blob + fee. */
export function prepareDelivery(shop, subtotal, input = {}) {
  const d = shop.delivery || {};
  if (!d.enabled) throw fail(400, 'This shop does not offer delivery');
  const address = String(input.address || '').trim();
  const lat = +input.lat, lng = +input.lng;
  if (address.length < 6) throw fail(400, 'Enter your delivery address');
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw fail(400, 'Tap the map to mark your delivery spot');
  const [sLng, sLat] = shop.location.coordinates;
  const km = haversine(sLat, sLng, lat, lng) / 1000;
  if (km > d.radiusKm) throw fail(400, `This shop delivers within ${d.radiusKm} km. You are ${km.toFixed(1)} km away.`);
  if (d.minOrder > 0 && subtotal < d.minOrder) throw fail(400, `Minimum order for delivery is ₹${d.minOrder}`);
  const phone = String(input.phone || '').trim().slice(0, 20);
  return { enc: encryptJSON({ address: address.slice(0, 200), lat: coarse(lat), lng: coarse(lng), phone }), fee: deliveryFee(shop, subtotal) };
}

/** Cancel an order once, restock it and refund an online payment. Safe to call repeatedly. */
export async function cancelOrder(orderId, reason) {
  const o = await Order.findOneAndUpdate(
    { _id: orderId, status: { $in: ['placed', 'accepted', 'ready', 'out_for_delivery'] } },
    { $set: { status: 'cancelled', cancelReason: reason || '' }, $push: { history: { status: 'cancelled', at: new Date() } } },
    { new: true },
  );
  if (!o) return null;
  await restock(o);
  if (o.payment.status === 'paid' && o.payment.provider !== 'cash' && o.payment.provider !== 'counter') {
    try {
      if (o.payment.provider === 'razorpay' && o.payment.providerPaymentId) await refundRazorpay(o.payment.providerPaymentId, o.total);
      o.payment.status = 'refunded';
    } catch { o.payment.detail = (o.payment.detail || '') + ' · refund needs manual action'; }
    await o.save();
  } else if (o.payment.status === 'pending') {
    o.payment.status = 'failed'; await o.save();
  }
  return o;
}

/** Next allowed status for an order, or null at the end of the flow. */
export const nextStatus = o => {
  const flow = ORDER_FLOW[o.fulfilment] || ORDER_FLOW.pickup;
  const i = flow.indexOf(o.status);
  return i >= 0 && i < flow.length - 1 ? flow[i + 1] : null;
};

/** Order -> API shape. Delivery details are only decrypted for the people involved. */
export async function present(o, { withDelivery = false } = {}) {
  const obj = o.toObject ? o.toObject() : o;
  const enc = obj.delivery?.enc;
  const out = { ...obj, id: String(obj._id), delivery: null, deliveryErased: !!obj.delivery?.scrubbedAt, next: nextStatus(obj) };
  if (withDelivery && enc) out.delivery = decryptJSON(enc);
  delete out.__v;
  return out;
}

export function notifyOrder(o, event = 'order:update') {
  const payload = { id: String(o._id), orderNo: o.orderNo, status: o.status, payment: o.payment?.status, shop: String(o.shop) };
  emitUser(o.customer && String(o.customer), event, payload);
  Shop.findById(o.shop).select('owner').lean().then(s => s && emitUser(String(s.owner), event, payload)).catch(() => {});
}

/* ---------------- Background jobs ---------------- */
export async function cancelUnpaidOrders() {
  const cutoff = new Date(Date.now() - config.unpaidOrderMinutes * 60_000);
  const stale = await Order.find({ payMode: { $in: ['UPI', 'Card'] }, 'payment.status': 'pending', status: 'placed', createdAt: { $lt: cutoff } }).select('_id').lean();
  for (const s of stale) {
    const o = await cancelOrder(s._id, 'Payment was not completed in time');
    if (o) notifyOrder(o);
  }
  return stale.length;
}

/** Privacy: erase delivery address/coordinates of finished orders after the retention period. */
export async function scrubLocations(days = config.retentionDays) {
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const r = await Order.updateMany(
    { status: { $in: ['completed', 'cancelled'] }, updatedAt: { $lt: cutoff }, 'delivery.enc': { $ne: null } },
    { $set: { 'delivery.enc': null, 'delivery.scrubbedAt': new Date() } },
  );
  return r.modifiedCount || 0;
}

export function startJobs() {
  const run = fn => () => fn().catch(e => console.error('job failed:', e.message));
  const a = setInterval(run(cancelUnpaidOrders), 60_000);
  const b = setInterval(run(scrubLocations), 30 * 60_000);
  setTimeout(run(scrubLocations), 5_000);
  a.unref(); b.unref();
  return () => { clearInterval(a); clearInterval(b); };
}

export const customerLabel = async id => (id ? (await User.findById(id).select('name').lean())?.name || '' : '');
