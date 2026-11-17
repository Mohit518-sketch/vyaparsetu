import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api, money } from '../lib/api.js';
import { useShopRooms, useSocketEvent } from '../lib/socket.js';
import { BarChart, HBars, LineChart } from '../components/charts.jsx';
import { Empty, Spinner, Stat } from '../components/ui.jsx';

export default function ShopOverview() {
  const { shop } = useOutletContext();
  const [days, setDays] = useState(14), [a, setA] = useState(null), [err, setErr] = useState(''), [pid, setPid] = useState(''), [trend, setTrend] = useState(null), [products, setProducts] = useState([]);
  const load = useCallback(() => api(`/analytics/mine?days=${days}`).then(setA).catch(e => setErr(e.message)), [days]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api('/products/mine').then(p => { setProducts(p); setPid(x => x || p[0]?._id || ''); }).catch(() => {}); }, []);
  useEffect(() => { if (pid) api(`/analytics/stock/${pid}?days=${Math.max(days, 14)}`).then(setTrend).catch(() => setTrend(null)); }, [pid, days]);
  useShopRooms([shop._id]);
  useSocketEvent('inventory:update', e => { if (e.shop === shop._id) load(); });
  useSocketEvent('order:new', load); useSocketEvent('order:update', load);

  if (err) return <div className="err">{err}</div>;
  if (!a) return <Spinner />;
  const { inventory: inv, sales } = a;
  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Today at a glance</h2>
        <span className="seg">{[7, 14, 30].map(d => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{d} days</button>)}</span>
      </div>
      <div className="grid">
        <Stat n={money(sales.todayRevenue)} l={`Sales today · ${sales.todayOrders} order${sales.todayOrders === 1 ? '' : 's'}`} />
        <Link to="/shop/orders" style={{ textDecoration: 'none', color: 'inherit' }}><Stat n={a.openOrders} l="Orders waiting for you" kind={a.openOrders ? 'warn' : ''} /></Link>
        <Stat n={inv.totalProducts} l="Products in the shop" />
        <Stat n={money(inv.inventoryValue)} l={`Inventory value · ${inv.totalUnits} units`} />
        <Stat n={inv.lowStock} l="Running low" kind={inv.lowStock ? 'warn' : ''} />
        <Stat n={inv.outOfStock} l="Out of stock" kind={inv.outOfStock ? 'bad' : ''} />
      </div>

      {!inv.totalProducts && <Empty title="No products yet"><p>Add products to start showing up in customer searches.</p><Link to="/shop/inventory"><button>Add products</button></Link></Empty>}

      <div className="grid two" style={{ marginTop: 14 }}>
        <div className="card"><div className="row"><h3>Sales per day</h3><span className="mut sm-t">{money(sales.revenue)} · {sales.orders} orders · avg {money(sales.avgOrder)}</span></div>
          <BarChart data={a.salesByDay} series={[{ key: 'revenue', cls: 'bar' }]} fmt={n => (n >= 1000 ? `₹${+(n / 1000).toFixed(1)}k` : `₹${Math.round(n)}`)} label="Sales per day" /></div>
        <div className="card"><h3>Stock in and out</h3>
          <BarChart data={a.stockFlow} series={[{ key: 'added', cls: 'bar2' }, { key: 'sold', cls: 'bar' }]} label="Units added and sold per day" />
          <div className="legend"><span><i style={{ background: 'var(--marigold)' }} />Units added</span><span><i style={{ background: 'var(--cobalt)' }} />Units sold</span></div></div>
      </div>

      <div className="grid two">
        <div className="card"><h3>Best sellers</h3>{a.bestSellers.length ? <HBars rows={a.bestSellers.map(b => ({ label: b.name, value: b.units }))} fmt={n => `${n} sold`} /> : <p className="mut">No sales in this period.</p>}</div>
        <div className="card"><h3>How customers pay</h3>{a.payModes.length ? <HBars rows={a.payModes.map(m => ({ label: m.mode, value: m.amount }))} fmt={money} /> : <p className="mut">No sales in this period.</p>}</div>
      </div>

      <div className="grid two">
        <div className="card"><h3>Stock trend</h3>
          <select value={pid} onChange={e => setPid(e.target.value)} aria-label="Product">{products.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
          {trend ? <LineChart data={trend.series} label={`Stock of ${trend.product.name}`} /> : <p className="mut">Add a product to see its stock trend.</p>}</div>
        <div className="card"><h3>Time to restock</h3>
          {a.reorder.length ? <table><thead><tr><th>Product</th><th className="num">Left</th><th className="num">Sells/day</th><th className="num">Suggest</th></tr></thead>
            <tbody>{a.reorder.map(r => <tr key={r.id}><td>{r.name}</td><td className="num">{r.qty}</td><td className="num">{r.perDay}</td><td className="num"><b>{r.suggest ? `+${r.suggest}` : '—'}</b></td></tr>)}</tbody></table>
            : <p className="mut">Nothing is running out soon.</p>}
          <p className="mut sm-t">Suggestions use the last 14 days of sales to cover two more weeks.</p></div>
      </div>
    </>
  );
}
