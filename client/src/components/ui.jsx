import { useEffect, useRef } from 'react';
import { FLOW, STATUS, money, when } from '../lib/api.js';

export function Logo({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="currentColor" />
      <path d="M5 12l2.2-6.5h17.6L27 12z" fill="#FFB400" />
      <path d="M5 12h22" stroke="#fff" strokeWidth="1" opacity=".4" />
      <rect x="7" y="13.5" width="18" height="12.5" fill="#fff" />
      <rect x="13" y="17.5" width="6" height="8.5" fill="currentColor" />
    </svg>
  );
}

export function Modal({ title, onClose, wide, children, dismissible = true }) {
  const ref = useRef();
  useEffect(() => {
    const k = e => { if (e.key === 'Escape' && dismissible) onClose?.(); };
    document.addEventListener('keydown', k);
    const prev = document.activeElement; ref.current?.focus();
    return () => { document.removeEventListener('keydown', k); prev?.focus?.(); };
  }, [onClose, dismissible]);
  return (
    <div className="modal" onMouseDown={e => { if (e.target === e.currentTarget && dismissible) onClose?.(); }}>
      <div className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="sheet-h"><h3>{title}</h3>{onClose && dismissible && <button className="ghost sm" onClick={onClose} aria-label="Close">✕</button>}</div>
        {children}
      </div>
    </div>
  );
}

export const Spinner = () => <div className="spin" role="status" aria-label="Loading" />;
export const Empty = ({ title, children }) => <div className="empty"><h3>{title}</h3>{children}</div>;

export const Price = ({ value, mrp }) => <span className="tag">{money(value)}{mrp > value && <s>{money(mrp)}</s>}</span>;

export function StatusPill({ status }) {
  const cls = status === 'completed' ? 'ok' : status === 'cancelled' ? 'bad' : status === 'placed' ? 'warn' : 'blue';
  return <span className={'pill ' + cls}>{STATUS[status] || status}</span>;
}
export function PayPill({ order }) {
  const p = order.payment?.status;
  const cls = p === 'paid' ? 'ok' : p === 'refunded' ? 'blue' : p === 'failed' ? 'bad' : 'warn';
  const text = p === 'paid' ? `Paid · ${order.payMode}` : p === 'refunded' ? 'Refunded' : p === 'failed' ? 'Not paid' : order.payMode === 'Cash' ? 'Pay with cash' : 'Payment pending';
  return <span className={'pill ' + cls}>{text}</span>;
}

export const Stat = ({ n, l, kind }) => <div className={'stat ' + (kind || '')}><div className="n">{n}</div><div className="l">{l}</div></div>;

export const Qty = ({ value, max, onChange }) => (
  <span className="qty">
    <button aria-label="Decrease" onClick={() => onChange(value - 1)} disabled={value <= 1}>−</button>
    <span aria-live="polite">{value}</span>
    <button aria-label="Increase" onClick={() => onChange(value + 1)} disabled={max !== undefined && value >= max}>+</button>
  </span>
);

export function Timeline({ order }) {
  if (order.status === 'cancelled') return <p className="bad" style={{ fontWeight: 600 }}>Cancelled{order.cancelReason ? ` · ${order.cancelReason}` : ''}</p>;
  const flow = FLOW[order.fulfilment] || FLOW.pickup;
  const idx = flow.indexOf(order.status);
  return (
    <div className="tl" aria-label="Order progress">
      {flow.map((s, i) => <div key={s} className={i < idx || order.status === 'completed' ? 'done' : i === idx ? 'done now' : ''}>{STATUS[s]}</div>)}
    </div>
  );
}

/** Printable bill. `window.print()` shows only this block (see print CSS). */
export function Receipt({ order, shop }) {
  return (
    <div className="receipt" id="receipt">
      <h3>{shop?.name || order.shop?.name}</h3>
      <div className="c">{shop?.address || order.shop?.address}{(shop?.phone || order.shop?.phone) && <> · {shop?.phone || order.shop?.phone}</>}</div>
      <hr style={{ borderColor: '#999' }} />
      <div>Bill: {order.orderNo}</div><div>Date: {when(order.createdAt)}</div><div>Customer: {order.customerName || 'Walk-in customer'}</div>
      <table style={{ marginTop: 8 }}>
        <thead><tr><th align="left">Item</th><th align="right">Qty</th><th align="right">Rate</th><th align="right">Amt</th></tr></thead>
        <tbody>{order.items.map((i, k) => <tr key={k}><td>{i.name}</td><td align="right">{i.qty}</td><td align="right">{i.price}</td><td align="right">{i.price * i.qty}</td></tr>)}</tbody>
        <tfoot>
          {order.deliveryFee > 0 && <tr><td colSpan="3">Delivery</td><td align="right">{order.deliveryFee}</td></tr>}
          <tr className="tot"><td colSpan="3">TOTAL</td><td align="right">{money(order.total)}</td></tr>
        </tfoot>
      </table>
      <div style={{ marginTop: 8 }}>Payment: {order.payMode} ({order.payment?.status === 'paid' ? 'paid' : order.payment?.status}){order.payment?.detail ? ` · ${order.payment.detail}` : ''}</div>
      <div className="c" style={{ marginTop: 10 }}>Thank you! Shop local · VyaparSetu</div>
    </div>
  );
}
