import mongoose from 'mongoose';

/** Wrap an async route handler so thrown errors reach the error middleware. */
export const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

export const isId = v => typeof v === 'string' && mongoose.isValidObjectId(v) && /^[a-f\d]{24}$/i.test(v);
export const needId = (v, what = 'id') => { if (!isId(String(v))) throw fail(400, `Invalid ${what}`); return String(v); };

/** Strict string reader: rejects objects (NoSQL-injection) and trims/limits length. */
export const str = (v, { max = 200, min = 0, name = 'Value', required = false } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw fail(400, `${name} is required`);
    return '';
  }
  if (typeof v !== 'string' && typeof v !== 'number') throw fail(400, `${name} is invalid`);
  const s = String(v).trim();
  if (s.length < min) throw fail(400, `${name} is too short`);
  if (s.length > max) throw fail(400, `${name} is too long (max ${max})`);
  return s;
};

export const numIn = (v, { min = -Infinity, max = Infinity, int = false, name = 'Value', required = true, def } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required && def === undefined) throw fail(400, `${name} is required`);
    return def;
  }
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) throw fail(400, `${name} must be ${int ? 'a whole number ' : 'a number '}between ${min} and ${max}`);
  return n;
};

export const escapeRx = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const tagsFrom = v => {
  const arr = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
  return [...new Set(arr.map(t => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 12).map(t => t.slice(0, 30));
};

/** Express error middleware. */
export const errorHandler = (err, req, res, _next) => {
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large' });
  if (err?.name === 'ValidationError') return res.status(400).json({ error: Object.values(err.errors)[0]?.message || 'Invalid data' });
  if (err?.name === 'CastError') return res.status(400).json({ error: 'Invalid id or value' });
  if (err?.code === 11000) return res.status(409).json({ error: 'That value already exists' });
  if (err?.status && (err.status < 500 || err.expose)) return res.status(err.status).json({ error: err.message });
  if (process.env.NODE_ENV !== 'test') console.error(err);
  res.status(500).json({ error: 'Server error' });
};
