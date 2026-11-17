import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, onUnauthorized } from './api.js';
import { resetSocket } from './socket.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; } });

  const login = useCallback(d => {
    localStorage.setItem('token', d.token); localStorage.setItem('user', JSON.stringify(d.user));
    resetSocket(); setUser(d.user);
  }, []);
  const logout = useCallback(() => {
    localStorage.removeItem('token'); localStorage.removeItem('user'); localStorage.removeItem('vs_cart');
    resetSocket(); setUser(null);
  }, []);
  const update = useCallback(u => { localStorage.setItem('user', JSON.stringify(u)); setUser(u); }, []);

  useEffect(() => onUnauthorized(logout), [logout]);
  // Validate the stored session once (token may have expired or the account may have been removed).
  useEffect(() => { if (localStorage.getItem('token')) api('/auth/me').then(d => update(d.user)).catch(() => {}); }, [update]);

  const value = useMemo(() => ({ user, login, logout, update }), [user, login, logout, update]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
