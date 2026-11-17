import { Server } from 'socket.io';
import { config } from './config.js';
import { verifyToken } from './middleware/auth.js';
import { isId } from './utils/http.js';

let io = null;
const MAX_ROOMS = 80;

/**
 * Real-time layer.
 *  - One room per shop (`shop:<id>`): clients call `join-shop` / `leave-shop`, and only they
 *    receive that shop's `inventory:update` events (also emitted as `inventory_update`).
 *  - A private room per logged-in user (`user:<id>`) carries order notifications.
 */
export function initSocket(server) {
  io = new Server(server, {
    cors: { origin: config.clientOrigins.length ? config.clientOrigins : true },
  });

  io.on('connection', socket => {
    const p = verifyToken(socket.handshake.auth?.token || '');
    if (p?.id) socket.join(`user:${p.id}`);

    socket.on('join-shop', id => {
      if (!isId(String(id))) return;
      const rooms = [...socket.rooms].filter(r => r.startsWith('shop:'));
      if (rooms.length >= MAX_ROOMS) return;
      socket.join(`shop:${id}`);
    });
    socket.on('leave-shop', id => { if (isId(String(id))) socket.leave(`shop:${id}`); });
  });
  return io;
}

export const getIO = () => io;

/** Broadcast a stock change to everybody watching that shop. */
export function emitStock(p, extra = {}) {
  if (!io) return;
  const payload = { shop: String(p.shop), product: String(p._id), qty: p.qty, name: p.name, price: p.price, ...extra };
  const room = io.to(`shop:${payload.shop}`);
  room.emit('inventory:update', payload);
  room.emit('inventory_update', payload); // same event, underscore spelling used in the project report
}

export const emitUser = (userId, event, payload) => { if (io && userId) io.to(`user:${userId}`).emit(event, payload); };
