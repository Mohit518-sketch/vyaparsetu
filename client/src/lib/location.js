import { useEffect, useRef, useState } from 'react';

export const DENIED = 'Location permission denied. Allow it in your browser settings, or tap the map / search a place.';

/** Live location: asks permission, then keeps latitude/longitude updated. */
export function useLive(onFix) {
  const id = useRef(null);
  const fix = useRef(onFix); fix.current = onFix;
  const [on, setOn] = useState(false), [acc, setAcc] = useState(null), [err, setErr] = useState('');
  const stop = () => { if (id.current !== null) navigator.geolocation.clearWatch(id.current); id.current = null; setOn(false); setAcc(null); };
  const start = () => {
    if (!navigator.geolocation) return setErr('Geolocation is not supported in this browser.');
    setErr(''); setOn(true);
    id.current = navigator.geolocation.watchPosition(
      p => { setAcc(p.coords.accuracy); fix.current(p.coords.latitude, p.coords.longitude); },
      e => { stop(); setErr(e.code === 1 ? DENIED : 'Could not get your location. Tap the map to choose a spot.'); },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  };
  useEffect(() => () => { if (id.current !== null) navigator.geolocation.clearWatch(id.current); }, []);
  return { on, acc, err, toggle: () => (on ? stop() : start()) };
}

/** One-off current position. */
export function locateOnce() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Geolocation is not supported in this browser.'));
    navigator.geolocation.getCurrentPosition(
      p => resolve([p.coords.latitude, p.coords.longitude]),
      e => reject(new Error(e.code === 1 ? DENIED : 'Could not get your location.')),
      { enableHighAccuracy: true, timeout: 15000 });
  });
}

/** Place search (OpenStreetMap Nominatim) so people can type an area or pincode if GPS is off. */
export async function searchPlace(q) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=in&q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Place search is unavailable right now');
  return (await r.json()).map(x => ({ label: x.display_name, pos: [+x.lat, +x.lon] }));
}
