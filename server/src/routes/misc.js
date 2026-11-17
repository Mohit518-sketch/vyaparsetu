import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import express from 'express';
import { wrap, fail, str } from '../utils/http.js';
import { CATEGORIES, SHOP_TYPES, PAY_MODES, config } from '../config.js';
import { provider } from '../services/payments.js';
import { getRoute } from '../services/routing.js';
import { omrAvailable, omrSheet, omrScan } from '../services/omrClient.js';
import { validLat, validLng } from '../utils/geo.js';

/* Public metadata the client needs to build its forms. */
export const metaRouter = Router();
metaRouter.get('/', wrap(async (_req, res) => {
  res.json({ categories: CATEGORIES, shopTypes: SHOP_TYPES, payModes: PAY_MODES, paymentProvider: provider(), omr: await omrAvailable(), retentionDays: config.retentionDays });
}));

/* Route + travel time between two points. */
export const routeRouter = Router();
routeRouter.get('/', auth(), wrap(async (req, res) => {
  const p = k => parseFloat(req.query[k]);
  const a = { lat: p('fromLat'), lng: p('fromLng') }, b = { lat: p('toLat'), lng: p('toLng') };
  if (![a.lat, b.lat].every(validLat) || ![a.lng, b.lng].every(validLng)) throw fail(400, 'fromLat, fromLng, toLat and toLng are required');
  res.set('Cache-Control', 'no-store');
  res.json(await getRoute(a, b, ['walking', 'cycling', 'driving'].includes(req.query.mode) ? req.query.mode : 'driving'));
}));

/* OMR: printable sheet + scan, proxied to the Python/OpenCV microservice. Mounted BEFORE the global JSON parser. */
export const omrRouter = Router();
omrRouter.get('/status', auth(), wrap(async (_req, res) => res.json({ available: await omrAvailable() })));

omrRouter.get('/sheet', auth(), wrap(async (req, res) => {
  if (!(await omrAvailable())) throw fail(503, 'OMR service is offline');
  const r = await omrSheet({ ref: str(req.query.ref, { max: 24 }), amount: str(req.query.amount, { max: 12 }) });
  if (!r.ok) throw fail(502, 'OMR service error');
  res.set('Content-Type', 'image/png').send(Buffer.from(await r.arrayBuffer()));
}));

omrRouter.post('/scan', auth('customer', 'shopkeeper'), express.json({ limit: '6mb' }), wrap(async (req, res) => {
  const image = req.body?.image;
  if (typeof image !== 'string' || image.length < 100) throw fail(400, 'Send the photo of the filled sheet');
  if (!(await omrAvailable())) return res.status(503).json({ error: 'The OMR scanner is offline. Tap a bubble instead.', offline: true });
  let r;
  try { r = await omrScan(image); } catch { return res.status(503).json({ error: 'The OMR scanner did not respond. Tap a bubble instead.', offline: true }); }
  const d = await r.json().catch(() => ({}));
  res.status(r.ok ? 200 : r.status === 422 ? 422 : 502).json(d);
}));
