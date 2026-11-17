import { Product, StockLog, CatalogueItem } from '../models/index.js';
import { emitStock } from '../socket.js';

export const logStock = (p, delta, reason) =>
  StockLog.create({ shop: p.shop, product: p._id, productName: p.name, delta, qtyAfter: p.qty, reason }).catch(() => {});

export const notifyStock = (p, extra) => emitStock(p, extra);

/** Remember barcode → details so that other shopkeepers get auto-fill for the same barcode. */
export async function learnBarcode(p) {
  if (!p.barcode) return;
  await CatalogueItem.findOneAndUpdate(
    { barcode: p.barcode },
    { $set: { name: p.name, category: p.category, price: p.price, unit: p.unit } },
    { upsert: true },
  ).catch(() => {});
}

const rand = () => Math.random().toString(36).slice(2, 7).toUpperCase();
export async function makeSku(shop) {
  const prefix = (shop.name.match(/[A-Za-z]/g) || ['V', 'S']).slice(0, 3).join('').toUpperCase().padEnd(2, 'X');
  for (let i = 0; i < 8; i++) {
    const sku = `${prefix}-${rand()}`;
    if (!(await Product.exists({ shop: shop._id, sku }))) return sku;
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}
