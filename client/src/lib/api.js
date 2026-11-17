const unauth = new Set();
export const onUnauthorized = fn => { unauth.add(fn); return () => unauth.delete(fn); };

export async function api(path, { method = 'GET', body } = {}) {
  const token = localStorage.getItem('token');
  let r;
  try {
    r = await fetch('/api' + path, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    });
  } catch {
    throw new Error('Cannot reach the server. Check that the API is running.');
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && token) unauth.forEach(f => f());
  if (!r.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: r.status, data });
  return data;
}

/* ---------- formatting helpers ---------- */
export const money = n => '₹' + (Math.round((n || 0) * 100) / 100).toLocaleString('en-IN');
export const kmText = m => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
export const mins = m => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);
export const walkMin = m => Math.max(1, Math.round(((m * 1.3) / 1000 / 4.8) * 60));
export const when = d => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const dayLabel = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export const STATUS = {
  placed: 'Placed', accepted: 'Accepted', ready: 'Ready for pickup', out_for_delivery: 'Out for delivery',
  completed: 'Completed', cancelled: 'Cancelled',
};
export const FLOW = {
  pickup: ['placed', 'accepted', 'ready', 'completed'],
  delivery: ['placed', 'accepted', 'out_for_delivery', 'completed'],
  counter: ['completed'],
};
export const NEXT_LABEL = { accepted: 'Accept order', ready: 'Mark ready', out_for_delivery: 'Out for delivery', completed: 'Mark completed' };

export const GURUGRAM = [28.4595, 77.0266];
