import { useCallback, useEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api, money } from '../lib/api.js';
import { useMeta } from '../lib/meta.jsx';
import { useToast } from '../lib/toast.jsx';
import { useShopRooms, useSocketEvent } from '../lib/socket.js';
import BarcodeScanner from '../components/BarcodeScanner.jsx';
import { Empty, Modal, Spinner } from '../components/ui.jsx';

const BLANK = { barcode: '', name: '', price: '', mrp: '', qty: 10, category: 'Grocery', tags: '', unit: '', sku: '', lowStockAt: 5 };
const SOURCE = { builtin: 'built-in catalogue', community: 'other VyaparSetu shops', openfoodfacts: 'Open Food Facts' };

/** Minimal CSV parser (quotes supported): first row = header. */
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some(x => x.trim())) rows.push(row);
  if (rows.length < 2) return [];
  const head = rows[0].map(h => h.trim().toLowerCase());
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()]))).map(o => ({
    name: o.name || o.product, price: +o.price, qty: +(o.qty ?? o.quantity ?? o.stock ?? 0), barcode: o.barcode || '', category: o.category || 'Other', tags: o.tags || '', unit: o.unit || '', sku: o.sku || '',
  }));
}

function ImportModal({ onClose, onDone }) {
  const [text, setText] = useState(''), [res, setRes] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const rows = parseCsv(text);
  const go = async () => { setBusy(true); setErr(''); try { setRes(await api('/products/import', { method: 'POST', body: { items: rows } })); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <Modal title="Import products from CSV" onClose={onClose} wide>
      <p className="mut sm-t">Columns: <span className="kbd">name, price, qty, barcode, category, tags, unit, sku</span>. Existing products (same barcode or name) are restocked.</p>
      <input type="file" accept=".csv,text/csv" onChange={async e => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} aria-label="Choose CSV file" />
      <label>…or paste CSV here<textarea rows={6} value={text} onChange={e => setText(e.target.value)} placeholder={'name,price,qty,category\nParle-G 400g,40,24,Snacks'} /></label>
      {text && <p className="sm-t">{rows.length} row{rows.length === 1 ? '' : 's'} found.</p>}
      {err && <div className="err">{err}</div>}
      {res && <div className="info">Added {res.added}, restocked {res.restocked}.{res.errors.length > 0 && <> {res.errors.length} skipped: {res.errors.slice(0, 3).map(e => `row ${e.row} (${e.error})`).join('; ')}</>}</div>}
      <div className="row"><button className="ghost" onClick={onClose}>{res ? 'Close' : 'Cancel'}</button><button onClick={go} disabled={!rows.length || busy || !!res}>{busy ? 'Importing…' : `Import ${rows.length} rows`}</button></div>
    </Modal>
  );
}

function EditModal({ p, onClose, onSaved }) {
  const meta = useMeta(); const toast = useToast();
  const [f, setF] = useState({ name: p.name, price: p.price, mrp: p.mrp || '', category: p.category, tags: p.tags.join(', '), unit: p.unit, sku: p.sku, barcode: p.barcode, lowStockAt: p.lowStockAt, qty: p.qty });
  const [err, setErr] = useState('');
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const save = async e => {
    e.preventDefault();
    try {
      await api('/products/' + p._id, { method: 'PUT', body: { ...f, price: +f.price, mrp: +f.mrp || 0, lowStockAt: +f.lowStockAt } });
      if (+f.qty !== p.qty) await api(`/products/${p._id}/stock`, { method: 'PATCH', body: { set: +f.qty } });
      toast('Product updated', 'ok'); onSaved();
    } catch (x) { setErr(x.message); }
  };
  return (
    <Modal title={`Edit ${p.name}`} onClose={onClose} wide>
      <form onSubmit={save}>
        <div className="grid two">
          <label>Name<input required value={f.name} onChange={set('name')} /></label>
          <label>Category<select value={f.category} onChange={set('category')}>{meta.categories.map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Price (₹)<input required type="number" min="0" step="any" value={f.price} onChange={set('price')} /></label>
          <label>MRP (₹, optional)<input type="number" min="0" step="any" value={f.mrp} onChange={set('mrp')} /></label>
          <label>Stock<input required type="number" min="0" value={f.qty} onChange={set('qty')} /></label>
          <label>Low-stock warning at<input type="number" min="0" value={f.lowStockAt} onChange={set('lowStockAt')} /></label>
          <label>SKU<input value={f.sku} onChange={set('sku')} /></label>
          <label>Barcode<input value={f.barcode} onChange={set('barcode')} /></label>
          <label>Unit<input value={f.unit} onChange={set('unit')} placeholder="500 g" /></label>
          <label>Tags (comma separated)<input value={f.tags} onChange={set('tags')} /></label>
        </div>
        {err && <div className="err">{err}</div>}
        <div className="row"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button>Save changes</button></div>
      </form>
    </Modal>
  );
}

export default function Inventory() {
  const { shop } = useOutletContext(); const meta = useMeta(); const toast = useToast();
  const [products, setProducts] = useState(null), [f, setF] = useState(BLANK), [msg, setMsg] = useState(''), [err, setErr] = useState('');
  const [scan, setScan] = useState(false), [imp, setImp] = useState(false), [edit, setEdit] = useState(null), [q, setQ] = useState(''), [cat, setCat] = useState(''), [more, setMore] = useState(false), [busy, setBusy] = useState(false);
  const nameRef = useRef();

  const load = useCallback(() => api('/products/mine').then(setProducts).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useShopRooms([shop._id]);
  const timer = useRef();
  useSocketEvent('inventory:update', e => {
    if (e.shop !== shop._id) return;
    setProducts(cur => {
      if (!cur) return cur;
      if (e.deleted) return cur.filter(p => p._id !== e.product);
      if (!cur.some(p => p._id === e.product)) { clearTimeout(timer.current); timer.current = setTimeout(load, 300); return cur; }
      return cur.map(p => (p._id === e.product ? { ...p, qty: e.qty, price: e.price ?? p.price } : p));
    });
  });

  const lookup = async code => {
    setF(v => ({ ...v, barcode: code })); setMsg('');
    if (code.length < 6) return;
    try {
      const b = await api('/barcode/' + encodeURIComponent(code));
      setF(v => ({ ...v, barcode: code, name: b.name, price: b.price ?? v.price, category: b.category || v.category, unit: b.unit || v.unit }));
      setMsg(`Filled from ${SOURCE[b.source] || 'catalogue'}.${b.price == null ? ' Enter your selling price.' : ''}`);
      setTimeout(() => nameRef.current?.focus(), 0);
    } catch { setMsg('Barcode not in the catalogue. Enter the details once and other shops will get them auto-filled.'); }
  };

  const add = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const p = await api('/products', { method: 'POST', body: { ...f, price: +f.price, mrp: +f.mrp || 0, qty: +f.qty, lowStockAt: +f.lowStockAt } });
      toast(p.restocked ? `${p.name} restocked (now ${p.qty})` : `${p.name} added`, 'ok');
      setF({ ...BLANK, category: f.category }); setMsg(''); load();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const adjust = async (p, delta) => { try { await api(`/products/${p._id}/stock`, { method: 'PATCH', body: { delta } }); } catch (x) { toast(x.message, 'error'); } };
  const remove = async p => { if (confirm(`Delete ${p.name}?`)) { try { await api('/products/' + p._id, { method: 'DELETE' }); load(); } catch (x) { toast(x.message, 'error'); } } };

  const shown = (products || []).filter(p => (!cat || p.category === cat) && (!q || `${p.name} ${p.sku} ${p.barcode} ${p.tags.join(' ')}`.toLowerCase().includes(q.toLowerCase())));
  const set = k => e => setF({ ...f, [k]: e.target.value });

  return (
    <>
      <form className="card" onSubmit={add}>
        <div className="row"><h3 style={{ margin: 0 }}>Add a product</h3><div className="row l"><button type="button" className="ghost sm" onClick={() => setImp(true)}>Import CSV</button></div></div>
        <div className="row l" style={{ alignItems: 'flex-end', marginTop: 6 }}>
          <label style={{ flex: 1, minWidth: 200, margin: 0 }}>Barcode (optional)<input value={f.barcode} onChange={e => lookup(e.target.value.trim())} placeholder="8901058000290" inputMode="numeric" /></label>
          <button type="button" className="gold" onClick={() => setScan(true)}>◉ Scan with camera</button>
        </div>
        {msg && <p className="info sm-t">{msg}</p>}
        <div className="grid">
          <label>Product name<input ref={nameRef} required value={f.name} onChange={set('name')} /></label>
          <label>Selling price (₹)<input required type="number" min="0" step="any" value={f.price} onChange={set('price')} /></label>
          <label>Quantity<input required type="number" min="0" value={f.qty} onChange={set('qty')} /></label>
          <label>Category<select value={f.category} onChange={set('category')}>{meta.categories.map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        {more && <div className="grid">
          <label>Tags<input value={f.tags} onChange={set('tags')} placeholder="noodles, instant" /></label>
          <label>SKU (auto if empty)<input value={f.sku} onChange={set('sku')} /></label>
          <label>MRP (₹)<input type="number" min="0" step="any" value={f.mrp} onChange={set('mrp')} /></label>
          <label>Unit<input value={f.unit} onChange={set('unit')} placeholder="70 g" /></label>
          <label>Low-stock warning at<input type="number" min="0" value={f.lowStockAt} onChange={set('lowStockAt')} /></label>
        </div>}
        {err && <div className="err" role="alert">{err}</div>}
        <div className="row l"><button disabled={busy}>Add / restock</button><button type="button" className="btn-link" onClick={() => setMore(m => !m)}>{more ? 'Fewer details' : 'More details (tags, SKU, MRP…)'}</button></div>
        <p className="mut sm-t">Adding a product that already exists adds to its stock and updates the price.</p>
      </form>

      <div className="card scroll">
        <div className="row"><h3 style={{ margin: 0 }}>Inventory {products && `(${products.length})`}</h3>
          <div className="row l"><input style={{ width: 200, margin: 0 }} type="search" placeholder="Search name, SKU, barcode" value={q} onChange={e => setQ(e.target.value)} aria-label="Search inventory" />
            <select style={{ width: 160, margin: 0 }} value={cat} onChange={e => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{meta.categories.map(c => <option key={c}>{c}</option>)}</select></div></div>
        {!products && <Spinner />}
        {products && !products.length && <Empty title="No products yet"><p>Add your first product above. Scan its barcode to save typing.</p></Empty>}
        {products && products.length > 0 && (
          <table><thead><tr><th>Product</th><th>Category</th><th className="num">Price</th><th className="num">Stock</th><th>Adjust</th><th /></tr></thead>
            <tbody>{shown.map(p => (
              <tr key={p._id} className={p.qty === 0 ? 'out' : p.qty <= p.lowStockAt ? 'low' : ''}>
                <td><b>{p.name}</b><div className="mut sm-t">{p.sku}{p.barcode && ` · ${p.barcode}`}{p.tags.length > 0 && ` · ${p.tags.join(', ')}`}</div></td>
                <td>{p.category}</td><td className="num">{money(p.price)}</td>
                <td className={'num ' + (p.qty === 0 ? 'bad' : p.qty <= p.lowStockAt ? 'warn' : '')}><b>{p.qty}</b>{p.qty === 0 ? ' · out' : p.qty <= p.lowStockAt ? ' · low' : ''}</td>
                <td><span className="qty"><button aria-label={`Decrease ${p.name}`} onClick={() => adjust(p, -1)} disabled={p.qty < 1}>−</button><span /><button aria-label={`Increase ${p.name}`} onClick={() => adjust(p, 1)}>+</button></span>{' '}<button className="ghost sm" onClick={() => adjust(p, 10)}>+10</button></td>
                <td><button className="ghost sm" onClick={() => setEdit(p)}>Edit</button> <button className="ghost sm danger" onClick={() => remove(p)}>Delete</button></td>
              </tr>))}</tbody></table>
        )}
        {products && products.length > 0 && !shown.length && <p className="mut">Nothing matches your search.</p>}
      </div>

      {scan && <BarcodeScanner onClose={() => setScan(false)} onDetect={code => { setScan(false); lookup(code); }} />}
      {imp && <ImportModal onClose={() => setImp(false)} onDone={load} />}
      {edit && <EditModal p={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </>
  );
}
