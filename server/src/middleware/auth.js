import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { User } from '../models/index.js';

export const sign = u => jwt.sign({ id: String(u._id), role: u.role }, config.jwtSecret, { expiresIn: '7d' });

export const publicUser = u => ({ id: String(u._id), name: u.name, role: u.role, email: u.email, phone: u.phone || '' });

export function verifyToken(token) {
  try { return jwt.verify(token, config.jwtSecret); } catch { return null; }
}

/**
 * auth()            -> any logged-in user
 * auth('shopkeeper') -> only that role (several roles allowed)
 * 401 = missing/invalid/expired token, 403 = wrong role or blocked account.
 * The user is re-read on every request so blocked or deleted accounts lose access immediately.
 */
export const auth = (...roles) => async (req, res, next) => {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const p = verifyToken(token);
    if (!p) return res.status(401).json({ error: 'Please log in again' });
    const u = await User.findById(p.id).select('role blocked name').lean();
    if (!u) return res.status(401).json({ error: 'Please log in again' });
    if (u.blocked) return res.status(403).json({ error: 'This account has been blocked. Contact support.' });
    if (roles.length && !roles.includes(u.role)) return res.status(403).json({ error: 'Not allowed for your role' });
    req.user = { id: String(u._id), role: u.role, name: u.name };
    next();
  } catch (e) { next(e); }
};
