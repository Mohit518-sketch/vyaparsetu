import crypto from 'node:crypto';
import { config } from '../config.js';
import { fail } from '../utils/http.js';

export const provider = () => (config.razorpay.keyId && config.razorpay.keySecret ? 'razorpay' : 'demo');

const basic = () => 'Basic ' + Buffer.from(`${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString('base64');

async function rzp(path, body) {
  const r = await fetch('https://api.razorpay.com/v1' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: basic() }, body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw fail(502, d?.error?.description || 'Payment gateway error');
  return d;
}

export const createRazorpayOrder = order =>
  rzp('/orders', { amount: Math.round(order.total * 100), currency: 'INR', receipt: order.orderNo, notes: { orderId: String(order._id) } });

/** Verifies Razorpay's checkout signature: HMAC-SHA256(order_id|payment_id, key_secret). */
export function verifyRazorpaySignature(orderId, paymentId, signature) {
  const expected = crypto.createHmac('sha256', config.razorpay.keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const refundRazorpay = (paymentId, amountInr) => rzp(`/payments/${paymentId}/refund`, { amount: Math.round(amountInr * 100) });

/* ---------------- Demo gateway (no real money; for development and viva demos) ---------------- */
export const DEMO_DECLINE_CARD = '4000000000000002';

const luhn = num => {
  let sum = 0, alt = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let n = +num[i];
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n; alt = !alt;
  }
  return sum % 10 === 0;
};

/** Validates a simulated UPI / card payment. Card numbers and CVV are never stored. */
export function demoCharge(payMode, input = {}) {
  if (payMode === 'UPI') {
    const upi = String(input.upiId || '').trim();
    if (!/^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$/.test(upi)) throw fail(400, 'Enter a valid UPI ID like name@bank');
    return { providerPaymentId: 'demo_upi_' + crypto.randomBytes(5).toString('hex'), detail: 'UPI ' + upi.replace(/^(.{2}).*(@.*)$/, '$1•••$2') };
  }
  const number = String(input.number || '').replace(/\s+/g, '');
  if (!/^\d{12,19}$/.test(number) || !luhn(number)) throw fail(400, 'Card number is not valid');
  const m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(String(input.expiry || ''));
  if (!m || +m[1] < 1 || +m[1] > 12) throw fail(400, 'Expiry must be MM/YY');
  const now = new Date();
  if (2000 + +m[2] < now.getFullYear() || (2000 + +m[2] === now.getFullYear() && +m[1] < now.getMonth() + 1)) throw fail(400, 'Card has expired');
  if (!/^\d{3,4}$/.test(String(input.cvv || ''))) throw fail(400, 'CVV must be 3 or 4 digits');
  if (number === DEMO_DECLINE_CARD) throw fail(402, 'Card declined (this is the demo decline-test card)');
  return { providerPaymentId: 'demo_card_' + crypto.randomBytes(5).toString('hex'), detail: 'Card ••••' + number.slice(-4) };
}
