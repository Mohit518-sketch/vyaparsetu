import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import mongoSanitize from 'express-mongo-sanitize';
import { config } from './config.js';
import { errorHandler } from './utils/http.js';
import authRoutes from './routes/auth.js';
import shopRoutes from './routes/shops.js';
import productRoutes, { barcodeRouter } from './routes/products.js';
import orderRoutes from './routes/orders.js';
import paymentRoutes from './routes/payments.js';
import analyticsRoutes from './routes/analytics.js';
import adminRoutes from './routes/admin.js';
import accountRoutes from './routes/account.js';
import { metaRouter, routeRouter, omrRouter } from './routes/misc.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.resolve(here, '../../client/dist');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers. The CSP allows only what the app really loads: OSM map tiles, Razorpay checkout, websockets.
  app.use(helmet({
    contentSecurityPolicy: config.isProd ? {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org', 'https://tile.openstreetmap.org'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'ws:', 'wss:', 'https://nominatim.openstreetmap.org', 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
        frameSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
        mediaSrc: ["'self'", 'blob:'],
        objectSrc: ["'none'"],
      },
    } : false,
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));
  app.use(cors({ origin: config.clientOrigins.length ? config.clientOrigins : true }));

  if (!config.isTest) {
    app.use('/api', rateLimit({ windowMs: 15 * 60_000, limit: 600, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please slow down.' } }));
    app.use(['/api/auth/login', '/api/auth/register'], rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again in a few minutes.' } }));
  }

  // The OMR photo upload needs a larger JSON limit, so it is mounted before the global (small) parser.
  app.use('/api/omr', omrRouter);

  app.use(express.json({ limit: '200kb' }));
  app.use(mongoSanitize()); // strips $-operators / dotted keys from input (NoSQL injection)

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/meta', metaRouter);
  app.use('/api/auth', authRoutes);
  app.use('/api/shops', shopRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/barcode', barcodeRouter);
  app.use('/api/orders', orderRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/route', routeRouter);
  app.use('/api/admin', adminRoutes);
  app.use('/api/account', accountRoutes);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // Production: serve the built React app from the same server.
  if (fs.existsSync(path.join(CLIENT_DIST, 'index.html'))) {
    app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}