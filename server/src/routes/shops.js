import { Router } from 'express';
import { Shop, Product } from '../models/index.js';
import { auth } from '../middleware/auth.js';
import { wrap, fail, str, numIn, escapeRx, needId } from '../utils/http.js';
import { SHOP_TYPES, CATEGORIES } from '../config.js';
import { openNow, validLat, validLng, haversine } from '../utils/geo.js';

const r = Router();
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Parses the editable shop profile fields; `partial` = only validate what was sent. */
function profile(b, partial = false) {
  const out = {};
  const has = k => b[k] !== undefined;
  if (!partial || has('name')) out.name = str(b.name, { max: 80, min: 2, name: 'Shop name', required: true });
  if (has('address')) out.address = str(b.address, { max: 200, name: 'Address' });
  if (has('description')) out.description = str(b.description, { max: 400, name: 'Description' });
  if (has('phone')) {
    out.phone = str(b.phone, { max: 20, name: 'Phone' });
    if (out.phone && !/^[0-9+\-\s()]{6,20}$/.test(out.phone)) throw fail(400, 'Phone number looks invalid');
  }
  if (has('category')) { if (!SHOP_TYPES.includes(b.category)) throw fail(400, 'Choose a valid shop type'); out.category = b.category; }
  if (has('isOpen')) out.isOpen = !!b.isOpen;
  if (b.hours && typeof b.hours === 'object') {
    if (!HHMM.test(b.hours.open) || !HHMM.test(b.hours.close)) throw fail(400, 'Opening hours must be HH:MM');
    out['hours.open'] = b.hours.open; out['hours.close'] = b.hours.close;
  }
  if (b.delivery && typeof b.delivery === 'object') {
    const d = b.delivery;
    out['delivery.enabled'] = !!d.enabled;
    if (d.radiusKm !== undefined) out['delivery.radiusKm'] = numIn(d.radiusKm, { min: 0.5, max: 25, name: 'Delivery radius' });
    if (d.fee !== undefined) out['delivery.fee'] = numIn(d.fee, { min: 0, max: 1000, name: 'Delivery fee' });
    if (d.freeAbove !== undefined) out['delivery.freeAbove'] = numIn(d.freeAbove, { min: 0, max: 100000, name: 'Free-delivery amount' });
    if (d.minOrder !== undefined) out['delivery.minOrder'] = numIn(d.minOrder, { min: 0, max: 100000, name: 'Minimum order' });
  }
  return out;
}

const asLocation = b => {
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!validLat(lat) || !validLng(lng)) throw fail(400, 'Shop name and valid coordinates are required');
  return { type: 'Point', coordinates: [lng, lat] };
};

r.get('/mine', auth('shopkeeper'), wrap(async (req, res) => res.json(await Shop.findOne({ owner: req.user.id }))));

r.post('/', auth('shopkeeper'), wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.name || typeof b.name !== 'string' || !b.name.trim()) throw fail(400, 'Shop name and valid coordinates are required');
  const location = asLocation(b);
  if (await Shop.exists({ owner: req.user.id })) throw fail(409, 'You already registered a shop');
  const { 'hours.open': ho, 'hours.close': hc, 'delivery.enabled': de, 'delivery.radiusKm': dr, 'delivery.fee': df, 'delivery.freeAbove': dfa, 'delivery.minOrder': dm, ...base } = profile(b);
  const shop = await Shop.create({
    ...base, owner: req.user.id, location,
    ...(ho && { hours: { open: ho, close: hc } }),
    ...(de !== undefined && { delivery: { enabled: de, radiusKm: dr, fee: df, freeAbove: dfa, minOrder: dm } }),
  });
  res.status(201).json(shop);
}));

r.patch('/mine', auth('shopkeeper'), wrap(async (req, res) => {
  const b = req.body || {};
  const set = profile(b, true);
  if (b.lat !== undefined || b.lng !== undefined) set.location = asLocation(b);
  const shop = await Shop.findOneAndUpdate({ owner: req.user.id }, { $set: set }, { new: true, runValidators: true });
  if (!shop) throw fail(400, 'Register your shop first');
  res.json(shop);
}));

/**
 * GIS discovery: MongoDB $geoNear on the 2dsphere index returns shops within `radius` km,
 * nearest first, with the spherical distance in metres (`dist`). Optional filters:
 *   q (product name/tag/category text), category (product category), shopType, inStock=1
 * Customer coordinates are used only for this query and are never stored or logged.
 */
const nearby = wrap(async (req, res) => {
  const lat = parseFloat(req.query.lat), lng = parseFloat(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw fail(400, 'lat and lng are required');
  if (!validLat(lat) || !validLng(lng)) throw fail(400, 'lat and lng are out of range');
  const radius = Math.min(Math.max(parseFloat(req.query.radius) || 3, 0.1), 50);
  const q = str(req.query.q, { max: 60 });
  const category = typeof req.query.category === 'string' && CATEGORIES.includes(req.query.category) ? req.query.category : '';
  const shopType = typeof req.query.shopType === 'string' && SHOP_TYPES.includes(req.query.shopType) ? req.query.shopType : '';
  const inStock = req.query.inStock === '1' || req.query.inStock === 'true';

  const prodMatch = {};
  if (q) { const rx = { $regex: escapeRx(q), $options: 'i' }; prodMatch.$or = [{ name: rx }, { tags: rx }, { category: rx }, { barcode: q }]; }
  if (category) prodMatch.category = category;
  if (inStock) prodMatch.qty = { $gt: 0 };
  const filtered = Object.keys(prodMatch).length > 0;

  const shopQuery = { status: 'active', ...(shopType && { category: shopType }) };
  const pipeline = [
    { $geoNear: { near: { type: 'Point', coordinates: [lng, lat] }, distanceField: 'dist', maxDistance: radius * 1000, spherical: true, query: shopQuery } },
    { $limit: 50 },
    { $lookup: { from: 'products', let: { id: '$_id' }, as: 'products',
        pipeline: [{ $match: { $expr: { $eq: ['$shop', '$$id'] }, ...prodMatch } }, { $sort: { name: 1 } }, { $limit: 80 }] } },
  ];
  if (filtered) pipeline.push({ $match: { 'products.0': { $exists: true } } });
  pipeline.push({ $project: { owner: 0, __v: 0 } });

  const shops = await Shop.aggregate(pipeline);
  res.set('Cache-Control', 'no-store');
  res.json(shops.map(s => ({ ...s, openNow: openNow(s) })));
});
r.get('/nearby', auth(), nearby);
/** Alias used in the project report's PoC: /near?lat&lon&maxDistance (metres, default 5000). */
r.get('/near', auth(), (req, _res, next) => {
  const q = req.query;
  req.query = { ...q, lng: q.lng ?? q.lon, radius: q.radius ?? (q.maxDistance ? parseFloat(q.maxDistance) / 1000 : 5) };
  next();
}, nearby);

r.get('/:id', auth(), wrap(async (req, res) => {
  const shop = await Shop.findOne({ _id: needId(req.params.id, 'shop id'), status: 'active' }).select('-owner -__v').lean();
  if (!shop) throw fail(404, 'Shop not found');
  const products = await Product.find({ shop: shop._id }).sort('name').lean();
  const lat = parseFloat(req.query.lat), lng = parseFloat(req.query.lng);
  const dist = Number.isFinite(lat) && Number.isFinite(lng) ? haversine(lat, lng, shop.location.coordinates[1], shop.location.coordinates[0]) : undefined;
  res.set('Cache-Control', 'no-store');
  res.json({ ...shop, products, dist, openNow: openNow(shop) });
}));

export default r;
