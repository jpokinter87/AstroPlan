import { useEffect, useRef, useState } from "react";
import type { CircleMarker, Map as LeafletMap } from "leaflet";
import { normalizeMapClick } from "../utils/format";

interface SiteMapProps {
  latitude: number;
  longitude: number;
  onPick: (latitude: number, longitude: number) => void;
}

/** Centre de la carte (France entière) tant que le site n'a pas de position. */
const NO_POSITION_VIEW: { center: [number, number]; zoom: number } = { center: [46.6, 2.4], zoom: 5 };
const MARKER_STYLE = { opacity: 1, fillOpacity: 0.55 };

/**
 * Carte OpenStreetMap (Leaflet) : un clic place le site.
 * Sans position (nouveau site), la carte montre la France et le marqueur reste caché. Leaflet et les tuiles ne sont chargés
 * qu'au montage, c'est-à-dire quand l'utilisateur ouvre la carte.
 */
export function SiteMap({ latitude, longitude, onPick }: SiteMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<CircleMarker | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  // Position la plus récente : Leaflet se charge en asynchrone, les champs ont pu changer
  const latest = useRef({ latitude, longitude });
  latest.current = { latitude, longitude };
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")])
      .then(([mod]) => {
        if (cancelled || !container.current) return;
        const L = mod.default ?? mod;
        const { latitude: lat, longitude: lon } = latest.current;
        const placed = Number.isFinite(lat) && Number.isFinite(lon);
        const center: [number, number] = placed ? [lat, lon] : NO_POSITION_VIEW.center;
        const m = L.map(container.current).setView(center, placed ? 9 : NO_POSITION_VIEW.zoom);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution:
            '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">contributeurs OpenStreetMap</a>',
        }).addTo(m);
        marker.current = L.circleMarker(center, {
          radius: 8,
          color: "#d4a055",
          weight: 2,
          ...(placed ? MARKER_STYLE : { opacity: 0, fillOpacity: 0 }),
        }).addTo(m);
        m.on("click", (e) => onPickRef.current(...normalizeMapClick(e.latlng.lat, e.latlng.lng)));
        map.current = m;
      })
      .catch(() => setError("Carte indisponible."));
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  // Le marqueur suit les champs ; la carte ne se recentre que si le point sort de la vue.
  useEffect(() => {
    const m = map.current;
    if (!m || !marker.current || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    const point: [number, number] = [latitude, longitude];
    marker.current.setLatLng(point).setStyle(MARKER_STYLE);
    if (!m.getBounds().contains(point)) m.panTo(point);
  }, [latitude, longitude]);

  if (error) return <div className="alert">{error}</div>;
  return <div ref={container} className="site-map" aria-label="Carte du site" />;
}
