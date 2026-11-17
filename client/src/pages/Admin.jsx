import { useCallback, useEffect, useState } from 'react';
import { api, money, when } from '../lib/api.js';
import { useToast } from '../lib/toast.jsx';
import { Empty, Spinner, Stat, StatusPill } from '../components/ui.jsx';

function Overview() {
  const [s, setS] = useState(null);
  useEffect(() => { api('/admin/stats').then(setS).catch(() => {}); }, []);
  if (!s) return <Spinner />;
  return (
    <>
      <div className="grid">
        <Stat n={s.users.customer} l="Customers" /><Stat n={s.users.shopkeeper} l="Shopkeepers" />
        <Stat n={s.shops.active} l={`Active shops · ${s.shops.verified} verified`} /><Stat n={s.shops.suspended} l="Suspended shops" kind={s.shops.suspended ? 'warn' : ''} />
        <Stat n={s.products} l="Products listed" /><Stat n={s.orders.total} l="Orders in total" /><Stat n={money(s.revenue)} l="Sales through VyaparSetu" />
      </div>
      <div className="card" style={{ marginTop: 14 }}><h3>Last 7 days</h3><p>{s.last7days.orders} orders · {money(s.last7days.revenue)} · {s.last7days.signups} new accounts</p></div>
      <div className="card"><h3>Orders by status</h3><div className="chips">{Object.entries(s.orders).filter(([k]) => k !== 'total').map(([k, v]) => <span className="pill" key={k}>{k.replace(/_/g, ' ')}: {v}</span>)}</div></div>
    </>
  );
}

function Users() {
  const toast = useToast();
  const [q, setQ] = useState(''), [role, setRole] = useState(''), [list, setList] = useState(null);
  const load = useCallback(() => api(`/admin/users?q=${encodeURIComponent(q)}&role=${role}`).then(setList).catch(e => toast(e.message, 'error')), [q, role, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const block = async u => { try { await api('/admin/users/' + u._id, { method: 'PATCH', body: { blocked: !u.blocked } }); load(); } catch (e) { toast(e.message, 'error'); } };
  const del = async u => { if (!confirm(`Delete ${u.name} and all their data? This cannot be undone.`)) return; try { await api('/admin/users/' + u._id, { method: 'DELETE' }); load(); } catch (e) { toast(e.message, 'error'); } };
  return (
    <div className="card scroll">
      <div className="row l"><input style={{ width: 240 }} type="search" placeholder="Search name or email" value={q} onChange={e => setQ(e.target.value)} aria-label="Search users" />
        <select style={{ width: 150 }} value={role} onChange={e => setRole(e.target.value)} aria-label="Role"><option value="">All roles</option><option value="customer">Customers</option><option value="shopkeeper">Shopkeepers</option><option value="admin">Admins</option></select></div>
      {!list ? <Spinner /> : <table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th><th>Status</th><th /></tr></thead>
        <tbody>{list.map(u => <tr key={u._id}><td>{u.name}</td><td>{u.email}</td><td>{u.role}</td><td>{when(u.createdAt)}</td><td>{u.blocked ? <span className="pill bad">Blocked</span> : <span className="pill ok">Active</span>}</td>
          <td>{u.role !== 'admin' && <><button className="ghost sm" onClick={() => block(u)}>{u.blocked ? 'Unblock' : 'Block'}</button> <button className="ghost sm danger" onClick={() => del(u)}>Delete</button></>}</td></tr>)}</tbody></table>}
      {list && !list.length && <p className="mut">No users match.</p>}
    </div>
  );
}

function Shops() {
  const toast = useToast();
  const [list, setList] = useState(null), [q, setQ] = useState('');
  const load = useCallback(() => api('/admin/shops?q=' + encodeURIComponent(q)).then(setList).catch(e => toast(e.message, 'error')), [q, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const patch = async (s, body) => { try { await api('/admin/shops/' + s._id, { method: 'PATCH', body }); load(); } catch (e) { toast(e.message, 'error'); } };
  return (
    <div className="card scroll">
      <input style={{ width: 260 }} type="search" placeholder="Search shop name" value={q} onChange={e => setQ(e.target.value)} aria-label="Search shops" />
      {!list ? <Spinner /> : <table><thead><tr><th>Shop</th><th>Owner</th><th className="num">Products</th><th>Verified</th><th>Status</th><th /></tr></thead>
        <tbody>{list.map(s => <tr key={s._id}><td><b>{s.name}</b><div className="mut sm-t">{s.address}</div></td><td>{s.owner?.name}<div className="mut sm-t">{s.owner?.email}</div></td><td className="num">{s.productCount}</td>
          <td>{s.verified ? <span className="pill blue">Verified</span> : <span className="pill">No</span>}</td><td>{s.status === 'active' ? <span className="pill ok">Active</span> : <span className="pill bad">Suspended</span>}</td>
          <td><button className="ghost sm" onClick={() => patch(s, { verified: !s.verified })}>{s.verified ? 'Remove badge' : 'Verify'}</button> <button className={'ghost sm' + (s.status === 'active' ? ' danger' : '')} onClick={() => patch(s, { status: s.status === 'active' ? 'suspended' : 'active' })}>{s.status === 'active' ? 'Suspend' : 'Reinstate'}</button></td></tr>)}</tbody></table>}
      {list && !list.length && <Empty title="No shops yet" />}
    </div>
  );
}

function Orders() {
  const [list, setList] = useState(null);
  useEffect(() => { api('/admin/orders').then(setList).catch(() => {}); }, []);
  if (!list) return <Spinner />;
  return (
    <div className="card scroll"><table><thead><tr><th>Order</th><th>Shop</th><th>Customer</th><th className="num">Total</th><th>Payment</th><th>Status</th><th>Placed</th></tr></thead>
      <tbody>{list.map(o => <tr key={o._id}><td>{o.orderNo}</td><td>{o.shop?.name}</td><td>{o.customerName || '—'}</td><td className="num">{money(o.total)}</td><td>{o.payMode} · {o.payment?.status}</td><td><StatusPill status={o.status} /></td><td>{when(o.createdAt)}</td></tr>)}</tbody></table>
      {!list.length && <p className="mut">No orders yet.</p>}</div>
  );
}

export default function Admin() {
  const [tab, setTab] = useState('overview');
  const tabs = { overview: ['Overview', Overview], users: ['Users', Users], shops: ['Shops', Shops], orders: ['Orders', Orders] };
  const View = tabs[tab][1];
  return (
    <>
      <div className="page-h"><div><h1>Admin</h1><p className="sub">Platform health, people and shops.</p></div><span className="seg">{Object.entries(tabs).map(([k, [l]]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</span></div>
      <View />
    </>
  );
}
