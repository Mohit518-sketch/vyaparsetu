import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, kmText, mins, money, walkMin, GURUGRAM } from '../lib/api.js';
import { useMeta } from '../lib/meta.jsx';
import { useCart } from '../lib/cart.jsx';
import { useToast } from '../lib/toast.jsx';
import { useShopRooms, useSocketEvent } from '../lib/socket.js';
import { useLive, searchPlace } from '../lib/location.js';
import { Circle, Clicks, Fix, MapContainer, Marker, Recenter, TileLayer, TILES, ATTR, shopIcon, youIcon } from '../components/maps.jsx';
import { Popup } from 'react-leaflet';
import { Empty, Modal, Price, Qty, Spinner } from '../components/ui.jsx';
import RouteCard from '../components/RouteCard.jsx';

const Verified = () => <svg className="verified" width="17" height="17" viewBox="0 0 24 24" aria-label="Verified by VyaparSetu" role="img"><path fill="currentColor" d="M12 1l3 2.2 3.7-.2 1.2 3.5 3 2.1-1.1 3.5 1.1 3.5-3 2.1-1.2 3.5-3.7-.2L12 23l-3-2.2-3.7.2-1.2-3.5-3-2.1L2.2 12 1.1 8.5l3-2.1L5.3 2.9 9 3.1z" /><path d="M7.5 12.3l3 3 6-6.5" stroke="#fff" strokeWidth="2.2" fill="none" /></svg>;

function stockText(p) {
  if (p.qty <= 0) return <span className="pill bad">Out of stock</span>;
  if (p.qty <= (p.lowStockAt ?? 5)) return <span className="warn sm-t" style={{ fontWeight: 600 }}>Only {p.qty} left</span>;
  return <span className="ok sm-t" style={{ fontWeight: 600 }}>{p.qty} in stock</span>;
}

export function ProductRow({ p, shop, extra }) {
  const cart = useCart(); const toast = useToast();
  const line = cart.items.find(i => i.id === p._id);
  const add = () => {
    if (cart.shop && cart.shop._id !== shop._id && cart.items.length && !confirm(`Your cart has items from ${cart.shop.name}. Start a new cart with ${shop.name}?`)) return;
    cart.add(shop, p); toast(`${p.name} added to cart`, 'ok');
  };
  return (
    <div className="prod">
      <div><div className="pn">{p.name}</div><div className="ps mut">{stockText(p)}{extra}</div></div>
      <div className="act">
        <Price value={p.price} mrp={p.mrp} />
        {p.qty > 0 && (line ? <Qty value={line.qty} max={p.qty} onChange={n => cart.setQty(p._id, n)} /> : <button className="sm" onClick={add} disabled={shop.openNow === false} title={shop.openNow === false ? 'This shop is closed right now' : ''}>Add</button>)}
      </div>
    </div>
  );
}

function ShopSheet({ id, pos, onClose }) {
  const [shop, setShop] = useState(null), [err, setErr] = useState(''), [tab, setTab] = useState('items'), [f, setF] = useState('');
  const load = useCallback(() => api(`/shops/${id}?lat=${pos[0]}&lng=${pos[1]}`).then(setShop).catch(e => setErr(e.message)), [id, pos]);
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useShopRooms([id]);
  useSocketEvent('inventory:update', e => { if (e.shop === id) load(); });
  const list = useMemo(() => (shop?.products || []).filter(p => !f || (p.name + p.tags.join(' ') + p.category).toLowerCase().includes(f.toLowerCase())), [shop, f]);
  const d = shop?.delivery;
  return (
    <Modal title={shop?.name || 'Shop'} onClose={onClose} wide>
      {err && <div className="err">{err}</div>}
      {!shop && !err && <Spinner />}
      {shop && (
        <>
          <div className="meta row l" style={{ gap: 6 }}>
            <span className={'pill ' + (shop.openNow ? 'ok' : 'bad')}>{shop.openNow ? 'Open now' : 'Closed'}</span>
            <span className="pill">{shop.hours?.open}–{shop.hours?.close}</span>
            {shop.dist !== undefined && <span className="pill">{kmText(shop.dist)} away</span>}
            {d?.enabled && <span className="pill blue">Delivers within {d.radiusKm} km</span>}
            {shop.verified && <span className="pill blue">Verified</span>}
          </div>
          <p className="mut" style={{ margin: '6px 0' }}>{shop.address}{shop.phone && <> · <a href={`tel:${shop.phone}`}>{shop.phone}</a></>}</p>
          {shop.description && <p>{shop.description}</p>}
          {d?.enabled && <p className="sm-t mut">Delivery {d.fee ? money(d.fee) : 'free'}{d.freeAbove > 0 && `, free above ${money(d.freeAbove)}`}{d.minOrder > 0 && `, minimum order ${money(d.minOrder)}`}.</p>}
          <div className="seg" style={{ margin: '6px 0 10px' }}>
            <button className={tab === 'items' ? 'on' : ''} onClick={() => setTab('items')}>Items ({shop.products.length})</button>
            <button className={tab === 'route' ? 'on' : ''} onClick={() => setTab('route')}>Directions</button>
          </div>
          {tab === 'items' && (
            <>
              <input placeholder="Search in this shop" value={f} onChange={e => setF(e.target.value)} aria-label="Search in this shop" />
              {list.map(p => <ProductRow key={p._id} p={p} shop={shop} />)}
              {!list.length && <p className="mut">Nothing matches “{f}”.</p>}
            </>
          )}
          {tab === 'route' && <RouteCard from={pos} to={[shop.location.coordinates[1], shop.location.coordinates[0]]} toLabel={shop.name} />}
        </>
      )}
    </Modal>
  );
}

export default function Discover() {
  const meta = useMeta(); const cart = useCart();
  const [pos, setPos] = useState(() => { try { return JSON.parse(sessionStorage.getItem('vs_pos')) || GURUGRAM; } catch { return GURUGRAM; } });
  const [radius, setRadius] = useState(3), [q, setQ] = useState(''), [category, setCategory] = useState(''), [inStock, setInStock] = useState(false), [view, setView] = useState('shops');
  const [shops, setShops] = useState(null), [err, setErr] = useState(''), [open, setOpen] = useState(null);
  const [place, setPlace] = useState(''), [places, setPlaces] = useState([]), [placeMsg, setPlaceMsg] = useState('');
  const live = useLive((a, b) => setPos([a, b]));

  useEffect(() => { sessionStorage.setItem('vs_pos', JSON.stringify(pos)); }, [pos]);

  const key = `${pos[0].toFixed(4)},${pos[1].toFixed(4)}|${radius}|${q}|${category}|${inStock}`;
  const load = useCallback(() => {
    const p = new URLSearchParams({ lat: pos[0], lng: pos[1], radius, q });
    if (category) p.set('category', category);
    if (inStock) p.set('inStock', '1');
    return api('/shops/nearby?' + p).then(d => { setShops(d); setErr(''); }).catch(e => setErr(e.message));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(load, 280); return () => clearTimeout(t); }, [load]);

  // Real-time: one websocket room per listed shop; patch stock in place, reload only when a product is new.
  useShopRooms((shops || []).map(s => s._id));
  const reload = useRef(null);
  useSocketEvent('inventory:update', e => {
    cart.sync(e.product, e.qty, e.deleted);
    setShops(cur => {
      if (!cur) return cur;
      let known = true;
      const next = cur.map(s => {
        if (s._id !== e.shop) return s;
        if (e.deleted) return { ...s, products: s.products.filter(p => p._id !== e.product) };
        if (!s.products.some(p => p._id === e.product)) { known = false; return s; }
        return { ...s, products: s.products.map(p => (p._id === e.product ? { ...p, qty: e.qty, price: e.price ?? p.price } : p)) };
      });
      if (!known) { clearTimeout(reload.current); reload.current = setTimeout(load, 400); }
      return next;
    });
  });

  const doPlace = async e => {
    e.preventDefault(); if (!place.trim()) return; setPlaceMsg('Searching…');
    try { const r = await searchPlace(place); setPlaces(r); setPlaceMsg(r.length ? '' : 'No place found. Try a sector, area or pincode.'); } catch (x) { setPlaceMsg(x.message); }
  };

  const flat = useMemo(() => (shops || []).flatMap(s => s.products.map(p => ({ p, s }))).sort((a, b) => a.p.price - b.p.price), [shops]);

  return (
    <>
      <div className="page-h"><div><h1>Shops near you</h1><p className="sub">Search a product to see which shop has it, and for how much.</p></div></div>
      <div className="split">
        <div>
          <div className="card">
            <label style={{ marginTop: 0 }}>What do you need?<input value={q} onChange={e => setQ(e.target.value)} placeholder="e.g. maggi, salt, butter, notebook" type="search" /></label>
            <div className="chips" role="group" aria-label="Category">
              <button className={'chip' + (!category ? ' on' : '')} onClick={() => setCategory('')}>All</button>
              {meta.categories.filter(c => c !== 'Other').map(c => <button key={c} className={'chip' + (category === c ? ' on' : '')} onClick={() => setCategory(category === c ? '' : c)}>{c}</button>)}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <label style={{ flex: 1, minWidth: 180, margin: 0 }}>Within <b>{radius} km</b><input type="range" min="1" max="10" value={radius} onChange={e => setRadius(+e.target.value)} /></label>
              <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={inStock} onChange={e => setInStock(e.target.checked)} />In stock only</label>
            </div>
            <hr />
            <div className="row l">
              <button onClick={live.toggle} className={live.on ? 'ghost' : ''}>{live.on ? '■ Stop live location' : '◎ Use my live location'}</button>
              <span className="mut sm-t">{live.on ? (live.acc ? `Live · accuracy ±${Math.round(live.acc)} m` : 'Waiting for location…') : 'or tap the map / search a place'}</span>
            </div>
            {live.err && <div className="err">{live.err}</div>}
            <form onSubmit={doPlace} className="row l" style={{ marginTop: 6, alignItems: 'flex-end' }}>
              <label style={{ flex: 1, margin: 0, minWidth: 200 }}>Search an area or pincode<input value={place} onChange={e => setPlace(e.target.value)} placeholder="Sector 14 Gurugram" /></label>
              <button className="ghost">Search</button>
            </form>
            {placeMsg && <p className="mut sm-t" style={{ marginTop: 6 }}>{placeMsg}</p>}
            {places.length > 0 && <div className="stack" style={{ marginTop: 6 }}>{places.map((p, i) => <button key={i} className="ghost sm" style={{ display: 'block', textAlign: 'left', width: '100%' }} onClick={() => { setPos(p.pos); setPlaces([]); setPlace(''); }}>{p.label.slice(0, 90)}</button>)}</div>}
          </div>

          <div className="row" style={{ margin: '4px 0 10px' }}>
            <b>{shops ? `${shops.length} shop${shops.length === 1 ? '' : 's'} found` : 'Looking…'}</b>
            <span className="seg"><button className={view === 'shops' ? 'on' : ''} onClick={() => setView('shops')}>Nearest shops</button><button className={view === 'price' ? 'on' : ''} onClick={() => setView('price')}>Compare prices</button></span>
          </div>
          {err && <div className="err">{err}</div>}
          {!shops && !err && <Spinner />}

          {shops && view === 'shops' && shops.map(s => (
            <article className="card shop" key={s._id}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <div>
                  <h3>{s.name}{s.verified && <Verified />}</h3>
                  <div className="mut sm-t">{s.address}</div>
                </div>
                <div style={{ textAlign: 'right' }}><b>{kmText(s.dist)}</b><div className="mut sm-t">{mins(walkMin(s.dist))} walk</div></div>
              </div>
              <div className="meta">
                <span className={'pill ' + (s.openNow ? 'ok' : 'bad')}>{s.openNow ? 'Open now' : s.isOpen === false ? 'Closed today' : `Closed · opens ${s.hours?.open}`}</span>
                <span className="pill">{s.category}</span>
                {s.delivery?.enabled && <span className="pill blue">Delivery{s.delivery.fee ? ` ${money(s.delivery.fee)}` : ' free'}</span>}
              </div>
              {s.products.slice(0, q || category ? 8 : 4).map(p => <ProductRow key={p._id} p={p} shop={s} />)}
              {!s.products.length && <p className="mut">No products listed yet.</p>}
              <div className="row" style={{ marginTop: 8 }}>
                <button className="ghost sm" onClick={() => setOpen(s._id)}>{s.products.length > 4 && !q && !category ? `All items · directions` : 'Details · directions'}</button>
                {s.phone && <a className="sm-t" href={`tel:${s.phone}`}>Call {s.phone}</a>}
              </div>
            </article>
          ))}

          {shops && view === 'price' && (
            <div className="card">
              {!q && !category && <p className="note">Type a product above (for example “maggi”) and this list ranks every nearby shop by price.</p>}
              {flat.slice(0, 80).map(({ p, s }, i) => (
                <div key={p._id}>
                  <ProductRow p={p} shop={s} extra={<> · <b>{s.name}</b> · {kmText(s.dist)}</>} />
                  {i === 0 && flat.length > 1 && q && <div className="sm-t ok" style={{ margin: '-4px 0 6px' }}>Lowest price</div>}
                </div>
              ))}
              {!flat.length && <p className="mut">No matching items.</p>}
            </div>
          )}

          {shops && !shops.length && (
            <Empty title={q || category ? 'No shop nearby has that' : `No shops within ${radius} km`}>
              <p>Try a bigger radius, a different spelling, or move the map pin.</p>
              {radius < 10 && <button onClick={() => setRadius(10)}>Search within 10 km</button>}
            </Empty>
          )}
        </div>

        <div className="sticky col-map">
          <div className="card" style={{ padding: 10 }}>
            <MapContainer center={pos} zoom={14} className="map tall" style={{ margin: 0 }}>
              <TileLayer url={TILES} attribution={ATTR} />
              <Fix /><Clicks onPick={(a, b) => { if (!live.on) setPos([a, b]); }} /><Recenter pos={pos} />
              <Circle center={pos} radius={radius * 1000} pathOptions={{ color: '#2438b8', fillOpacity: 0.05, weight: 1.5 }} />
              {live.acc && <Circle center={pos} radius={live.acc} pathOptions={{ color: '#1b6cff', fillOpacity: 0.12, weight: 1 }} />}
              <Marker position={pos} icon={youIcon} interactive={false} />
              {(shops || []).map(s => (
                <Marker key={s._id} position={[s.location.coordinates[1], s.location.coordinates[0]]} icon={shopIcon(s.name, { gold: s.verified, dim: !s.openNow })} eventHandlers={{ click: () => setOpen(s._id) }}>
                  <Popup><b>{s.name}</b><br />{kmText(s.dist)} away</Popup>
                </Marker>
              ))}
            </MapContainer>
            <p className="mut sm-t" style={{ margin: '6px 4px 0' }}>Blue dot is you. Tap the map to move it. Gold pins are verified shops, grey pins are closed.</p>
          </div>
        </div>
      </div>
      {open && <ShopSheet id={open} pos={pos} onClose={() => setOpen(null)} />}
      {cart.count > 0 && <CartBar />}
    </>
  );
}

export function CartBar() {
  const c = useCart();
  return (
    <div className="cartbar" role="region" aria-label="Cart">
      <span><b>{c.count}</b> item{c.count === 1 ? '' : 's'} from {c.shop?.name} · <b>{money(c.subtotal)}</b></span>
      <Link to="/cart"><button>View cart</button></Link>
    </div>
  );
}
