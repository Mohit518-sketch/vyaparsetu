import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { start, stop, api, signup, makeShop } from './helpers.js';
import { Order, Product, StockLog } from '../src/models/index.js';
import { cancelUnpaidOrders, scrubLocations } from '../src/services/orders.js';

let s, cust, cust2, ids = {};
const prod = name => s.products.find(p => p.name === name)._id;
const stockOf = async name => (await Product.findById(prod(name))).qty;

before(async () => {
  await start();
  s = await makeShop({
    name: 'Riya General Store', lat: 28.4595, lng: 77.0266,
    shop: { delivery: { enabled: true, radiusKm: 3, fee: 20, freeAbove: 300, minOrder: 50 } },
    products: [
      { name: 'Parle-G Biscuit 400g', price: 40, qty: 24, category: 'Snacks' },
      { name: 'Maggi Noodles 70g', price: 14, qty: 1, category: 'Snacks' },
      { name: 'Tata Salt 1kg', price: 28, qty: 40, category: 'Grocery' },
      { name: 'Local Masala 200g', price: 85, qty: 0, category: 'Grocery' },
    ],
  });
  cust = await signup('customer'); cust2 = await signup('customer');
});
after(stop);

test('original single-item order: payMode required; stock -1; order saved with payment mode', async () => {
  const noMode = await api('/orders', { method: 'POST', token: cust.token, body: { productId: prod('Parle-G Biscuit 400g') } });
  assert.equal(noMode.status, 400);
  assert.equal(noMode.body.error, 'Select a payment mode');
  const r = await api('/orders', { method: 'POST', token: cust.token, body: { productId: prod('Parle-G Biscuit 400g'), payMode: 'Cash' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.total, 40);
  assert.equal(r.body.payMode, 'Cash');
  assert.match(r.body.orderNo, /^VS\d{6}-[A-Z0-9]+$/);
  assert.equal(await stockOf('Parle-G Biscuit 400g'), 23);
  assert.equal((await api('/orders', { method: 'POST', token: s.owner.token, body: { productId: prod('Tata Salt 1kg'), payMode: 'Cash' } })).status, 403, 'shopkeepers cannot buy');
});

test('out of stock -> 409 with the report message', async () => {
  const r = await api('/orders', { method: 'POST', token: cust.token, body: { productId: prod('Local Masala 200g'), payMode: 'Cash' } });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'Sorry, this item just went out of stock');
});

test('LAST UNIT CANNOT BE SOLD TWICE: 10 simultaneous buyers, exactly one wins', async () => {
  const buyers = await Promise.all(Array.from({ length: 9 }, () => signup('customer')));
  const results = await Promise.all([cust, ...buyers].map(b => api('/orders', { method: 'POST', token: b.token, body: { productId: prod('Maggi Noodles 70g'), payMode: 'Cash' } })));
  const codes = results.map(r => r.status).sort();
  assert.equal(codes.filter(c => c === 201).length, 1, JSON.stringify(codes));
  assert.equal(codes.filter(c => c === 409).length, 9);
  assert.equal(await stockOf('Maggi Noodles 70g'), 0);
});

test('multi-item cart: totals, stock reduced per line, quantities merged', async () => {
  const r = await api('/orders', { method: 'POST', token: cust.token, body: {
    payMode: 'Cash', items: [{ productId: prod('Tata Salt 1kg'), qty: 2 }, { productId: prod('Parle-G Biscuit 400g'), qty: 3 }, { productId: prod('Tata Salt 1kg'), qty: 1 }],
  } });
  assert.equal(r.status, 201);
  assert.equal(r.body.items.length, 2);
  assert.equal(r.body.subtotal, 28 * 3 + 40 * 3);
  assert.equal(r.body.total, 204);
  assert.equal(await stockOf('Tata Salt 1kg'), 37);
  assert.equal(await stockOf('Parle-G Biscuit 400g'), 20);
  ids.cartOrder = r.body.id;
});

test('multi-item cart: if one line fails, earlier lines are rolled back', async () => {
  const before = await stockOf('Tata Salt 1kg');
  const r = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', items: [{ productId: prod('Tata Salt 1kg'), qty: 5 }, { productId: prod('Parle-G Biscuit 400g'), qty: 100 }] } });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /Only 20 left of Parle-G/);
  assert.equal(await stockOf('Tata Salt 1kg'), before, 'salt must be restored');
});

test('order validation: empty cart, bad ids, crazy quantities', async () => {
  assert.equal((await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', items: [] } })).status, 400);
  assert.equal((await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', items: [{ productId: 'abc', qty: 1 }] } })).status, 400);
  assert.equal((await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', items: [{ productId: prod('Tata Salt 1kg'), qty: -2 }] } })).status, 400);
  assert.equal((await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Bitcoin', items: [{ productId: prod('Tata Salt 1kg'), qty: 1 }] } })).status, 400);
});

test('shopkeeper moves a pickup order placed -> accepted -> ready -> completed; cash is marked paid at the end', async () => {
  const id = ids.cartOrder;
  const skip = await api(`/orders/${id}/status`, { method: 'PATCH', token: s.owner.token, body: { status: 'completed' } });
  assert.equal(skip.status, 409);
  for (const st of ['accepted', 'ready', 'completed']) {
    const r = await api(`/orders/${id}/status`, { method: 'PATCH', token: s.owner.token, body: { status: st } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.status, st);
  }
  const o = await api(`/orders/${id}`, { token: cust.token });
  assert.equal(o.body.status, 'completed');
  assert.equal(o.body.payment.status, 'paid');
  assert.deepEqual(o.body.history.map(h => h.status), ['placed', 'accepted', 'ready', 'completed']);
  assert.equal((await api(`/orders/${id}/status`, { method: 'PATCH', token: s.owner.token, body: {} })).status, 409);
});

test('order visibility: buyer + owning shop only', async () => {
  assert.equal((await api(`/orders/${ids.cartOrder}`, { token: cust2.token })).status, 403);
  const other = await makeShop({ name: 'Other', lat: 28.6, lng: 77.2 });
  assert.equal((await api(`/orders/${ids.cartOrder}`, { token: other.owner.token })).status, 403);
  const mineCust = await api('/orders/mine', { token: cust.token });
  assert.ok(mineCust.body.length >= 2);
  assert.equal(mineCust.body[0].shop.name, 'Riya General Store');
  const mineShop = await api('/orders/mine?limit=50', { token: s.owner.token });
  assert.ok(mineShop.body.length >= 2);
  assert.equal((await api('/orders/mine', { token: other.owner.token })).body.length, 0);
});

test('cancel: customer can cancel while "placed"; stock is restored; double cancel is rejected', async () => {
  const before = await stockOf('Tata Salt 1kg');
  const o = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', items: [{ productId: prod('Tata Salt 1kg'), qty: 4 }] } });
  assert.equal(await stockOf('Tata Salt 1kg'), before - 4);
  const c = await api(`/orders/${o.body.id}/cancel`, { method: 'POST', token: cust.token, body: {} });
  assert.equal(c.status, 200); assert.equal(c.body.status, 'cancelled');
  assert.equal(await stockOf('Tata Salt 1kg'), before);
  assert.equal((await api(`/orders/${o.body.id}/cancel`, { method: 'POST', token: cust.token, body: {} })).status, 409);
  assert.equal(await Order.countDocuments({ _id: o.body.id, status: 'cancelled' }), 1);
  assert.equal(await StockLog.countDocuments({ reason: 'cancel' }), 1, 'restocked exactly once');
});

test('cancel: customer cannot cancel after the shop accepted; shop can', async () => {
  const o = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', items: [{ productId: prod('Tata Salt 1kg'), qty: 1 }] } });
  await api(`/orders/${o.body.id}/status`, { method: 'PATCH', token: s.owner.token, body: { status: 'accepted' } });
  assert.equal((await api(`/orders/${o.body.id}/cancel`, { method: 'POST', token: cust.token, body: {} })).status, 409);
  assert.equal((await api(`/orders/${o.body.id}/cancel`, { method: 'POST', token: cust2.token, body: {} })).status, 404);
  const byShop = await api(`/orders/${o.body.id}/cancel`, { method: 'POST', token: s.owner.token, body: { reason: 'Out of bags' } });
  assert.equal(byShop.status, 200); assert.equal(byShop.body.cancelReason, 'Out of bags');
});

/* ---------------- Payments (demo gateway) ---------------- */
test('online payment (UPI): order is unpaid until confirmed; shop cannot accept unpaid order', async () => {
  const o = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'UPI', items: [{ productId: prod('Tata Salt 1kg'), qty: 1 }] } });
  assert.equal(o.body.payment.status, 'pending');
  assert.equal(o.body.payment.provider, 'demo');
  const accept = await api(`/orders/${o.body.id}/status`, { method: 'PATCH', token: s.owner.token, body: {} });
  assert.equal(accept.status, 409);
  assert.match(accept.body.error, /Payment is still pending/);
  const start = await api(`/payments/${o.body.id}/start`, { method: 'POST', token: cust.token });
  assert.equal(start.body.provider, 'demo'); assert.equal(start.body.amount, 28);
  assert.equal((await api(`/payments/${o.body.id}/confirm`, { method: 'POST', token: cust.token, body: { upiId: 'bad id' } })).status, 400);
  const ok = await api(`/payments/${o.body.id}/confirm`, { method: 'POST', token: cust.token, body: { upiId: 'riya@okaxis' } });
  assert.equal(ok.status, 200); assert.equal(ok.body.payment.status, 'paid');
  assert.equal((await api(`/payments/${o.body.id}/confirm`, { method: 'POST', token: cust.token, body: { upiId: 'riya@okaxis' } })).status, 409, 'cannot pay twice');
  assert.equal((await api(`/orders/${o.body.id}/status`, { method: 'PATCH', token: s.owner.token, body: {} })).status, 200);
  assert.equal((await api(`/payments/${o.body.id}/confirm`, { method: 'POST', token: cust2.token, body: {} })).status, 404, 'someone else cannot pay');
});

test('online payment (Card): validation, decline card, success, no card data stored', async () => {
  const o = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Card', items: [{ productId: prod('Tata Salt 1kg'), qty: 1 }] } });
  const pay = body => api(`/payments/${o.body.id}/confirm`, { method: 'POST', token: cust.token, body });
  assert.equal((await pay({ number: '4111111111111112', expiry: '12/30', cvv: '123' })).status, 400, 'luhn');
  assert.equal((await pay({ number: '4111111111111111', expiry: '01/20', cvv: '123' })).body.error, 'Card has expired');
  assert.equal((await pay({ number: '4111111111111111', expiry: '12/30', cvv: '1' })).status, 400);
  assert.equal((await pay({ number: '4000000000000002', expiry: '12/30', cvv: '123' })).status, 402);
  const ok = await pay({ number: '4111 1111 1111 1111', expiry: '12/30', cvv: '123' });
  assert.equal(ok.status, 200); assert.equal(ok.body.payment.detail, 'Card ••••1111');
  const raw = JSON.stringify(await Order.findById(o.body.id).lean());
  assert.ok(!raw.includes('4111111111111111') && !raw.includes('123"'), 'card number/CVV must not be stored');
});

test('unpaid online orders are auto-cancelled after the time limit and stock returns', async () => {
  const before = await stockOf('Tata Salt 1kg');
  const o = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'UPI', items: [{ productId: prod('Tata Salt 1kg'), qty: 2 }] } });
  assert.equal(await stockOf('Tata Salt 1kg'), before - 2);
  await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(o.body.id) }, { $set: { createdAt: new Date(Date.now() - 20 * 60_000) } });
  assert.ok((await cancelUnpaidOrders()) >= 1);
  assert.equal((await Order.findById(o.body.id)).status, 'cancelled');
  assert.equal(await stockOf('Tata Salt 1kg'), before);
});

test('cancelling a paid online order marks it refunded', async () => {
  const o = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'UPI', items: [{ productId: prod('Tata Salt 1kg'), qty: 1 }] } });
  await api(`/payments/${o.body.id}/confirm`, { method: 'POST', token: cust.token, body: { upiId: 'riya@okaxis' } });
  const c = await api(`/orders/${o.body.id}/cancel`, { method: 'POST', token: cust.token, body: {} });
  assert.equal(c.body.payment.status, 'refunded');
});

/* ---------------- Delivery + privacy of location ---------------- */
test('delivery: must be enabled, inside the radius, above the minimum; fee and free-delivery threshold', async () => {
  const item = (name, qty) => ({ productId: prod(name), qty });
  const d = (lat, lng) => ({ address: 'Flat 4B, Sector 14, Gurugram', lat, lng, phone: '9999999999' });
  const noAddr = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', fulfilment: 'delivery', items: [item('Tata Salt 1kg', 3)], delivery: { lat: 28.46, lng: 77.03 } } });
  assert.equal(noAddr.status, 400);
  const far = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', fulfilment: 'delivery', items: [item('Tata Salt 1kg', 3)], delivery: d(28.60, 77.2) } });
  assert.equal(far.status, 400); assert.match(far.body.error, /delivers within 3 km/);
  const min = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', fulfilment: 'delivery', items: [item('Tata Salt 1kg', 1)], delivery: d(28.4620, 77.0290) } });
  assert.equal(min.status, 400); assert.match(min.body.error, /Minimum order/);
  const ok = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', fulfilment: 'delivery', items: [item('Tata Salt 1kg', 3)], delivery: d(28.4620123, 77.0290456) } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.deliveryFee, 20); assert.equal(ok.body.total, 84 + 20);
  assert.equal(ok.body.delivery.address, 'Flat 4B, Sector 14, Gurugram');
  assert.equal(ok.body.delivery.lat, 28.462, 'coordinates are rounded to 4 decimals (~11 m)');
  const free = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', fulfilment: 'delivery', items: [item('Parle-G Biscuit 400g', 8)], delivery: d(28.4620, 77.0290) } });
  assert.equal(free.body.deliveryFee, 0, '320 >= freeAbove 300'); assert.equal(free.body.total, 320);
  ids.delivery = ok.body.id;
});

test('delivery flow: placed -> accepted -> out_for_delivery -> completed (pickup "ready" step is skipped)', async () => {
  const seen = [];
  for (let i = 0; i < 3; i++) { const r = await api(`/orders/${ids.delivery}/status`, { method: 'PATCH', token: s.owner.token, body: {} }); seen.push(r.body.status); }
  assert.deepEqual(seen, ['accepted', 'out_for_delivery', 'completed']);
});

test('PRIVACY: delivery address & coordinates are encrypted at rest and only shown to buyer and shop', async () => {
  const raw = await mongoose.connection.db.collection('orders').findOne({ _id: new mongoose.Types.ObjectId(ids.delivery) });
  assert.ok(raw.delivery.enc.startsWith('v1.'));
  assert.ok(!JSON.stringify(raw).includes('Flat 4B'), 'plaintext address must not be in the database');
  assert.ok(!JSON.stringify(raw).includes('28.462'), 'plaintext coordinates must not be in the database');
  const shopView = await api(`/orders/${ids.delivery}`, { token: s.owner.token });
  assert.equal(shopView.body.delivery.address, 'Flat 4B, Sector 14, Gurugram');
  assert.equal(shopView.body.delivery.enc, undefined, 'ciphertext not exposed');
  const other = await makeShop({ name: 'Nosy', lat: 28.7, lng: 77.3 });
  assert.equal((await api(`/orders/${ids.delivery}`, { token: other.owner.token })).status, 403);
});

test('PRIVACY: delivery location is erased after the retention period', async () => {
  assert.equal(await scrubLocations(7), 0, 'recent orders are kept');
  await Order.updateOne({ _id: ids.delivery }, { updatedAt: new Date(Date.now() - 9 * 86_400_000) }, { timestamps: false });
  assert.ok((await scrubLocations(7)) >= 1);
  const r = await api(`/orders/${ids.delivery}`, { token: cust.token });
  assert.equal(r.body.delivery, null);
  assert.equal(r.body.deliveryErased, true);
});

test('delivery not offered by shop -> 400', async () => {
  const nd = await makeShop({ name: 'No Delivery', lat: 28.4596, lng: 77.0267, products: [{ name: 'Pen', price: 10, qty: 5 }] });
  const r = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', fulfilment: 'delivery', items: [{ productId: nd.products[0]._id, qty: 1 }], delivery: { address: 'Somewhere, Gurugram', lat: 28.4596, lng: 77.0267 } } });
  assert.equal(r.status, 400); assert.equal(r.body.error, 'This shop does not offer delivery');
});

test('closed or suspended shops do not take orders', async () => {
  const c = await makeShop({ name: 'Closed', lat: 28.46, lng: 77.03, products: [{ name: 'Pen', price: 10, qty: 5 }] });
  await api('/shops/mine', { method: 'PATCH', token: c.owner.token, body: { isOpen: false } });
  const r = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', productId: c.products[0]._id } });
  assert.equal(r.status, 409); assert.match(r.body.error, /closed right now/);
});

/* ---------------- Counter billing ---------------- */
test('counter billing: walk-in sale is completed + paid, reduces stock, shows in shop orders', async () => {
  const before = await stockOf('Parle-G Biscuit 400g');
  const r = await api('/orders/bill', { method: 'POST', token: s.owner.token, body: { payMode: 'UPI', customerName: 'Mrs Kapoor', items: [{ productId: prod('Parle-G Biscuit 400g'), qty: 2 }] } });
  assert.equal(r.status, 201);
  assert.equal(r.body.fulfilment, 'counter'); assert.equal(r.body.status, 'completed'); assert.equal(r.body.payment.status, 'paid');
  assert.equal(r.body.customerName, 'Mrs Kapoor');
  assert.equal(await stockOf('Parle-G Biscuit 400g'), before - 2);
  assert.equal((await api('/orders/bill', { method: 'POST', token: s.owner.token, body: { items: [{ productId: prod('Parle-G Biscuit 400g'), qty: 1 }] } })).status, 400);
  assert.equal((await api('/orders/bill', { method: 'POST', token: cust.token, body: { payMode: 'Cash', items: [] } })).status, 403);
});

test('outside opening hours the shop does not take orders (time-independent check)', async () => {
  const c = await makeShop({ name: 'Hours', lat: 28.46, lng: 77.03, products: [{ name: 'Pen', price: 10, qty: 5 }] });
  // a window that excludes "now" in any timezone-safe way: open for one minute that is 12 hours away
  const now = new Date(); const away = new Date(now.getTime() + 12 * 3600_000);
  const f = d => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  const open = f(away), close = f(new Date(away.getTime() + 60_000));
  await api('/shops/mine', { method: 'PATCH', token: c.owner.token, body: { hours: { open, close } } });
  const r = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', productId: c.products[0]._id } });
  assert.equal(r.status, 409); assert.match(r.body.error, /closed right now/);
  const near = await api('/shops/nearby?lat=28.46&lng=77.03&radius=1', { token: cust.token });
  assert.equal(near.body.find(s => s.name === 'Hours').openNow, false);
});
