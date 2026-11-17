import mongoose from 'mongoose';
import { CATEGORIES, SHOP_TYPES, PAY_MODES } from '../config.js';

const { Schema, Types } = mongoose;
mongoose.set('strictQuery', true);

/* ---------------- User ---------------- */
const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['customer', 'shopkeeper', 'admin'], required: true },
  phone: { type: String, default: '', trim: true, maxlength: 20 },
  blocked: { type: Boolean, default: false },
}, { timestamps: true });
export const User = mongoose.model('User', userSchema);

/* ---------------- Shop ---------------- */
const shopSchema = new Schema({
  owner: { type: Types.ObjectId, ref: 'User', unique: true, required: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  address: { type: String, default: '', trim: true, maxlength: 200 },
  description: { type: String, default: '', trim: true, maxlength: 400 },
  phone: { type: String, default: '', trim: true, maxlength: 20 },
  category: { type: String, enum: SHOP_TYPES, default: 'Kirana / General store' },
  hours: { open: { type: String, default: '09:00' }, close: { type: String, default: '21:00' } },
  isOpen: { type: Boolean, default: true },            // owner's manual open/closed switch
  status: { type: String, enum: ['active', 'suspended'], default: 'active' }, // admin control
  verified: { type: Boolean, default: false },         // admin verification badge
  delivery: {
    enabled: { type: Boolean, default: false },
    radiusKm: { type: Number, default: 3, min: 0.5, max: 25 },
    fee: { type: Number, default: 20, min: 0 },
    freeAbove: { type: Number, default: 0, min: 0 },   // 0 = never free
    minOrder: { type: Number, default: 0, min: 0 },
  },
  // GeoJSON point stored as [longitude, latitude]; the 2dsphere index powers radius queries (GIS).
  location: {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: {
      type: [Number], required: true,
      validate: { validator: c => c.length === 2 && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90, message: 'Invalid coordinates' },
    },
  },
}, { timestamps: true });
shopSchema.index({ location: '2dsphere' });
export const Shop = mongoose.model('Shop', shopSchema);

/* ---------------- Product ---------------- */
const productSchema = new Schema({
  shop: { type: Types.ObjectId, ref: 'Shop', required: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
  barcode: { type: String, default: '', trim: true, maxlength: 32 },
  category: { type: String, enum: CATEGORIES, default: 'Other' },
  tags: { type: [String], default: [] },
  unit: { type: String, default: '', trim: true, maxlength: 20 },
  description: { type: String, default: '', trim: true, maxlength: 300 },
  mrp: { type: Number, default: 0, min: 0 },
  price: { type: Number, required: true, min: 0 },
  qty: { type: Number, required: true, min: 0 },
  lowStockAt: { type: Number, default: 5, min: 0 },
}, { timestamps: true });
productSchema.index({ shop: 1, sku: 1 }, { unique: true });
productSchema.index({ shop: 1, barcode: 1 });
productSchema.index({ shop: 1, name: 1 });
export const Product = mongoose.model('Product', productSchema);

/* ---------------- Stock log (drives stock-trend analytics) ---------------- */
const stockLogSchema = new Schema({
  shop: { type: Types.ObjectId, required: true },
  product: { type: Types.ObjectId, required: true },
  productName: String,
  delta: { type: Number, required: true },
  qtyAfter: { type: Number, required: true },
  reason: { type: String, enum: ['add', 'restock', 'adjust', 'sale', 'cancel', 'delete', 'import'], required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });
stockLogSchema.index({ shop: 1, createdAt: -1 });
stockLogSchema.index({ product: 1, createdAt: -1 });
export const StockLog = mongoose.model('StockLog', stockLogSchema);

/* ---------------- Order ---------------- */
const itemSchema = new Schema({
  product: Types.ObjectId, name: String, sku: String,
  price: Number, qty: Number,
}, { _id: false });

const orderSchema = new Schema({
  orderNo: { type: String, required: true, unique: true },
  shop: { type: Types.ObjectId, ref: 'Shop', required: true, index: true },
  customer: { type: Types.ObjectId, ref: 'User', default: null, index: true }, // null = walk-in (counter billing)
  customerName: { type: String, default: '' },
  items: { type: [itemSchema], validate: v => v.length > 0 },
  subtotal: { type: Number, required: true },
  deliveryFee: { type: Number, default: 0 },
  total: { type: Number, required: true },
  fulfilment: { type: String, enum: ['pickup', 'delivery', 'counter'], default: 'pickup' },
  payMode: { type: String, enum: PAY_MODES, required: true },       // chosen on the OMR sheet
  payment: {
    status: { type: String, enum: ['pending', 'paid', 'failed', 'refunded'], default: 'pending' },
    provider: { type: String, default: 'cash' },                    // cash | demo | razorpay | counter
    providerOrderId: String, providerPaymentId: String,
    detail: String,                                                  // e.g. "Card ••••1111"
    paidAt: Date,
  },
  status: { type: String, enum: ['placed', 'accepted', 'ready', 'out_for_delivery', 'completed', 'cancelled'], default: 'placed', index: true },
  cancelReason: { type: String, default: '' },
  history: [{ _id: false, status: String, at: { type: Date, default: Date.now } }],
  note: { type: String, default: '', maxlength: 200 },
  // Customer location data is encrypted at rest (AES-256-GCM) and erased after the retention period.
  delivery: { enc: { type: String, default: null }, scrubbedAt: Date },
}, { timestamps: true });
orderSchema.index({ shop: 1, createdAt: -1 });
orderSchema.index({ customer: 1, createdAt: -1 });
export const Order = mongoose.model('Order', orderSchema);

/* ---------------- Crowd-sourced barcode catalogue ---------------- */
const catalogueSchema = new Schema({
  barcode: { type: String, required: true, unique: true },
  name: String, category: String, price: Number, unit: String,
}, { timestamps: true });
export const CatalogueItem = mongoose.model('CatalogueItem', catalogueSchema);

export const ensureIndexes = () => Promise.all([User, Shop, Product, StockLog, Order, CatalogueItem].map(m => m.init()));
