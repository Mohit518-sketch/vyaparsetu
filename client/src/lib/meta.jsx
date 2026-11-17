import { createContext, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const Ctx = createContext({ categories: [], shopTypes: [], payModes: ['UPI', 'Cash', 'Card'], paymentProvider: 'demo', omr: false, retentionDays: 7 });
export const useMeta = () => useContext(Ctx);

export function MetaProvider({ children }) {
  const [meta, setMeta] = useState({ categories: [], shopTypes: [], payModes: ['UPI', 'Cash', 'Card'], paymentProvider: 'demo', omr: false, retentionDays: 7 });
  useEffect(() => {
    const load = () => api('/meta').then(setMeta).catch(() => {});
    load(); const t = setInterval(load, 60_000); return () => clearInterval(t);
  }, []);
  return <Ctx.Provider value={meta}>{children}</Ctx.Provider>;
}
