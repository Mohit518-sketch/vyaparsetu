import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useToast } from '../lib/toast.jsx';
import { Spinner } from '../components/ui.jsx';
import ShopForm from './ShopForm.jsx';

export default function ShopLayout() {
  const [shop, setShop] = useState(undefined), [err, setErr] = useState('');
  const toast = useToast();
  useEffect(() => { api('/shops/mine').then(setShop).catch(e => setErr(e.message)); }, []);
  if (err) return <div className="err">{err}</div>;
  if (shop === undefined) return <Spinner />;

  if (!shop) {
    return (
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <div className="page-h"><div><h1>Set up your shop</h1><p className="sub">This takes two minutes. After that you can add products and start receiving orders.</p></div></div>
        <ShopForm submitLabel="Register shop" onSubmit={async body => { setShop(await api('/shops', { method: 'POST', body })); toast('Shop registered. Add your first products.', 'ok'); }} />
      </div>
    );
  }
  const toggleOpen = async () => { try { setShop(await api('/shops/mine', { method: 'PATCH', body: { isOpen: !shop.isOpen } })); } catch (e) { toast(e.message, 'error'); } };
  return (
    <>
      <div className="page-h">
        <div><h1>{shop.name}</h1><p className="sub">{shop.address}{shop.verified && ' · Verified'}{shop.status === 'suspended' && ' · Suspended by admin'}</p></div>
        <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={shop.isOpen} onChange={toggleOpen} />{shop.isOpen ? 'Open for orders' : 'Closed'}</label>
      </div>
      {shop.status === 'suspended' && <div className="err">Your shop is suspended and hidden from customers. Contact the VyaparSetu admin.</div>}
      <nav className="nav" style={{ margin: '0 0 16px' }} aria-label="Shop sections">
        {[['', 'Overview'], ['inventory', 'Inventory'], ['billing', 'Counter billing'], ['orders', 'Orders'], ['settings', 'Shop settings']].map(([p, l]) => <NavLink key={p} end={p === ''} to={'/shop/' + p}>{l}</NavLink>)}
      </nav>
      <Outlet context={{ shop, setShop }} />
    </>
  );
}
