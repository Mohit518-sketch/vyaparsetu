import { createContext, useCallback, useContext, useRef, useState } from 'react';

const Ctx = createContext(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const id = useRef(0);
  const toast = useCallback((text, kind = 'info') => {
    const n = ++id.current;
    setItems(l => [...l.slice(-3), { n, text, kind }]);
    setTimeout(() => setItems(l => l.filter(t => t.n !== n)), kind === 'error' ? 6000 : 3800);
  }, []);
  return (
    <Ctx.Provider value={toast}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map(t => <div key={t.n} className={'toast ' + t.kind}>{t.text}</div>)}
      </div>
    </Ctx.Provider>
  );
}
