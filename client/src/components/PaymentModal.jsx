import { useEffect, useState } from 'react';
import { api, money } from '../lib/api.js';
import { Modal, Spinner } from './ui.jsx';

function loadRazorpay() {
  return new Promise((res, rej) => {
    if (window.Razorpay) return res();
    const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = res; s.onerror = () => rej(new Error('Could not load the Razorpay checkout')); document.head.appendChild(s);
  });
}

/**
 * Online payment for UPI / Card orders.
 *  - Razorpay configured on the server: opens Razorpay Checkout, the signed result is verified server-side.
 *  - Otherwise: a clearly-labelled DEMO gateway (no real money) so the whole flow can be shown offline.
 */
export default function PaymentModal({ order, user, onPaid, onClose }) {
  const [info, setInfo] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [f, setF] = useState({ upiId: '', number: '', expiry: '', cvv: '', name: user?.name || '' });
  const set = k => e => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const i = await api(`/payments/${order.id}/start`, { method: 'POST' });
        if (dead) return;
        setInfo(i);
        if (i.provider === 'razorpay') {
          await loadRazorpay();
          const rz = new window.Razorpay({
            key: i.keyId, amount: Math.round(i.amount * 100), currency: i.currency, order_id: i.razorpayOrderId,
            name: 'VyaparSetu', description: `Order ${i.orderNo}`, prefill: { name: user?.name, email: user?.email },
            theme: { color: '#2438B8' },
            handler: async resp => { try { onPaid(await api(`/payments/${order.id}/confirm`, { method: 'POST', body: resp })); } catch (e) { setErr(e.message); } },
            modal: { ondismiss: () => onClose() },
          });
          rz.open();
        }
      } catch (e) { if (!dead) setErr(e.message); }
    })();
    return () => { dead = true; };
  }, [order.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const pay = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    try { onPaid(await api(`/payments/${order.id}/confirm`, { method: 'POST', body: order.payMode === 'UPI' ? { upiId: f.upiId } : f })); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  const fmtCard = v => v.replace(/\D/g, '').slice(0, 19).replace(/(.{4})/g, '$1 ').trim();
  const fmtExp = v => { const d = v.replace(/\D/g, '').slice(0, 4); return d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d; };

  return (
    <Modal title={`Pay ${money(order.total)}`} onClose={onClose}>
      {!info && !err && <Spinner />}
      {err && !info && <div className="err">{err}</div>}
      {info?.provider === 'razorpay' && <p className="mut">Opening Razorpay secure checkout…{err && <span className="bad"> {err}</span>}</p>}
      {info?.provider === 'demo' && (
        <form onSubmit={pay}>
          <div className="note"><b>Demo gateway: no real money moves.</b> {order.payMode === 'UPI' ? 'Use any UPI ID shaped like name@bank.' : 'Test card 4111 1111 1111 1111 succeeds; 4000 0000 0000 0002 is declined.'}</div>
          <p className="mut sm-t">Order {info.orderNo}. Unpaid online orders are released after a few minutes.</p>
          {order.payMode === 'UPI' ? (
            <label>UPI ID<input required autoFocus value={f.upiId} onChange={set('upiId')} placeholder="riya@okaxis" autoComplete="off" /></label>
          ) : (
            <>
              <label>Card number<input required inputMode="numeric" autoComplete="off" value={f.number} onChange={e => setF({ ...f, number: fmtCard(e.target.value) })} placeholder="4111 1111 1111 1111" /></label>
              <div className="grid"><label>Expiry<input required value={f.expiry} onChange={e => setF({ ...f, expiry: fmtExp(e.target.value) })} placeholder="MM/YY" autoComplete="off" /></label>
                <label>CVV<input required type="password" inputMode="numeric" maxLength={4} value={f.cvv} onChange={set('cvv')} autoComplete="off" /></label></div>
              <label>Name on card<input value={f.name} onChange={set('name')} /></label>
            </>
          )}
          {err && <div className="err">{err}</div>}
          <button className="wide" disabled={busy}>{busy ? 'Processing…' : `Pay ${money(order.total)}`}</button>
          <p className="mut sm-t" style={{ marginTop: 8 }}>Card number and CVV are checked and never stored.</p>
        </form>
      )}
    </Modal>
  );
}
