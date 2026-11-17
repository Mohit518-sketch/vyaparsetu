import { config } from '../config.js';

let health = { at: 0, ok: false };

async function call(path, opts = {}, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try { return await fetch(config.omrUrl + path, { ...opts, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
}

/** Is the Python/OpenCV OMR microservice reachable? (cached for 10 s) */
export async function omrAvailable() {
  if (Date.now() - health.at < 10_000) return health.ok;
  let ok = false;
  try { ok = (await call('/health', {}, 1200)).ok; } catch { ok = false; }
  health = { at: Date.now(), ok };
  return ok;
}

export const omrSheet = (params) => call('/sheet.png?' + new URLSearchParams(params), {}, 8000);
export const omrScan = (image) => call('/scan', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }),
}, 15000);
