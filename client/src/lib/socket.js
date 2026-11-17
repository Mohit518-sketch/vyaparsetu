import { io } from 'socket.io-client';
import { useEffect, useRef } from 'react';

/**
 * One shared websocket. Shop rooms are reference-counted so that several components can watch the
 * same shop, and every room is joined again automatically after a reconnect.
 */
let socket = null;
const rooms = new Map(); // shopId -> count

function get() {
  if (!socket) {
    socket = io({ auth: { token: localStorage.getItem('token') || '' }, transports: ['websocket', 'polling'] });
    socket.on('connect', () => rooms.forEach((_, id) => socket.emit('join-shop', id)));
  }
  return socket;
}

/** Call after login/logout so the private user room matches the new account. */
export function resetSocket() {
  if (socket) { socket.disconnect(); socket = null; }
}

export function useSocketEvent(event, handler) {
  const ref = useRef(handler); ref.current = handler;
  useEffect(() => {
    const s = get(); const fn = (...a) => ref.current(...a);
    s.on(event, fn);
    return () => s.off(event, fn);
  }, [event]);
}

/** Join the per-shop rooms for the given ids while the component is mounted. */
export function useShopRooms(ids) {
  const key = [...new Set((ids || []).filter(Boolean))].sort().join(',');
  useEffect(() => {
    const s = get(); const list = key ? key.split(',') : [];
    list.forEach(id => { rooms.set(id, (rooms.get(id) || 0) + 1); if (s.connected) s.emit('join-shop', id); });
    return () => list.forEach(id => {
      const n = (rooms.get(id) || 1) - 1;
      if (n <= 0) { rooms.delete(id); if (s.connected) s.emit('leave-shop', id); } else rooms.set(id, n);
    });
  }, [key]);
}
