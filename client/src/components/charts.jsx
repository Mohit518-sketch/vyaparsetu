import { dayLabel } from '../lib/api.js';

const nice = max => {
  if (max <= 0) return 10;
  const p = 10 ** Math.floor(Math.log10(max)); const f = max / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
};
const W = 640, H = 200, L = 44, B = 26, T = 10, R = 8;

function Axes({ max, fmt, labels }) {
  const step = Math.ceil(labels.length / 7);
  return (
    <>
      {[0, 0.5, 1].map(f => { const y = T + (H - T - B) * (1 - f); return <g key={f}><line x1={L} x2={W - R} y1={y} y2={y} className="grid-l" /><text x={L - 6} y={y + 4} textAnchor="end">{fmt(max * f)}</text></g>; })}
      {labels.map((l, i) => i % step === 0 || i === labels.length - 1 ? <text key={i} x={L + ((W - L - R) / labels.length) * (i + 0.5)} y={H - 8} textAnchor="middle">{dayLabel(l)}</text> : null)}
    </>
  );
}

/** Bars; `series` = [{key, cls}] drawn side by side for each day. */
export function BarChart({ data, series = [{ key: 'value', cls: 'bar' }], fmt = n => String(Math.round(n)), label = 'Chart' }) {
  const max = nice(Math.max(...data.flatMap(d => series.map(s => d[s.key] || 0)), 1));
  const slot = (W - L - R) / data.length, bw = Math.max(3, Math.min(26, (slot - 6) / series.length));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={label}>
      <Axes max={max} fmt={fmt} labels={data.map(d => d.date)} />
      {data.map((d, i) => series.map((s, k) => {
        const v = d[s.key] || 0, h = ((H - T - B) * v) / max;
        const x = L + slot * i + (slot - bw * series.length) / 2 + bw * k;
        return <rect key={i + s.key} x={x} y={H - B - h} width={bw} height={Math.max(h, v ? 1.5 : 0)} rx="2" className={s.cls}><title>{`${dayLabel(d.date)}: ${fmt(v)}`}</title></rect>;
      }))}
    </svg>
  );
}

export function LineChart({ data, label = 'Trend' }) {
  const max = nice(Math.max(...data.map(d => d.qty), 1));
  const x = i => L + ((W - L - R) * i) / Math.max(data.length - 1, 1), y = v => T + (H - T - B) * (1 - v / max);
  const pts = data.map((d, i) => `${x(i)},${y(d.qty)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={label}>
      <Axes max={max} fmt={n => String(Math.round(n))} labels={data.map(d => d.date)} />
      <polygon points={`${x(0)},${H - B} ${pts} ${x(data.length - 1)},${H - B}`} className="area" />
      <polyline points={pts} className="ln" />
      {data.map((d, i) => <circle key={i} cx={x(i)} cy={y(d.qty)} r="3" fill="var(--cobalt)"><title>{`${dayLabel(d.date)}: ${d.qty} in stock`}</title></circle>)}
    </svg>
  );
}

export function HBars({ rows, fmt = n => n }) {
  const max = Math.max(...rows.map(r => r.value), 1);
  return <div>{rows.map(r => <div className="hbar" key={r.label}><span className="nm" title={r.label}>{r.label}</span><div className="tr"><div className="fl" style={{ width: `${(r.value / max) * 100}%` }} /></div><b>{fmt(r.value)}</b></div>)}</div>;
}
