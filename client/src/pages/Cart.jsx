import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, kmText, money } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useCart } from '../lib/cart.jsx';
import { useToast } from '../lib/toast.jsx';
import { locateOnce, searchPlace } from '../lib/location.js';
import { PinPicker } from '../components/maps.jsx';
import { Empty, Qty } from '../components/ui.jsx';
import OmrPayment from '../components/OmrPayment.jsx';
import PaymentModal from '../components/PaymentModal.jsx';

const rad = d => (d * Math.PI) / 180;
const distM = (a, b) => { const R = 6371008.8, dl = rad(b[0] - a[0]), dg = rad(b[1] - a[1]); const h = Math.sin(dl / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

export default function Cart() {
  const { user } = useAuth(); const cart = useCart(); const nav = useNavigate(); const toast = useToast();
  const shop = cart.shop;
  const shopPos = shop ? [shop.location.coordinates[1], shop.location.coordinates[0]] : null;
  const [fulfilment, setFulfilment] = useState('pickup'), [payMode, setPayMode] = useState(null), [note, setNote] = useState('');
  const [addr, setAddr] = useState(''), [phone, setPhone] = useState(user?.phone || ''), [drop, setDrop] = useState(() => { try { return JSON.parse(sessionStorage.getItem('vs_pos')); } catch { return null; } });
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [pay, setPay] = useState(null), [q, setQ] = useState(''), [hits, setHits] = useState([]);

  const d = shop?.delivery;
  useEffect(() => { if (shop && !drop) setDrop(shopPos); }, [shop]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (fulfilment === 'delivery' && !d?.enabled) setFulfilment('pickup'); }, [d, fulfilment]);

  const km = drop && shopPos ? distM(shopPos, drop) / 1000 : 0;
  const fee = fulfilment === 'delivery' && d ? (d.freeAbove > 0 && cart.subtotal >= d.freeAbove ? 0 : d.fee) : 0;
  const total = cart.subtotal + fee;
  const problem = useMemo(() => {
    if (fulfilment !== 'delivery' || !d) return '';
    if (d.minOrder > 0 && cart.subtotal < d.minOrder) return `Minimum order for delivery is ${money(d.minOrder)}. Add ${money(d.minOrder - cart.subtotal)} more.`;
    if (km > d.radiusKm) return `This shop delivers within ${d.radiusKm} km. Your spot is ${km.toFixed(1)} km away.`;
    return '';
  }, [fulfilment, d, km, cart.subtotal]);

  // The modal is created before the early return: placing an order empties the cart, but the payment screen must stay.
  const payModal = pay && <PaymentModal order={pay} user={user} onClose={() => { toast('Order saved. You can pay from the order page.'); nav(`/orders/${pay.id}`); }} onPaid={o => { toast('Payment successful', 'ok'); nav(`/orders/${o.id}`); }} />;
  if (!cart.items.length) return <>{!pay && <Empty title="Your cart is empty"><p>Find something at a shop near you.</p><Link to="/discover"><button>Browse nearby shops</button></Link></Empty>}{payModal}</>;

  const useMyLocation = async () => { try { setDrop(await locateOnce()); } catch (e) { setErr(e.message); } };
  const find = async e => { e.preventDefault(); try { setHits(await searchPlace(q)); } catch (x) { setErr(x.message); } };

  const place = async () => {
    setErr('');
    if (!payMode) return setErr('Choose how you will pay by filling one bubble.');
    if (fulfilment === 'delivery' && addr.trim().length < 6) return setErr('Enter your full delivery address.');
    setBusy(true);
    try {
      const order = await api('/orders', { method: 'POST', body: {
        items: cart.items.map(i => ({ productId: i.id, qty: i.qty })), payMode, fulfilment, note,
        ...(fulfilment === 'delivery' && { delivery: { address: addr, phone, lat: drop[0], lng: drop[1] } }),
      } });
      cart.clear();
      if (payMode === 'Cash') { toast('Order placed. Pay at the shop.', 'ok'); nav(`/orders/${order.id}`); }
      else setPay(order);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-h"><div><h1>Your cart</h1><p className="sub">From <b>{shop.name}</b> · {shop.address}</p></div><button className="ghost sm" onClick={() => confirm('Remove everything from the cart?') && cart.clear()}>Clear cart</button></div>
      <div className="split">
        <div>
          <div className="card">
            <table><thead><tr><th>Item</th><th className="num">Price</th><th>Qty</th><th className="num">Total</th><th /></tr></thead>
              <tbody>{cart.items.map(i => (
                <tr key={i.id}><td>{i.name}<div className="mut sm-t">{i.max <= 5 ? `Only ${i.max} left` : ''}</div></td><td className="num">{money(i.price)}</td>
                  <td><Qty value={i.qty} max={i.max} onChange={n => cart.setQty(i.id, n)} /></td><td className="num">{money(i.price * i.qty)}</td>
                  <td><button className="ghost sm" aria-label={`Remove ${i.name}`} onClick={() => cart.remove(i.id)}>✕</button></td></tr>))}</tbody></table>
          </div>

          <div className="card">
            <h3>Pickup or delivery</h3>
            <div className="seg">
              <button className={fulfilment === 'pickup' ? 'on' : ''} onClick={() => setFulfilment('pickup')}>Pick up at shop</button>
              <button className={fulfilment === 'delivery' ? 'on' : ''} disabled={!d?.enabled} onClick={() => setFulfilment('delivery')} title={d?.enabled ? '' : 'This shop does not deliver'}>Home delivery</button>
            </div>
            {!d?.enabled && <p className="mut sm-t" style={{ marginTop: 8 }}>This shop does not offer delivery.</p>}
            {fulfilment === 'delivery' && (
              <div style={{ marginTop: 10 }}>
                <p className="mut sm-t">Delivers within {d.radiusKm} km · fee {d.fee ? money(d.fee) : 'free'}{d.freeAbove > 0 && ` (free above ${money(d.freeAbove)})`}. Tap the map to mark where the order should arrive.</p>
                <label>Full address<textarea value={addr} onChange={e => setAddr(e.target.value)} placeholder="Flat / house no., building, sector, landmark" /></label>
                <label>Phone for the delivery person<input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" /></label>
                {drop && <PinPicker pos={drop} onPick={(a, b) => setDrop([a, b])} className="map short" />}
                <div className="row l"><button type="button" className="ghost sm" onClick={useMyLocation}>◎ Use my location</button><span className={'sm-t ' + (km > d.radiusKm ? 'bad' : 'mut')}>{kmText(km * 1000)} from the shop</span></div>
                <form onSubmit={find} className="row l" style={{ alignItems: 'flex-end' }}><label style={{ flex: 1, margin: 0 }}>Or search a place<input value={q} onChange={e => setQ(e.target.value)} /></label><button className="ghost sm">Search</button></form>
                {hits.map((h, i) => <button key={i} type="button" className="ghost sm" style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 4 }} onClick={() => { setDrop(h.pos); setHits([]); }}>{h.label.slice(0, 90)}</button>)}
                <p className="info sm-t">Privacy: your address and pin are encrypted, shown only to this shop, and erased automatically after the order is finished.</p>
                {problem && <div className="err">{problem}</div>}
              </div>
            )}
            <label>Note for the shop (optional)<input value={note} maxLength={200} onChange={e => setNote(e.target.value)} placeholder="e.g. less ripe bananas please" /></label>
          </div>

          <div className="card"><OmrPayment value={payMode} onChange={setPayMode} amount={String(total)} /></div>
        </div>

        <div className="sticky">
          <div className="card">
            <h3>Bill</h3>
            <div className="row"><span>Items ({cart.count})</span><b>{money(cart.subtotal)}</b></div>
            {fulfilment === 'delivery' && <div className="row"><span>Delivery</span><b>{fee ? money(fee) : 'Free'}</b></div>}
            <hr />
            <div className="row"><h3 style={{ margin: 0 }}>Total</h3><h3 style={{ margin: 0 }}>{money(total)}</h3></div>
            <p className="mut sm-t">Payment: {payMode ? <b>{payMode}</b> : 'not chosen yet'}{payMode === 'Cash' && (fulfilment === 'delivery' ? ' on delivery' : ' at the shop')}</p>
            {err && <div className="err" role="alert">{err}</div>}
            <button className="wide gold" onClick={place} disabled={busy || !!problem}>{busy ? 'Placing order…' : payMode && payMode !== 'Cash' ? `Place order and pay ${money(total)}` : 'Place order'}</button>
            <p className="mut sm-t" style={{ marginTop: 8 }}>Stock is held for you the moment you place the order.</p>
          </div>
        </div>
      </div>
      {payModal}
    </>
  );
}
