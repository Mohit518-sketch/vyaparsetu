import { BrowserRouter, Navigate, NavLink, Route, Routes, Link } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import { CartProvider, useCart } from './lib/cart.jsx';
import { MetaProvider } from './lib/meta.jsx';
import { ToastProvider, useToast } from './lib/toast.jsx';
import { STATUS } from './lib/api.js';
import { useSocketEvent } from './lib/socket.js';
import { Logo } from './components/ui.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Discover from './pages/Discover.jsx';
import Cart from './pages/Cart.jsx';
import Orders from './pages/Orders.jsx';
import OrderDetail from './pages/OrderDetail.jsx';
import ShopLayout from './pages/ShopLayout.jsx';
import ShopOverview from './pages/ShopOverview.jsx';
import Inventory from './pages/Inventory.jsx';
import Billing from './pages/Billing.jsx';
import ShopOrders from './pages/ShopOrders.jsx';
import ShopSettings from './pages/ShopSettings.jsx';
import Admin from './pages/Admin.jsx';
import Account from './pages/Account.jsx';

/** Live notifications over the websocket (private per-user room). */
function Notifier() {
  const { user } = useAuth(); const toast = useToast();
  useSocketEvent('order:new', e => { if (user.role === 'shopkeeper') toast(`New order ${e.orderNo}`, 'ok'); });
  useSocketEvent('order:update', e => toast(user.role === 'customer' ? `Order ${e.orderNo}: ${STATUS[e.status] || e.status}${e.payment === 'paid' ? ' · paid' : ''}` : `Order ${e.orderNo}: ${STATUS[e.status] || e.status}`));
  return null;
}

function Header() {
  const { user, logout } = useAuth(); const cart = useCart();
  const links = user.role === 'customer' ? [['/discover', 'Discover'], ['/cart', `Cart${cart.count ? ` (${cart.count})` : ''}`], ['/orders', 'My orders'], ['/account', 'Account']]
    : user.role === 'shopkeeper' ? [['/shop', 'My shop'], ['/account', 'Account']] : [['/admin', 'Admin'], ['/account', 'Account']];
  return (
    <header className="top">
      <div className="awning" aria-hidden="true" />
      <div className="top-in">
        <Link to="/" className="brand"><Logo /> VyaparSetu</Link>
        <nav className="nav" aria-label="Main">{links.map(([to, l]) => <NavLink key={to} to={to} end={to === '/shop'}>{l}</NavLink>)}</nav>
        <div className="top-r"><span className="who"><b>{user.name}</b>{user.role}</span><button className="ghost sm" onClick={logout}>Log out</button></div>
      </div>
    </header>
  );
}

function Shell() {
  const { user } = useAuth();
  if (!user) return <><header className="top"><div className="awning" aria-hidden="true" /><div className="top-in"><span className="brand"><Logo /> VyaparSetu</span></div></header><main><AuthPage /></main></>;
  const home = user.role === 'customer' ? '/discover' : user.role === 'shopkeeper' ? '/shop' : '/admin';
  return (
    <>
      <Notifier />
      <Header />
      <main>
        <Routes>
          <Route path="/" element={<Navigate to={home} replace />} />
          <Route path="/account" element={<Account />} />
          {user.role === 'customer' && <>
            <Route path="/discover" element={<Discover />} /><Route path="/cart" element={<Cart />} />
            <Route path="/orders" element={<Orders />} /><Route path="/orders/:id" element={<OrderDetail />} />
          </>}
          {user.role === 'shopkeeper' && <>
            <Route path="/shop" element={<ShopLayout />}>
              <Route index element={<ShopOverview />} /><Route path="inventory" element={<Inventory />} /><Route path="billing" element={<Billing />} />
              <Route path="orders" element={<ShopOrders />} /><Route path="settings" element={<ShopSettings />} />
            </Route>
            <Route path="/orders/:id" element={<OrderDetail />} />
          </>}
          {user.role === 'admin' && <Route path="/admin" element={<Admin />} />}
          <Route path="*" element={<Navigate to={home} replace />} />
        </Routes>
      </main>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider><MetaProvider><AuthProvider><CartProvider><Shell /></CartProvider></AuthProvider></MetaProvider></ToastProvider>
    </BrowserRouter>
  );
}
