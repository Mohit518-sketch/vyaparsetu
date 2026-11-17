import 'dotenv/config';

const e = process.env;
const num = (v, d) => (Number.isFinite(+v) && v !== undefined && v !== '' ? +v : d);

export const config = {
  env: e.NODE_ENV || 'development',
  isProd: e.NODE_ENV === 'production',
  isTest: e.NODE_ENV === 'test',
  port: num(e.PORT, 5000),
  mongoUri: e.MONGO_URI || 'mongodb://127.0.0.1:27017/vyaparsetu',
  jwtSecret: e.JWT_SECRET || '',
  dataKey: e.DATA_KEY || '',
  retentionDays: num(e.LOCATION_RETENTION_DAYS, 7),
  clientOrigins: (e.CLIENT_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean),
  omrUrl: (e.OMR_URL || 'http://127.0.0.1:8001').replace(/\/$/, ''),
  osrm: {
    driving: (e.OSRM_CAR_URL || 'https://routing.openstreetmap.de/routed-car').replace(/\/$/, ''),
    cycling: (e.OSRM_BIKE_URL || 'https://routing.openstreetmap.de/routed-bike').replace(/\/$/, ''),
    walking: (e.OSRM_FOOT_URL || 'https://routing.openstreetmap.de/routed-foot').replace(/\/$/, ''),
  },
  razorpay: { keyId: e.RAZORPAY_KEY_ID || '', keySecret: e.RAZORPAY_KEY_SECRET || '' },
  adminEmail: (e.ADMIN_EMAIL || '').toLowerCase(),
  adminPassword: e.ADMIN_PASSWORD || '',
  timezone: e.SHOP_TIMEZONE || 'Asia/Kolkata',
  unpaidOrderMinutes: num(e.UNPAID_ORDER_MINUTES, 15),
};

if (config.jwtSecret.length < 16) {
  console.error('\nJWT_SECRET is missing or too short (min 16 characters).\nCopy server/.env.example to server/.env and set it.\n');
  if (!config.isTest) process.exit(1);
  config.jwtSecret = 'test-secret-test-secret-test-secret';
}

export const CATEGORIES = [
  'Grocery', 'Snacks', 'Beverages', 'Dairy', 'Fruits & vegetables', 'Bakery', 'Personal care',
  'Household', 'Stationery', 'Medicines & health', 'Electronics', 'Other',
];
export const SHOP_TYPES = [
  'Kirana / General store', 'Grocery', 'Dairy', 'Bakery & sweets', 'Fruits & vegetables',
  'Stationery', 'Pharmacy', 'Electronics', 'Other',
];
export const PAY_MODES = ['UPI', 'Cash', 'Card'];
export const ORDER_FLOW = {
  pickup: ['placed', 'accepted', 'ready', 'completed'],
  delivery: ['placed', 'accepted', 'out_for_delivery', 'completed'],
  counter: ['completed'],
};
