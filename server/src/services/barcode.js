import { CatalogueItem } from '../models/index.js';

/** Built-in sample catalogue (from the project report). */
export const BUILT_IN = {
  '8901058000290': { name: 'Maggi Noodles 70g', price: 14, category: 'Snacks', unit: '70 g' },
  '8901491101837': { name: 'Lays Classic 52g', price: 20, category: 'Snacks', unit: '52 g' },
  '8901030000011': { name: 'Tata Salt 1kg', price: 28, category: 'Grocery', unit: '1 kg' },
  '8906001000014': { name: 'Amul Butter 100g', price: 58, category: 'Dairy', unit: '100 g' },
};

const mapCategory = (tags = []) => {
  const t = tags.join(' ').toLowerCase();
  if (/snack|biscuit|chips|noodle/.test(t)) return 'Snacks';
  if (/beverage|drink|juice|tea|coffee|water/.test(t)) return 'Beverages';
  if (/dair|milk|cheese|butter|yogurt|curd/.test(t)) return 'Dairy';
  if (/fruit|vegetable/.test(t)) return 'Fruits & vegetables';
  if (/bread|bakery|cake/.test(t)) return 'Bakery';
  if (/hygiene|cosmetic|soap|shampoo/.test(t)) return 'Personal care';
  return 'Grocery';
};

/**
 * Barcode lookup, fastest source first:
 *   1. built-in catalogue  2. barcodes other shopkeepers on VyaparSetu already entered
 *   3. Open Food Facts public API (free, no key). Network errors simply fall through to "not found".
 */
export async function lookupBarcode(code) {
  if (BUILT_IN[code]) return { ...BUILT_IN[code], source: 'builtin' };

  const known = await CatalogueItem.findOne({ barcode: code }).lean();
  if (known) return { name: known.name, price: known.price, category: known.category, unit: known.unit, source: 'community' };

  if (/^\d{8,14}$/.test(code)) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,brands,quantity,categories_tags`, {
        signal: ctrl.signal, headers: { 'User-Agent': 'VyaparSetu/2.0 (student project)' },
      });
      clearTimeout(timer);
      if (r.ok) {
        const d = await r.json();
        if (d.status === 1 && d.product?.product_name) {
          const { product_name, brands, quantity, categories_tags } = d.product;
          const brand = brands ? String(brands).split(',')[0].trim() : '';
          const name = [brand && !product_name.toLowerCase().includes(brand.toLowerCase()) ? brand : '', product_name, quantity || ''].filter(Boolean).join(' ').trim();
          return { name, price: null, category: mapCategory(categories_tags), unit: quantity || '', source: 'openfoodfacts' };
        }
      }
    } catch { /* offline or timeout: ignore */ }
  }
  return null;
}
