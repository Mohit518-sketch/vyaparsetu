import { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Circle, Polyline, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';

export const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors </a>';

const letter = s => (String(s || '?').match(/[A-Za-z0-9]/) || ['?'])[0].toUpperCase();
export const shopIcon = (name, { gold, dim, sel } = {}) => L.divIcon({
  className: '', iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30],
  html: `<div class="pin${gold ? ' gold' : ''}${dim ? ' dim' : ''}${sel ? ' sel' : ''}"><span>${letter(name)}</span></div>`,
});
export const youIcon = L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9], html: '<div class="you"></div>' });
export const homeIcon = L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 34], html: '<div class="pin gold"><span>⌂</span></div>' });

/** Leaflet inside modals/tabs often renders grey until it is told its size changed. */
export function Fix() {
  const map = useMap();
  useEffect(() => { const t = [50, 250, 700].map(ms => setTimeout(() => map.invalidateSize(), ms)); return () => t.forEach(clearTimeout); }, [map]);
  return null;
}
export function Clicks({ onPick }) { useMapEvents({ click: e => onPick(e.latlng.lat, e.latlng.lng) }); return null; }
export function Recenter({ pos, zoom }) {
  const m = useMap();
  useEffect(() => { m.setView(pos, zoom ?? m.getZoom(), { animate: true }); }, [pos[0], pos[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
export function FitTo({ points }) {
  const m = useMap();
  const key = points.map(p => p.join(',')).join('|');
  useEffect(() => { if (points.length > 1) m.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 }); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Click-to-place map used for the shop location and the delivery spot. */
export function PinPicker({ pos, onPick, className = 'map', icon = homeIcon, zoom = 15 }) {
  return (
    <MapContainer center={pos} zoom={zoom} className={className}>
      <TileLayer url={TILES} attribution={ATTR}  />
      <Fix /><Clicks onPick={onPick} /><Recenter pos={pos} />
      <Marker position={pos} icon={icon} />
    </MapContainer>
  );
}

/** Map showing a route between two points (geometry is GeoJSON [lng,lat] pairs). */
export function RouteMap({ from, to, route, fromLabel = 'You', toLabel = 'Shop', toIcon }) {
  const line = (route?.geometry || []).map(([lng, lat]) => [lat, lng]);
  const pts = [from, to];
  return (
    <MapContainer center={to} zoom={14} className="map short">
      <TileLayer url={TILES} attribution={ATTR} />
      <Fix /><FitTo points={pts} />
      {line.length > 2 ? <Polyline positions={line} pathOptions={{ color: '#2438b8', weight: 5, opacity: 0.85 }} /> : <Polyline positions={pts} pathOptions={{ color: '#2438b8', weight: 3, dashArray: '6 8' }} />}
      <Marker position={from} icon={youIcon} title={fromLabel} />
      <Marker position={to} icon={toIcon || shopIcon(toLabel, { gold: true })} title={toLabel} />
    </MapContainer>
  );
}

export { MapContainer, TileLayer, Marker, Circle };
