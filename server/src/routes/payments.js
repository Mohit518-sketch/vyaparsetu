import { Router } from 'express';
import { Order } from '../models/index.js';
import { auth } from '../middleware/auth.js';
import { wrap, fail, needId } from '../utils/http.js';
import { config } from '../config.js';
import { provider, createRazorpayOrder, verifyRazorpaySignature, demoCharge } from '../services/payments.js';
import { notifyOrder, present } from '../services/orders.js';

const r = Router();

r.get('/config', auth(), (_req, res) => res.json({ provider: provider(), keyId: provider() === 'razorpay' ? config.razorpay.keyId : null }));

async function ownPayable(req) {
  const o = await Order.findOne({ _id: needId(req.params.orderId, 'order id'), customer: req.user.id });
  if (!o) throw fail(404, 'Order not found');
  if (o.payMode === 'Cash') throw fail(400, 'Cash orders are paid at the shop or on delivery');
  if (o.status === 'cancelled') throw fail(409, 'This order was cancelled');
  if (o.payment.status === 'paid') throw fail(409, 'This order is already paid');
  return o;
}

/** Step 1: get what the browser needs to open the payment screen. */
r.post('/:orderId/start', auth('customer'), wrap(async (req, res) => {
  const o = await ownPayable(req);
  const base = { provider: provider(), amount: o.total, currency: 'INR', orderNo: o.orderNo, payMode: o.payMode };
  if (base.provider === 'razorpay') {
    if (!o.payment.providerOrderId) {
      const rz = await createRazorpayOrder(o);
      o.payment.providerOrderId = rz.id; o.payment.provider = 'razorpay';
      await o.save();
    }
    return res.json({ ...base, keyId: config.razorpay.keyId, razorpayOrderId: o.payment.providerOrderId });
  }
  res.json(base);
}));

/** Step 2: confirm. Demo gateway checks the simulated UPI/card; Razorpay verifies the signed response. */
r.post('/:orderId/confirm', auth('customer'), wrap(async (req, res) => {
  const o = await ownPayable(req);
  let paid;
  if (provider() === 'razorpay') {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (razorpay_order_id !== o.payment.providerOrderId || !verifyRazorpaySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      throw fail(400, 'Payment could not be verified');
    }
    paid = { providerPaymentId: razorpay_payment_id, detail: `Razorpay ${o.payMode}` };
  } else {
    paid = demoCharge(o.payMode, req.body || {});
    o.payment.provider = 'demo';
  }
  o.payment.status = 'paid'; o.payment.paidAt = new Date();
  o.payment.providerPaymentId = paid.providerPaymentId; o.payment.detail = paid.detail;
  await o.save();
  notifyOrder(o);
  res.json(await present(o, { withDelivery: true }));
}));

export default r;
