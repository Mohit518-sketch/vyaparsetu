import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useMeta } from '../lib/meta.jsx';
import { useToast } from '../lib/toast.jsx';
import { Modal } from '../components/ui.jsx';

export default function Account() {
  const { user, update, logout } = useAuth(); const toast = useToast(); const meta = useMeta();
  const [p, setP] = useState({ name: user.name, phone: user.phone || '' }), [pw, setPw] = useState({ current: '', next: '' }), [del, setDel] = useState(false), [delPw, setDelPw] = useState(''), [err, setErr] = useState('');

  const saveProfile = async e => { e.preventDefault(); try { const d = await api('/auth/me', { method: 'PATCH', body: p }); update(d.user); toast('Profile saved', 'ok'); } catch (x) { toast(x.message, 'error'); } };
  const savePw = async e => { e.preventDefault(); try { await api('/auth/password', { method: 'POST', body: pw }); setPw({ current: '', next: '' }); toast('Password changed', 'ok'); } catch (x) { toast(x.message, 'error'); } };
  const exportData = async () => {
    try {
      const r = await fetch('/api/account/export', { headers: { Authorization: 'Bearer ' + localStorage.getItem('token') } });
      if (!r.ok) throw new Error('Could not export your data');
      const url = URL.createObjectURL(await r.blob());
      Object.assign(document.createElement('a'), { href: url, download: 'vyaparsetu-my-data.json' }).click();
      URL.revokeObjectURL(url);
    } catch (x) { toast(x.message, 'error'); }
  };
  const remove = async e => { e.preventDefault(); try { await api('/account', { method: 'DELETE', body: { password: delPw } }); logout(); } catch (x) { setErr(x.message); } };

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <div className="page-h"><div><h1>Account</h1><p className="sub">{user.email} · {user.role}</p></div></div>
      <form className="card" onSubmit={saveProfile}><h3>Profile</h3>
        <label>Name<input required value={p.name} onChange={e => setP({ ...p, name: e.target.value })} /></label>
        <label>Phone<input value={p.phone} onChange={e => setP({ ...p, phone: e.target.value })} inputMode="tel" /></label><button>Save profile</button></form>
      <form className="card" onSubmit={savePw}><h3>Change password</h3>
        <label>Current password<input type="password" required value={pw.current} onChange={e => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" /></label>
        <label>New password (at least 6 characters)<input type="password" required minLength={6} value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" /></label><button>Change password</button></form>

      <div className="card"><h3>Your data and privacy</h3>
        <ul className="mut" style={{ paddingLeft: 20, marginTop: 0 }}>
          <li>Your live location is used only to find nearby shops. It is <b>not stored</b> on our servers.</li>
          <li>A delivery address and pin are <b>encrypted</b>, visible only to you and the shop, rounded to about 10 m, and <b>erased {meta.retentionDays} days</b> after the order is finished.</li>
          <li>Passwords are stored as bcrypt hashes. Card numbers and CVV are never stored.</li>
        </ul>
        <div className="row l"><button className="ghost" onClick={exportData}>Download my data</button><button className="ghost danger" onClick={() => { setErr(''); setDel(true); }} disabled={user.role === 'admin'}>Delete my account</button></div>
      </div>
      {del && <Modal title="Delete your account?" onClose={() => setDel(false)}><form onSubmit={remove}>
        <p>{user.role === 'shopkeeper' ? 'Your shop, products and order history will be permanently deleted.' : 'Your profile and saved addresses will be removed. Shops keep anonymised order records.'} This cannot be undone.</p>
        <label>Enter your password to confirm<input type="password" required autoFocus value={delPw} onChange={e => setDelPw(e.target.value)} /></label>
        {err && <div className="err">{err}</div>}<div className="row"><button type="button" className="ghost" onClick={() => setDel(false)}>Keep my account</button><button className="danger">Delete everything</button></div></form></Modal>}
    </div>
  );
}
