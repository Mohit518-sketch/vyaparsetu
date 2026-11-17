import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, money, when, NEXT_LABEL, STATUS, GURUGRAM } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useToast } from '../lib/toast.jsx';
import { useSocketEvent } from '../lib/socket.js';
import { Modal, PayPill, Receipt, Spinner, StatusPill, Timeline } from '../components/ui.jsx';
import PaymentModal from '../components/PaymentModal.jsx';
import RouteCard from '../components/RouteCard.jsx';
import { homeIcon } from '../components/maps.jsx';

export default function OrderDetail() {
  const { id } = useParams(); const { user } = useAuth(); const toast = useToast(); const nav = useNavigate();
  const [o, setO] = useState(null), [err, setErr] = useState(''), [pay, setPay] = useState(false), [bill, setBill] = useState(false), [busy, setBusy] = useState(false), [map, setMap] = useState(false);
  const load = useCallback(() => api('/orders/' + id).then(setO).catch(e => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  useSocketEvent('order:update', e => { if (e.id === id) load(); });

  if (err) return <div className="card narrow"><div className="err">{err}</div><button onClick={() => nav(-1)}>Go back</button></div>;
  if (!o) return <Spinner />;

  const isShop = user.role === 'shopkeeper';
  const shopPos = o.shop?.location ? [o.shop.location.coordinates[1], o.shop.location.coordinates[0]] : null;
  const myPos = (() => { try { return JSON.parse(sessionStorage.getItem('vs_pos')) || GURUGRAM; } catch { return GURUGRAM; } })();
  const act = async (path, body, msg) => { setBusy(true); try { setO(await api(`/orders/${id}/${path}`, { method: path === 'status' ? 'PATCH' : 'POST', body })); if (msg) toast(msg, 'ok'); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  const canPay = !isShop && o.payMode !== 'Cash' && o.payment.status === 'pending' && o.status !== 'cancelled';
  const canCancelCustomer = !isShop && o.status === 'placed';
  const canCancelShop = isShop && ['placed', 'accepted', 'ready', 'out_for_delivery'].includes(o.status);
  const unpaidOnline = o.payMode !== 'Cash' && o.payment.status !== 'paid';

  return (
    <>
      <div className="page-h">
        <div><p className="sub"><Link to={isShop ? '/shop/orders' : '/orders'}>← {isShop ? 'Shop orders' : 'My orders'}</Link></p><h1>Order {o.orderNo}</h1>
          <p className="sub">{isShop ? o.customerName || 'Customer' : o.shop?.name} · {when(o.createdAt)} · {o.fulfilment === 'delivery' ? 'Home delivery' : o.fulfilment === 'counter' ? 'Counter bill' : 'Pickup'}</p></div>
        <div className="row l"><StatusPill status={o.status} /><PayPill order={o} /></div>
      </div>
      <div className="split">
        <div>
          <div className="card"><Timeline order={o} />
            {canPay && <div className="note row"><span>Payment is pending. Unpaid online orders are released after a few minutes.</span><button className="gold sm" onClick={() => setPay(true)}>Pay {money(o.total)}</button></div>}
            {isShop && unpaidOnline && o.status !== 'cancelled' && <div className="note">Waiting for the customer to pay online. You can accept the order once it is paid.</div>}
            <div className="row l" style={{ marginTop: 8 }}>
              {isShop && o.next && <button disabled={busy || unpaidOnline} onClick={() => act('status', { status: o.next }, `Order ${STATUS[o.next].toLowerCase()}`)}>{NEXT_LABEL[o.next]}</button>}
              {(canCancelCustomer || canCancelShop) && <button className="ghost danger" disabled={busy} onClick={() => confirm('Cancel this order? Stock will go back to the shop.') && act('cancel', {}, 'Order cancelled')}>Cancel order</button>}
              <button className="ghost" onClick={() => setBill(true)}>View bill</button>
            </div>
          </div>
          <div className="card"><h3>Items</h3>
            <table><tbody>{o.items.map((i, k) => <tr key={k}><td>{i.name}</td><td className="num">{i.qty} × {money(i.price)}</td><td className="num"><b>{money(i.price * i.qty)}</b></td></tr>)}</tbody></table>
            {o.deliveryFee > 0 && <div className="row"><span>Delivery fee</span><b>{money(o.deliveryFee)}</b></div>}
            <hr /><div className="row"><h3 style={{ margin: 0 }}>Total</h3><h3 style={{ margin: 0 }}>{money(o.total)}</h3></div>
            {o.note && <p className="mut" style={{ marginTop: 8 }}>Note: {o.note}</p>}
            {o.payment.detail && <p className="mut sm-t">{o.payment.detail}</p>}
          </div>
        </div>
        <div>
          {o.fulfilment === 'delivery' && (
            <div className="card"><h3>Delivery address</h3>
              {o.delivery ? <><p>{o.delivery.address}</p>{o.delivery.phone && <p className="mut">Phone: <a href={`tel:${o.delivery.phone}`}>{o.delivery.phone}</a></p>}</> : <p className="mut">{o.deliveryErased ? 'Address erased automatically after the order was finished (privacy).' : 'No address on file.'}</p>}
              {isShop && o.delivery && shopPos && <><button className="ghost sm" onClick={() => setMap(m => !m)}>{map ? 'Hide route' : 'Show route to customer'}</button>{map && <RouteCard from={shopPos} to={[o.delivery.lat, o.delivery.lng]} toLabel="Customer" toIcon={homeIcon} defaultMode="driving" />}</>}
            </div>
          )}
          {!isShop && shopPos && o.fulfilment !== 'counter' && (
            <div className="card"><h3>{o.shop.name}</h3><p className="mut">{o.shop.address}{o.shop.phone && <> · <a href={`tel:${o.shop.phone}`}>{o.shop.phone}</a></>}</p>
              <button className="ghost sm" onClick={() => setMap(m => !m)}>{map ? 'Hide directions' : 'Directions to the shop'}</button>
              {map && <RouteCard from={myPos} to={shopPos} toLabel={o.shop.name} />}</div>
          )}
        </div>
      </div>
      {pay && <PaymentModal order={o} user={user} onClose={() => setPay(false)} onPaid={n => { setPay(false); setO(n); toast('Payment successful', 'ok'); }} />}
      {bill && <Modal title="Bill" onClose={() => setBill(false)}><Receipt order={o} shop={o.shop} /><div className="row" style={{ marginTop: 10 }}><button className="ghost" onClick={() => setBill(false)}>Close</button><button onClick={() => window.print()}>Print bill</button></div></Modal>}
    </>
  );
}
