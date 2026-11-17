import { useState } from 'react';
import { useMeta } from '../lib/meta.jsx';
import { GURUGRAM } from '../lib/api.js';
import { locateOnce, searchPlace } from '../lib/location.js';
import { PinPicker } from '../components/maps.jsx';

/** Shop profile form: used for first-time registration and for Settings. */
export default function ShopForm({ initial, onSubmit, submitLabel }) {
  const meta = useMeta();
  const s = initial;
  const [f, setF] = useState({
    name: s?.name || '', address: s?.address || '', phone: s?.phone || '', description: s?.description || '',
    category: s?.category || 'Kirana / General store', isOpen: s?.isOpen ?? true,
    open: s?.hours?.open || '09:00', close: s?.hours?.close || '21:00',
    dEnabled: s?.delivery?.enabled || false, dRadius: s?.delivery?.radiusKm ?? 3, dFee: s?.delivery?.fee ?? 20, dFree: s?.delivery?.freeAbove ?? 0, dMin: s?.delivery?.minOrder ?? 0,
  });
  const [pos, setPos] = useState(s ? [s.location.coordinates[1], s.location.coordinates[0]] : GURUGRAM);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [q, setQ] = useState(''), [hits, setHits] = useState([]);
  const set = k => e => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const here = async () => { try { setPos(await locateOnce()); setErr(''); } catch (e) { setErr(e.message); } };
  const find = async e => { e.preventDefault(); try { setHits(await searchPlace(q)); } catch (x) { setErr(x.message); } };
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      await onSubmit({
        name: f.name, address: f.address, phone: f.phone, description: f.description, category: f.category, isOpen: f.isOpen,
        hours: { open: f.open, close: f.close }, lat: pos[0], lng: pos[1],
        delivery: { enabled: f.dEnabled, radiusKm: +f.dRadius, fee: +f.dFee, freeAbove: +f.dFree, minOrder: +f.dMin },
      });
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit}>
      <div className="card">
        <h3>About your shop</h3>
        <div className="grid two">
          <label>Shop name<input required value={f.name} onChange={set('name')} /></label>
          <label>Type of shop<select value={f.category} onChange={set('category')}>{meta.shopTypes.map(t => <option key={t}>{t}</option>)}</select></label>
          <label>Address<input value={f.address} onChange={set('address')} placeholder="Sector 14, Gurugram, Haryana" /></label>
          <label>Phone (shown to customers)<input value={f.phone} onChange={set('phone')} inputMode="tel" /></label>
        </div>
        <label>Short description<textarea maxLength={400} value={f.description} onChange={set('description')} placeholder="What do you sell? Anything customers should know?" /></label>
        <div className="grid">
          <label>Opens<input type="time" value={f.open} onChange={set('open')} /></label>
          <label>Closes<input type="time" value={f.close} onChange={set('close')} /></label>
        </div>
        <label className="check"><input type="checkbox" checked={f.isOpen} onChange={set('isOpen')} />Shop is open (switch off to stop taking orders)</label>
      </div>

      <div className="card">
        <h3>Where is your shop?</h3>
        <p className="mut sm-t">Customers find you by this point. Tap the map, search a place, or use your current location. Latitude and longitude are filled in for you.</p>
        <PinPicker pos={pos} onPick={(a, b) => setPos([a, b])} />
        <div className="row l"><span className="mut sm-t">{pos[0].toFixed(5)}, {pos[1].toFixed(5)}</span><button type="button" className="ghost sm" onClick={here}>◎ Use my current location</button></div>
        <div className="row l" style={{ alignItems: 'flex-end' }}>
          <label style={{ flex: 1, margin: 0 }}>Search a place<input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); find(e); } }} placeholder="Sector 14 Market Gurugram" /></label>
          <button type="button" className="ghost sm" onClick={find}>Search</button>
        </div>
        {hits.map((h, i) => <button key={i} type="button" className="ghost sm" style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 4 }} onClick={() => { setPos(h.pos); setHits([]); }}>{h.label.slice(0, 90)}</button>)}
      </div>

      <div className="card">
        <h3>Home delivery</h3>
        <label className="check"><input type="checkbox" checked={f.dEnabled} onChange={set('dEnabled')} />I deliver orders to customers</label>
        {f.dEnabled && (
          <div className="grid" style={{ marginTop: 6 }}>
            <label>Delivery radius (km)<input type="number" min="0.5" max="25" step="0.5" value={f.dRadius} onChange={set('dRadius')} /></label>
            <label>Delivery fee (₹)<input type="number" min="0" value={f.dFee} onChange={set('dFee')} /></label>
            <label>Free above (₹, 0 = never)<input type="number" min="0" value={f.dFree} onChange={set('dFree')} /></label>
            <label>Minimum order (₹)<input type="number" min="0" value={f.dMin} onChange={set('dMin')} /></label>
          </div>
        )}
      </div>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="wide" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
    </form>
  );
}
