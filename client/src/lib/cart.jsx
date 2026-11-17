import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const Ctx = createContext(null);
export const useCart = () => useContext(Ctx);

/** A cart belongs to ONE shop. Items keep a snapshot of the product so the cart renders instantly. */
export function CartProvider({ children }) {
  const [cart, setCart] = useState(() => { try { return JSON.parse(localStorage.getItem('vs_cart') || 'null') || { shop: null, items: [] }; } catch { return { shop: null, items: [] }; } });
  useEffect(() => { localStorage.setItem('vs_cart', JSON.stringify(cart)); }, [cart]);

  const add = useCallback((shop, p, qty = 1) => {
    setCart(c => {
      const base = c.shop && c.shop._id !== shop._id ? { shop: null, items: [] } : c;
      const items = [...base.items];
      const i = items.findIndex(x => x.id === p._id);
      const max = p.qty;
      if (i >= 0) items[i] = { ...items[i], qty: Math.min(max, items[i].qty + qty), max, price: p.price };
      else items.push({ id: p._id, name: p.name, price: p.price, qty: Math.min(max, qty), max });
      return { shop: { _id: shop._id, name: shop.name, address: shop.address, delivery: shop.delivery, location: shop.location, phone: shop.phone }, items };
    });
  }, []);
  const setQty = useCallback((id, qty) => setCart(c => ({ ...c, items: c.items.map(i => (i.id === id ? { ...i, qty: Math.max(1, Math.min(i.max, qty)) } : i)) })), []);
  const remove = useCallback(id => setCart(c => { const items = c.items.filter(i => i.id !== id); return items.length ? { ...c, items } : { shop: null, items: [] }; }), []);
  const clear = useCallback(() => setCart({ shop: null, items: [] }), []);
  /** Keep cart in sync with live stock: lower the quantity or drop items that sold out. */
  const sync = useCallback((productId, qty, deleted) => setCart(c => {
    if (!c.items.some(i => i.id === productId)) return c;
    const items = c.items.flatMap(i => i.id !== productId ? [i] : deleted || qty <= 0 ? [] : [{ ...i, max: qty, qty: Math.min(i.qty, qty) }]);
    return items.length ? { ...c, items } : { shop: null, items: [] };
  }), []);

  const count = cart.items.reduce((s, i) => s + i.qty, 0);
  const subtotal = cart.items.reduce((s, i) => s + i.qty * i.price, 0);
  const value = useMemo(() => ({ ...cart, count, subtotal, add, setQty, remove, clear, sync }), [cart, count, subtotal, add, setQty, remove, clear, sync]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
