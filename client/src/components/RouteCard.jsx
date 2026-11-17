import { useEffect, useState } from 'react';
import { api, mins } from '../lib/api.js';
import { RouteMap } from './maps.jsx';

const MODES = [['walking', 'Walk'], ['cycling', 'Cycle'], ['driving', 'Drive']];

/** Directions + travel time (OSRM via our server; straight-line estimate if the routing server is unreachable). */
export default function RouteCard({ from, to, toLabel, toIcon, defaultMode = 'walking' }) {
  const [mode, setMode] = useState(defaultMode), [route, setRoute] = useState(null), [err, setErr] = useState('');
  useEffect(() => {
    let dead = false; setRoute(null); setErr('');
    api(`/route?fromLat=${from[0]}&fromLng=${from[1]}&toLat=${to[0]}&toLng=${to[1]}&mode=${mode}`).then(r => !dead && setRoute(r)).catch(e => !dead && setErr(e.message));
    return () => { dead = true; };
  }, [from[0], from[1], to[0], to[1], mode]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <div className="row">
        <span className="seg">{MODES.map(([m, l]) => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{l}</button>)}</span>
        {route && <span><b>{mins(route.durationMin)}</b> · {route.distanceKm} km{route.source === 'estimate' && <span className="mut sm-t"> (estimate)</span>}</span>}
        {!route && !err && <span className="mut sm-t">Finding route…</span>}
      </div>
      {err && <div className="err">{err}</div>}
      <RouteMap from={from} to={to} route={route} toLabel={toLabel} toIcon={toIcon} />
    </div>
  );
}
