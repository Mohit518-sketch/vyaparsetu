import { Router } from 'express';
import { Product, Shop } from '../models/index.js';
import { auth } from '../middleware/auth.js';
import { wrap, fail, str, numIn, escapeRx, needId, tagsFrom } from '../utils/http.js';
import { CATEGORIES } from '../config.js';
import { logStock, notifyStock, learnBarcode, makeSku } from '../services/inventory.js';
import { lookupBarcode } from '../services/barcode.js';

const r = Router();
const mine = async uid => (await Shop.findOne({ owner: uid })) || Promise.reject(fail(400, 'Register your shop first'));

function fields(b, { partial = false } = {}) {
  const o = {};
  const has = k => b[k] !== undefined;
  if (!partial || has('name')) o.name = str(b.name, { max: 120, min: 1, name: 'Name', required: true });
  if (!partial || has('price')) o.price = numIn(b.price, { min: 0, max: 10_000_000, name: 'Price' });
  if (has('barcode')) { o.barcode = str(b.barcode, { max: 32, name: 'Barcode' }); if (o.barcode && !/^[0-9A-Za-z\-]+$/.test(o.barcode)) throw fail(400, 'Barcode has invalid characters'); }
  if (has('sku')) o.sku = str(b.sku, { max: 40, name: 'SKU' }).toUpperCase();
  if (has('category')) { if (!CATEGORIES.includes(b.category)) throw fail(400, 'Choose a valid category'); o.category = b.category; }
  if (has('tags')) o.tags = tagsFrom(b.tags);
  if (has('unit')) o.unit = str(b.unit, { max: 20, name: 'Unit' });
  if (has('description')) o.description = str(b.description, { max: 300, name: 'Description' });
  if (has('mrp')) o.mrp = numIn(b.mrp, { min: 0, max: 10_000_000, name: 'MRP' });
  if (has('lowStockAt')) o.lowStockAt = numIn(b.lowStockAt, { min: 0, max: 100000, int: true, name: 'Low-stock level' });
  return o;
}


r.get('/mine', auth('shopkeeper'), wrap(async (req, res) => {
  const shop = await mine(req.user.id);
  const q = str(req.query.q, { max: 60 });
  const f = { shop: shop._id };
  if (q) { const rx = { $regex: escapeRx(q), $options: 'i' }; f.$or = [{ name: rx }, { sku: rx }, { barcode: rx }, { tags: rx }]; }
  if (CATEGORIES.includes(req.query.category)) f.category = req.query.category;
  res.json(await Product.find(f).sort('name'));
}));

/** Add a product, or restock it if the same barcode / name already exists in this shop. */
async function addOrRestock(shop, b, reason = 'add') {
  const data = fields(b);
  const qty = numIn(b.qty, { min: 0, max: 1_000_000, int: true, name: 'Quantity' });
  let p = null;
  if (data.barcode) p = await Product.findOne({ shop: shop._id, barcode: data.barcode });
  if (!p) p = await Product.findOne({ shop: shop._id, name: new RegExp(`^${escapeRx(data.name)}$`, 'i') });
  if (p) {
    p.qty += qty;
    Object.assign(p, data, { sku: data.sku || p.sku });
    await p.save();
    if (qty) await logStock(p, qty, 'restock');
    return { p, restocked: true };
  }
  p = await Product.create({ ...data, sku: data.sku || (await makeSku(shop)), shop: shop._id, qty });
  await logStock(p, qty, reason);
  return { p, restocked: false };
}

r.post('/', auth('shopkeeper'), wrap(async (req, res) => {
  const shop = await mine(req.user.id);
  const b = req.body || {};
  if (!b.name || b.price === undefined || b.price === '' || b.qty === undefined || b.qty === '') throw fail(400, 'Name, price and quantity are required');
  const { p, restocked } = await addOrRestock(shop, b);
  await learnBarcode(p);
  notifyStock(p, { created: !restocked });
  res.status(restocked ? 200 : 201).json({ ...p.toObject(), restocked });
}));

/** Bulk import (CSV rows parsed in the browser). Up to 300 rows; each row restocks or creates. */
r.post('/import', auth('shopkeeper'), wrap(async (req, res) => {
  const shop = await mine(req.user.id);
  const rows = Array.isArray(req.body?.items) ? req.body.items.slice(0, 300) : [];
  if (!rows.length) throw fail(400, 'No rows to import');
  let added = 0, restocked = 0; const errors = [];
  for (const [i, row] of rows.entries()) {
    try {
      const { p, restocked: re } = await addOrRestock(shop, { ...row, category: CATEGORIES.includes(row.category) ? row.category : 'Other' }, 'import');
      await learnBarcode(p); notifyStock(p, { created: !re });
      re ? restocked++ : added++;
    } catch (e) { errors.push({ row: i + 1, error: e.message }); }
  }
  res.json({ added, restocked, errors });
}));

r.put('/:id', auth('shopkeeper'), wrap(async (req, res) => {
  const shop = await mine(req.user.id);
  const data = fields(req.body || {}, { partial: true });
  if (data.sku === '') delete data.sku;
  const p = await Product.findOneAndUpdate({ _id: needId(req.params.id, 'product id'), shop: shop._id }, { $set: data }, { new: true, runValidators: true });
  if (!p) throw fail(404, 'Product not found');
  await learnBarcode(p);
  notifyStock(p);
  res.json(p);
}));

/** Adjust stock: { delta: ±n } or { set: n }. A guarded update keeps stock from going negative. */
r.patch('/:id/stock', auth('shopkeeper'), wrap(async (req, res) => {
  const shop = await mine(req.user.id);
  const id = needId(req.params.id, 'product id');
  let p, delta;
  if (req.body?.set !== undefined) {
    const to = numIn(req.body.set, { min: 0, max: 1_000_000, int: true, name: 'Stock' });
    const before = await Product.findOneAndUpdate({ _id: id, shop: shop._id }, { $set: { qty: to } }, { new: false });
    if (!before) throw fail(404, 'Product not found');
    p = await Product.findById(id); delta = to - before.qty;
  } else {
    delta = numIn(req.body?.delta, { min: -1_000_000, max: 1_000_000, int: true, name: 'delta' });
    p = await Product.findOneAndUpdate({ _id: id, shop: shop._id, qty: { $gte: delta < 0 ? -delta : 0 } }, { $inc: { qty: delta } }, { new: true });
    if (!p) {
      const exists = await Product.exists({ _id: id, shop: shop._id });
      throw fail(exists ? 400 : 404, exists ? 'Stock cannot go below zero' : 'Product not found');
    }
  }
  if (delta) await logStock(p, delta, 'adjust');
  notifyStock(p);
  res.json(p);
}));

r.delete('/:id', auth('shopkeeper'), wrap(async (req, res) => {
  const shop = await mine(req.user.id);
  const p = await Product.findOneAndDelete({ _id: needId(req.params.id, 'product id'), shop: shop._id });
  if (p) { await logStock({ ...p.toObject(), qty: 0 }, -p.qty, 'delete'); notifyStock({ ...p.toObject(), qty: 0 }, { deleted: true }); }
  res.json({ ok: true });
}));

export const barcodeRouter = Router();
barcodeRouter.get('/:code', auth('shopkeeper'), wrap(async (req, res) => {
  const code = str(req.params.code, { max: 32, required: true, name: 'Barcode' });
  const found = await lookupBarcode(code);
  if (!found) throw fail(404, 'Barcode not in catalogue');
  res.json(found);
}));

export default r;
