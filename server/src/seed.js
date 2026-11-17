import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config } from './config.js';
import { User, Shop, Product, Order, StockLog, ensureIndexes } from './models/index.js';

/**
 * Demo data: `npm run seed`
 *   admin       admin@vyaparsetu.in / Admin@123
 *   shopkeeper  riya@example.com    / Riya@1234   (Riya General Store, with 14 days of sample sales)
 *   customer    aman@example.com    / Aman@1234
 * Re-running replaces the demo data only.
 */
const DEMO = {
  admin: { name: 'Admin', email: 'admin@vyaparsetu.in', password: 'Admin@123' },
  customer: { name: 'Aman', email: 'aman@example.com', password: 'Aman@1234' },
  riya: { name: 'Riya', email: 'riya@example.com', password: 'Riya@1234' },
};

const SHOPS = [
  { owner: 'riya', hours: { open: '07:00', close: '23:30' }, name: 'Riya General Store', address: 'Sector 14, Gurugram, Haryana', lat: 28.4595, lng: 77.0266, category: 'Kirana / General store', phone: '9876500001', description: 'Daily needs, snacks and household items. Free delivery above ₹300.',
    delivery: { enabled: true, radiusKm: 3, fee: 20, freeAbove: 300, minOrder: 50 }, verified: true,
    products: [
      ['Parle-G Biscuit 400g', 40, 24, 'Snacks', 'biscuit,tea-time', '8901719101011'], ['Maggi Noodles 70g', 14, 3, 'Snacks', 'noodles,instant', '8901058000290'],
      ['Local Masala 200g', 85, 12, 'Grocery', 'spice,masala', ''], ['Tata Salt 1kg', 28, 40, 'Grocery', 'salt', '8901030000011'],
      ['Amul Butter 100g', 58, 15, 'Dairy', 'butter,amul', '8906001000014'], ['Lays Classic 52g', 20, 30, 'Snacks', 'chips', '8901491101837'],
      ['Fortune Sunflower Oil 1L', 165, 18, 'Grocery', 'oil', ''], ['Surf Excel Easy Wash 1kg', 130, 0, 'Household', 'detergent', ''],
    ] },
  { owner: 'mohit', hours: { open: '09:00', close: '23:00' }, name: "Mohit's Stationers", address: 'Sector 15 Market, Gurugram', lat: 28.4651, lng: 77.0312, category: 'Stationery', phone: '9876500002', description: 'Notebooks, pens, charts and printouts.',
    delivery: { enabled: false }, verified: true,
    products: [['Classmate Notebook 172pg', 60, 50, 'Stationery', 'notebook,school', ''], ['Reynolds Ball Pen (10)', 100, 30, 'Stationery', 'pen', ''], ['A4 Paper Ream 500', 320, 8, 'Stationery', 'paper,printer', ''], ['Maggi Noodles 70g', 15, 12, 'Snacks', 'noodles', '8901058000290']] },
  { owner: 'sharma', name: 'Sharma Dairy & Sweets', address: 'Old Gurugram, near Sheetla Mata Mandir', lat: 28.4482, lng: 77.0207, category: 'Dairy', phone: '9876500003', description: 'Fresh milk, paneer, curd and sweets every morning.',
    delivery: { enabled: true, radiusKm: 4, fee: 15, freeAbove: 200, minOrder: 0 }, hours: { open: '05:30', close: '23:30' },
    products: [['Full Cream Milk 1L', 66, 40, 'Dairy', 'milk', ''], ['Fresh Paneer 200g', 90, 14, 'Dairy', 'paneer', ''], ['Curd 400g', 40, 22, 'Dairy', 'dahi,curd', ''], ['Amul Butter 100g', 56, 20, 'Dairy', 'butter,amul', '8906001000014'], ['Kaju Katli 250g', 250, 9, 'Bakery', 'sweets,mithai', '']] },
  { owner: 'gupta', name: 'Gupta Medical Store', address: 'Sector 14 Main Road, Gurugram', lat: 28.4612, lng: 77.0235, category: 'Pharmacy', phone: '9876500004', description: 'Medicines, first-aid and health supplements.',
    delivery: { enabled: true, radiusKm: 5, fee: 30, freeAbove: 500, minOrder: 0 }, verified: true, hours: { open: '00:00', close: '23:59' },
    products: [['Dettol Antiseptic 250ml', 120, 16, 'Medicines & health', 'antiseptic', ''], ['Crocin Advance 15 tabs', 32, 40, 'Medicines & health', 'paracetamol,fever', ''], ['ORS Sachet', 22, 60, 'Medicines & health', 'ors,electrolyte', ''], ['Band-Aid Strips (20)', 45, 3, 'Medicines & health', 'first-aid', '']] },
  { owner: 'fresh', hours: { open: '06:00', close: '23:30' }, name: 'Fresh Basket', address: 'Sector 17 Market, Gurugram', lat: 28.4705, lng: 77.0345, category: 'Fruits & vegetables', phone: '9876500005', description: 'Fresh vegetables and fruits, delivered the same day.',
    delivery: { enabled: true, radiusKm: 3, fee: 25, freeAbove: 250, minOrder: 100 },
    products: [['Tomato 1kg', 40, 25, 'Fruits & vegetables', 'sabzi', ''], ['Onion 1kg', 35, 60, 'Fruits & vegetables', 'sabzi', ''], ['Banana (dozen)', 60, 12, 'Fruits & vegetables', 'fruit', ''], ['Apple Shimla 1kg', 160, 0, 'Fruits & vegetables', 'fruit', '']] },
];

const rnd = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const hash = p => bcrypt.hash(p, 10);

await mongoose.connect(config.mongoUri);
await ensureIndexes();

// Remove previous demo data
const emails = [...Object.values(DEMO).map(d => d.email), ...SHOPS.map(s => `${s.owner}@example.com`)];
const old = await User.find({ email: { $in: emails } }).select('_id');
const oldShops = await Shop.find({ owner: { $in: old.map(o => o._id) } }).select('_id');
await Promise.all([
  Product.deleteMany({ shop: { $in: oldShops.map(s => s._id) } }), StockLog.deleteMany({ shop: { $in: oldShops.map(s => s._id) } }),
  Order.deleteMany({ shop: { $in: oldShops.map(s => s._id) } }), Shop.deleteMany({ _id: { $in: oldShops.map(s => s._id) } }),
  User.deleteMany({ _id: { $in: old.map(o => o._id) } }),
]);

const admin = await User.create({ ...DEMO.admin, role: 'admin', password: await hash(DEMO.admin.password) });
const aman = await User.create({ ...DEMO.customer, role: 'customer', password: await hash(DEMO.customer.password) });

const made = {};
for (const s of SHOPS) {
  const email = s.owner === 'riya' ? DEMO.riya.email : `${s.owner}@example.com`;
  const pw = s.owner === 'riya' ? DEMO.riya.password : 'Shop@1234';
  const owner = await User.create({ name: s.owner === 'riya' ? 'Riya' : s.owner[0].toUpperCase() + s.owner.slice(1), email, role: 'shopkeeper', password: await hash(pw) });
  const shop = await Shop.create({
    owner: owner._id, name: s.name, address: s.address, description: s.description, phone: s.phone, category: s.category,
    verified: !!s.verified, delivery: s.delivery, ...(s.hours && { hours: s.hours }),
    location: { type: 'Point', coordinates: [s.lng, s.lat] },
  });
  const products = [];
  for (const [i, [name, price, qty, category, tags, barcode]] of s.products.entries()) {
    const p = await Product.create({ shop: shop._id, name, price, qty, category, tags: tags.split(','), barcode, sku: `${s.owner.slice(0, 3).toUpperCase()}-${String(i + 1).padStart(3, '0')}`, unit: '', mrp: Math.round(price * 1.08) });
    await StockLog.create({ shop: shop._id, product: p._id, productName: name, delta: qty, qtyAfter: qty, reason: 'add' });
    products.push(p);
  }
  made[s.owner] = { shop, products };
}

// 14 days of sample sales for Riya's shop so the analytics page has something to show.
// Stock history is generated so that it ends exactly at each product's current quantity.
const { shop: riya, products: rp } = made.riya;
const sellable = rp.filter(p => p.qty > 5);
const modes = ['UPI', 'UPI', 'Cash', 'Cash', 'Card'];
const specs = [];
for (let d = 13; d >= 0; d--) {
  for (let k = rnd(2, 6); k > 0; k--) {
    const at = new Date(Date.now() - d * 86_400_000 - rnd(0, 10) * 3_600_000);
    const items = [...sellable].sort(() => Math.random() - 0.5).slice(0, rnd(1, 3)).map(p => ({ product: p._id, name: p.name, sku: p.sku, price: p.price, qty: rnd(1, 3) }));
    specs.push({ at, items });
  }
}
specs.sort((a, b) => a.at - b.at);

const running = new Map(rp.map(p => [String(p._id), p.qty + specs.reduce((s, o) => s + o.items.filter(i => String(i.product) === String(p._id)).reduce((x, i) => x + i.qty, 0), 0)]));
await StockLog.deleteMany({ shop: riya._id });
const start = new Date(Date.now() - 14 * 86_400_000);
for (const p of rp) await StockLog.create({ shop: riya._id, product: p._id, productName: p.name, delta: running.get(String(p._id)), qtyAfter: running.get(String(p._id)), reason: 'add', createdAt: start });

let n = 0;
for (const { at, items } of specs) {
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  const payMode = modes[rnd(0, modes.length - 1)];
  const walkIn = Math.random() < 0.4;
  await Order.create({
    orderNo: `VS${String(at.getFullYear()).slice(2)}${String(at.getMonth() + 1).padStart(2, '0')}${String(at.getDate()).padStart(2, '0')}-D${String(++n).padStart(3, '0')}`,
    shop: riya._id, customer: walkIn ? null : aman._id, customerName: walkIn ? 'Walk-in customer' : 'Aman', items, subtotal, total: subtotal,
    fulfilment: walkIn ? 'counter' : 'pickup', payMode, status: 'completed',
    payment: { status: 'paid', provider: walkIn ? 'counter' : payMode === 'Cash' ? 'cash' : 'demo', paidAt: at },
    history: [{ status: 'completed', at }], createdAt: at, updatedAt: at,
  });
  for (const it of items) {
    const left = running.get(String(it.product)) - it.qty; running.set(String(it.product), left);
    await StockLog.create({ shop: riya._id, product: it.product, productName: it.name, delta: -it.qty, qtyAfter: left, reason: 'sale', createdAt: at });
  }
}

console.log(`
Demo data ready.
  Admin       ${DEMO.admin.email}   /  ${DEMO.admin.password}
  Shopkeeper  ${DEMO.riya.email}    /  ${DEMO.riya.password}   (Riya General Store, ${n} sample orders)
  Customer    ${DEMO.customer.email}    /  ${DEMO.customer.password}
  Other shopkeepers: mohit|sharma|gupta|fresh@example.com / Shop@1234
Open the app as the customer near Sector 14, Gurugram (28.4595, 77.0266) to see 5 shops.`);
await mongoose.disconnect();
