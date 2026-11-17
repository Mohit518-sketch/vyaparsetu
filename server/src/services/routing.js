import { config } from '../config.js';
import { haversine } from '../utils/geo.js';

const SPEED_KMH = { walking: 4.8, cycling: 14, driving: 22 }; // realistic city averages
const DETOUR = 1.3;                                           // roads are longer than straight lines
const cache = new Map();                                      // key -> { at, value }
const TTL = 10 * 60 * 1000;

const r4 = n => Math.round(n * 1e4) / 1e4;

function estimate(a, b, mode) {
  const straight = haversine(a.lat, a.lng, b.lat, b.lng);
  const meters = straight * DETOUR;
  return {
    source: 'estimate', mode,
    distanceKm: +(meters / 1000).toFixed(2),
    durationMin: Math.max(1, Math.round((meters / 1000 / SPEED_KMH[mode]) * 60)),
    geometry: [[a.lng, a.lat], [b.lng, b.lat]], // straight line
  };
}

/**
 * Route + travel time using an OSRM-compatible server (default: public OpenStreetMap servers).
 * If the routing server is unreachable the straight-line estimate is returned instead, so the
 * feature never breaks.
 */
export async function getRoute(a, b, mode = 'driving') {
  if (!SPEED_KMH[mode]) mode = 'driving';
  const key = `${mode}:${r4(a.lat)},${r4(a.lng)}>${r4(b.lat)},${r4(b.lng)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;

  let value;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    // The OpenStreetMap-hosted servers always use "driving" in the URL; the profile is chosen by host path.
    const url = `${config.osrm[mode]}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'VyaparSetu/2.0 (student project)' } });
    clearTimeout(timer);
    const d = await r.json();
    const route = d?.routes?.[0];
    if (r.ok && d.code === 'Ok' && route) {
      value = {
        source: 'osrm', mode,
        distanceKm: +(route.distance / 1000).toFixed(2),
        durationMin: Math.max(1, Math.round(route.duration / 60)),
        geometry: route.geometry.coordinates, // [[lng,lat],...]
      };
    }
  } catch { /* fall through to estimate */ }

  value ||= estimate(a, b, mode);
  if (cache.size > 500) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}
