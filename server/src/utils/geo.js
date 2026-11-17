import { config } from '../config.js';

const R = 6371008.8; // mean Earth radius, metres
const rad = d => (d * Math.PI) / 180;

/** Great-circle (haversine) distance in metres between two lat/lng points. */
export function haversine(lat1, lng1, lat2, lng2) {
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export const validLat = n => Number.isFinite(n) && Math.abs(n) <= 90;
export const validLng = n => Number.isFinite(n) && Math.abs(n) <= 180;

/** Data minimisation: customer coordinates are rounded to ~11 m before storage. */
export const coarse = n => Math.round(n * 1e4) / 1e4;

/** Is the shop open right now, in the shop timezone? `isOpen` is the owner's manual switch. */
export function openNow(shop, now = new Date()) {
  if (!shop || shop.isOpen === false) return false;
  const h = shop.hours || {};
  if (!h.open || !h.close) return true;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const cur = +parts.find(p => p.type === 'hour').value * 60 + +parts.find(p => p.type === 'minute').value;
  const toMin = t => { const [a, b] = String(t).split(':').map(Number); return a * 60 + (b || 0); };
  const o = toMin(h.open), c = toMin(h.close);
  if (o === c) return true;
  return o < c ? cur >= o && cur < c : cur >= o || cur < c; // supports shops open past midnight
}
