import http from 'node:http';
import mongoose from 'mongoose';
import { config } from './config.js';
import { createApp } from './app.js';
import { initSocket } from './socket.js';
import { ensureIndexes } from './models/index.js';
import { startJobs } from './services/orders.js';
import { ensureAdmin } from './bootstrap.js';

try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  await ensureIndexes(); // makes sure the 2dsphere index exists before the first geo query
  await ensureAdmin();
} catch (e) {
  console.error('MongoDB connection failed:', e.message);
  process.exit(1);
}

const server = http.createServer(createApp());
initSocket(server);
startJobs();
server.listen(config.port, () => console.log(`VyaparSetu API on port ${config.port}`));

const stop = () => server.close(() => mongoose.disconnect().then(() => process.exit(0)));
process.on('SIGINT', stop); process.on('SIGTERM', stop);
