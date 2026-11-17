import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';

const DEMO = [['Customer', 'aman@example.com', 'Aman@1234'], ['Shopkeeper', 'riya@example.com', 'Riya@1234'], ['Admin', 'admin@vyaparsetu.in', 'Admin@123']];

export default function AuthPage() {
  const { login } = useAuth();
  const [mode, setMode] = useState('login'), [f, setF] = useState({ name: '', email: '', password: '', role: 'customer' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    try { login(await api('/auth/' + (mode === 'login' ? 'login' : 'register'), { method: 'POST', body: mode === 'login' ? { email: f.email, password: f.password } : f })); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="auth">
      <section className="board" aria-label="About VyaparSetu">
        <div>
          <h1 lang="hi">आपकी दुकान, आपके पास</h1>
          <p>VyaparSetu connects neighbourhood shops with the people who live around them. See what is in stock, at what price, a few minutes away.</p>
        </div>
        <ul>
          <li>Shops near you on a live map, nearest first</li>
          <li>Stock updates the moment the shopkeeper changes it</li>
          <li>Order for pickup or delivery, pay by UPI, card or cash</li>
        </ul>
      </section>

      <form className="card" onSubmit={submit} style={{ margin: 0 }}>
        <h2>{mode === 'login' ? 'Log in' : 'Create your account'}</h2>
        {mode === 'register' && (
          <>
            <div className="role" role="radiogroup" aria-label="I am a">
              {[['customer', 'I want to buy'], ['shopkeeper', 'I own a shop']].map(([v, l]) => (
                <label key={v}><input type="radio" name="role" checked={f.role === v} onChange={() => setF({ ...f, role: v })} />{l}</label>
              ))}
            </div>
            <label>Name<input required value={f.name} onChange={set('name')} autoComplete="name" /></label>
          </>
        )}
        <label>Email<input type="email" required value={f.email} onChange={set('email')} autoComplete="email" /></label>
        <label>Password (at least 6 characters)<input type="password" minLength={6} required value={f.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="wide" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}</button>
        <p className="mut" style={{ marginTop: 12 }}>
          {mode === 'login' ? 'New to VyaparSetu? ' : 'Already have an account? '}
          <button type="button" className="btn-link" onClick={() => { setErr(''); setMode(mode === 'login' ? 'register' : 'login'); }}>{mode === 'login' ? 'Create an account' : 'Log in'}</button>
        </p>
        {import.meta.env.DEV && mode === 'login' && (
          <details className="sm-t mut"><summary>Demo accounts (after <span className="kbd">npm run seed</span>)</summary>
            <div className="chips" style={{ marginTop: 8 }}>{DEMO.map(([l, e, p]) => <button type="button" key={l} className="chip" onClick={() => setF({ ...f, email: e, password: p })}>{l}</button>)}</div>
          </details>
        )}
      </form>
    </div>
  );
}
