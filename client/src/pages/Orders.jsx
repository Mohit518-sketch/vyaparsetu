import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money, when } from '../lib/api.js';
import { useSocketEvent } from '../lib/socket.js';
import { Empty, PayPill, Spinner, StatusPill } from '../components/ui.jsx';

export default function Orders() {
  const [list, setList] = useState(null), [tab, setTab] = useState('active'), [err, setErr] = useState('');
  const load = useCallback(() => api('/orders/mine?limit=60').then(setList).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useSocketEvent('order:update', load);
  const shown = (list || []).filter(o => (tab === 'active' ? !['completed', 'cancelled'].includes(o.status) : ['completed', 'cancelled'].includes(o.status)));
  return (
    <>
      <div className="page-h"><div><h1>My orders</h1><p className="sub">Status updates appear here the moment the shop changes them.</p></div>
        <span className="seg"><button className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>Active</button><button className={tab === 'past' ? 'on' : ''} onClick={() => setTab('past')}>Past</button></span></div>
      {err && <div className="err">{err}</div>}
      {!list && !err && <Spinner />}
      {list && !shown.length && <Empty title={tab === 'active' ? 'No active orders' : 'No past orders yet'}><Link to="/discover"><button>Find items nearby</button></Link></Empty>}
      {shown.map(o => (
        <Link key={o.id} to={`/orders/${o.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
          <article className="card">
            <div className="row"><b>{o.shop?.name}</b><StatusPill status={o.status} /></div>
            <div className="mut sm-t">{o.orderNo} · {when(o.createdAt)} · {o.fulfilment === 'delivery' ? 'Delivery' : 'Pickup'}</div>
            <div style={{ margin: '6px 0' }}>{o.items.map(i => `${i.name} × ${i.qty}`).join(', ')}</div>
            <div className="row"><b>{money(o.total)}</b><PayPill order={o} /></div>
          </article>
        </Link>
      ))}
    </>
  );
}
