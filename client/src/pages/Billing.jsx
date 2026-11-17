import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api, money } from '../lib/api.js';
import { useToast } from '../lib/toast.jsx';
import { useShopRooms, useSocketEvent } from '../lib/socket.js';
import BarcodeScanner from '../components/BarcodeScanner.jsx';
import OmrPayment from '../components/OmrPayment.jsx';
import { Empty, Modal, Qty, Receipt, Spinner } from '../components/ui.jsx';

/** Counter billing (POS) for walk-in customers: scan or search items, choose the payment mode on the OMR sheet, print the bill. */
export default function Billing() {
  const { shop } = useOutletContext(); const toast = useToast();
  const [products, setProducts] = useState(null), [lines, setLines] = useState([]), [q, setQ] = useState(''), [name, setName] = useState(''), [pay, setPay] = useState(null);
  const [scan, setScan] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [done, setDone] = useState(null);
  const load = useCallback(() => api('/products/mine').then(setProducts).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useShopRooms([shop._id]); useSocketEvent('inventory:update', e => { if (e.shop === shop._id) load(); });

  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const found = useMemo(() => (products || []).filter(p => !q || `${p.name} ${p.sku} ${p.barcode} ${p.tags.join(' ')}`.toLowerCase().includes(q.toLowerCase())).slice(0, 24), [products, q]);

  const add = p => {
    if (p.qty < 1) return toast(`${p.name} is out of stock`, 'error');
    setLines(ls => { const i = ls.findIndex(l => l.id === p._id); return i >= 0 ? ls.map((l, k) => (k === i ? { ...l, qty: Math.min(p.qty, l.qty + 1), max: p.qty } : l)) : [...ls, { id: p._id, name: p.name, price: p.price, qty: 1, max: p.qty }]; });
  };
  const onScan = code => {
    setScan(false);
    const p = (products || []).find(x => x.barcode === code);
    p ? (add(p), toast(`Added ${p.name}`, 'ok')) : toast(`No product with barcode ${code}. Add it in Inventory first.`, 'error');
  };

  const bill = async () => {
    setErr('');
    if (!lines.length) return setErr('Add at least one item to the bill.');
    if (!pay) return setErr('Fill one payment bubble first.');
    setBusy(true);
    try { setDone(await api('/orders/bill', { method: 'POST', body: { payMode: pay, customerName: name, items: lines.map(l => ({ productId: l.id, qty: l.qty })) } })); setLines([]); setPay(null); setName(''); load(); }
    catch (e) { setErr(e.message); load(); } finally { setBusy(false); }
  };

  return (
    <div className="split">
      <div className="card">
        <div className="row"><h3 style={{ margin: 0 }}>Add items</h3><button className="gold sm" onClick={() => setScan(true)}>◉ Scan barcode</button></div>
        <input type="search" placeholder="Search by name, SKU or barcode" value={q} onChange={e => setQ(e.target.value)} aria-label="Search items" autoFocus />
        {!products && <Spinner />}
        {products && !products.length && <Empty title="No products yet"><p>Add products in Inventory first.</p></Empty>}
        {found.map(p => (
          <div className="prod" key={p._id}><div><div className="pn">{p.name}</div><div className={'ps ' + (p.qty === 0 ? 'bad' : 'mut')}>{p.qty === 0 ? 'Out of stock' : `${p.qty} in stock`} · {money(p.price)}</div></div>
            <button className="sm" disabled={p.qty < 1} onClick={() => add(p)}>Add</button></div>
        ))}
      </div>

      <div className="sticky">
        <div className="card">
          <h3>Current bill</h3>
          {!lines.length && <p className="mut">Nothing added yet. Scan or tap Add on an item.</p>}
          {lines.map(l => (
            <div className="prod" key={l.id}><div><div className="pn">{l.name}</div><div className="ps mut">{money(l.price)} each</div></div>
              <div className="act"><Qty value={l.qty} max={l.max} onChange={n => setLines(ls => ls.map(x => (x.id === l.id ? { ...x, qty: n } : x)))} /><b style={{ minWidth: 58, textAlign: 'right' }}>{money(l.price * l.qty)}</b>
                <button className="ghost sm" aria-label={`Remove ${l.name}`} onClick={() => setLines(ls => ls.filter(x => x.id !== l.id))}>✕</button></div></div>
          ))}
          <div className="row" style={{ marginTop: 8 }}><h3 style={{ margin: 0 }}>Total</h3><h3 style={{ margin: 0 }}>{money(total)}</h3></div>
          <label>Customer name (optional)<input value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="Walk-in customer" /></label>
          <OmrPayment value={pay} onChange={setPay} amount={String(total)} />
          {err && <div className="err" role="alert">{err}</div>}
          <button className="wide gold" style={{ marginTop: 8 }} onClick={bill} disabled={busy || !lines.length}>{busy ? 'Saving…' : `Generate bill · ${money(total)}`}</button>
        </div>
      </div>

      {scan && <BarcodeScanner onClose={() => setScan(false)} onDetect={onScan} />}
      {done && <Modal title="Bill generated" onClose={() => setDone(null)}><Receipt order={done} shop={shop} /><div className="row" style={{ marginTop: 10 }}><button className="ghost" onClick={() => setDone(null)}>New bill</button><button onClick={() => window.print()}>Print bill</button></div></Modal>}
    </div>
  );
}
