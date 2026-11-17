import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money, when, NEXT_LABEL, STATUS } from '../lib/api.js';
import { useToast } from '../lib/toast.jsx';
import { useSocketEvent } from '../lib/socket.js';
import { Empty, PayPill, Spinner, StatusPill } from '../components/ui.jsx';

export default function ShopOrders() {
  const toast = useToast();
  const [tab, setTab] = useState('active'), [list, setList] = useState(null), [busy, setBusy] = useState('');
  const load = useCallback(() => api(`/orders/mine?status=${tab}&limit=60`).then(setList).catch(e => toast(e.message, 'error')), [tab, toast]);
  useEffect(() => { setList(null); load(); }, [load]);
  useSocketEvent('order:new', load); useSocketEvent('order:update', load);

  const step = async o => { setBusy(o.id); try { await api(`/orders/${o.id}/status`, { method: 'PATCH', body: { status: o.next } }); toast(`${o.orderNo}: ${STATUS[o.next]}`, 'ok'); load(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(''); } };
  const cancel = async o => { if (!confirm(`Cancel ${o.orderNo}? Stock goes back to the shop.`)) return; setBusy(o.id); try { await api(`/orders/${o.id}/cancel`, { method: 'POST', body: { reason: 'Cancelled by the shop' } }); load(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(''); } };

  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}><h2 style={{ margin: 0 }}>Orders</h2>
        <span className="seg">{[['active', 'Active'], ['completed', 'Completed'], ['cancelled', 'Cancelled']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</span></div>
      {!list && <Spinner />}
      {list && !list.length && <Empty title={tab === 'active' ? 'No active orders' : `No ${tab} orders`}><p>New orders appear here instantly with a notification.</p></Empty>}
      <div className="grid two">
        {(list || []).map(o => {
          const unpaid = o.payMode !== 'Cash' && o.payment.status !== 'paid';
          return (
            <article className="card" key={o.id} style={{ margin: 0 }}>
              <div className="row"><Link to={`/orders/${o.id}`}><b>{o.orderNo}</b></Link><StatusPill status={o.status} /></div>
              <div className="mut sm-t">{o.customerName || 'Customer'} · {when(o.createdAt)} · {o.fulfilment === 'delivery' ? 'Delivery' : o.fulfilment === 'counter' ? 'Counter' : 'Pickup'}</div>
              <div style={{ margin: '8px 0' }}>{o.items.map((i, k) => <div key={k} className="row" style={{ padding: 0 }}><span>{i.name} × {i.qty}</span><span className="mut">{money(i.price * i.qty)}</span></div>)}</div>
              {o.fulfilment === 'delivery' && o.delivery && <p className="sm-t" style={{ margin: '4px 0' }}>📍 {o.delivery.address}{o.delivery.phone && ` · ${o.delivery.phone}`}</p>}
              {o.note && <p className="sm-t mut">Note: {o.note}</p>}
              <div className="row"><b>{money(o.total)}</b><PayPill order={o} /></div>
              {o.status !== 'completed' && o.status !== 'cancelled' && (
                <div className="row l" style={{ marginTop: 8 }}>
                  {o.next && <button className="sm" disabled={busy === o.id || unpaid} title={unpaid ? 'Waiting for online payment' : ''} onClick={() => step(o)}>{NEXT_LABEL[o.next]}</button>}
                  <button className="ghost danger sm" disabled={busy === o.id} onClick={() => cancel(o)}>Cancel</button>
                  {unpaid && <span className="warn sm-t">Waiting for payment</span>}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
