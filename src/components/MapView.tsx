import { useEffect, useRef } from 'react';
import maplibregl, { Map as MLMap, GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Takeoff, Assessment, Timeline } from '../engine/flyability';
import { fmtDuration, sampleAtTime } from '../engine/flyability';
import type { SitePlan } from '../lib/plan';
import { totalTravelMin } from '../lib/plan';
import { windRoseSVG } from '../lib/windrose';
import type { Stop } from '../api/transit';

const STATUS_COLORS: Record<string, string> = {
  good: '#2e9e44',
  marginal: '#e6a817',
  nogo: '#d64545',
  unknown: '#8a919c',
};

const STATUS_BG: Record<string, string> = {
  good: '#e3f3e7',
  marginal: '#faf0d8',
  nogo: '#fae3e3',
  unknown: '#eceff2',
};

const DEFAULT_CENTER: [number, number] = [8.6, 47.0];
const DEFAULT_ZOOM = 8.3;

const STYLE = (opacity: number): maplibregl.StyleSpecification => ({
  version: 8,
  sources: {
    swisstopo: {
      type: 'raster',
      tiles: [
        'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg',
      ],
      tileSize: 256,
      attribution: '© swisstopo',
    },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#f2f4f6' } },
    { id: 'base', type: 'raster', source: 'swisstopo', paint: { 'raster-opacity': opacity } },
  ],
});

function markerImage(color: string, shape: 'circ' | 'tri'): ImageData {
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  if (shape === 'circ') {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
  } else {
    ctx.beginPath();
    ctx.moveTo(size / 2, 2.5);
    ctx.lineTo(size - 2.5, size - 3.5);
    ctx.lineTo(2.5, size - 3.5);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

/** Swiss-style stop icon: blue circle with a white H (Haltestelle). */
function stationImage(): ImageData {
  const size = 18;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 1.5, 0, Math.PI * 2);
  ctx.fillStyle = '#1d4fa0';
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', size / 2, size / 2 + 0.5);
  return ctx.getImageData(0, 0, size, size);
}

interface Props {
  takeoffs: Takeoff[];
  assessments: Map<string, Assessment>;
  timelines: Map<string, Timeline>;
  plans: Map<string, SitePlan> | null;
  evalDate: Date;
  focusId: string | null;
  onFocused: () => void;
  baseOpacity: number;      // 0..1
  showStations: boolean;
  stations: Stop[];
  recenterTick: number;     // increments when the re-center button is pressed
  startCoords: [number, number] | null;
  sheetOpen: boolean;       // mobile bottom sheet state → camera padding
}

function toFeatureCollection(
  takeoffs: Takeoff[],
  assessments: Map<string, Assessment>,
): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: takeoffs.map((t) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [t.lng, t.lat] },
      properties: {
        id: t.id,
        status: assessments.get(t.id)?.status ?? 'unknown',
        hnf: t.hikeAndFly,
      },
    })),
  };
}

function stationsFC(stations: Stop[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: stations.map((s) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
      properties: { name: s.name },
    })),
  };
}

function fmtTime(d: Date): string {
  return d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
}

export default function MapView({
  takeoffs, assessments, timelines, plans, evalDate, focusId, onFocused,
  baseOpacity, showStations, stations, recenterTick, startCoords, sheetOpen,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const readyRef = useRef(false);
  const dataRef = useRef({ takeoffs, assessments, timelines, plans, evalDate });
  dataRef.current = { takeoffs, assessments, timelines, plans, evalDate };
  const startRef = useRef(startCoords);
  startRef.current = startCoords;

  const openPopup = (map: MLMap, t: Takeoff, lngLat: [number, number]) => {
    const { assessments: as, timelines: tls, plans: ps, evalDate: ed } = dataRef.current;
    const a = as.get(t.id);
    const plan = ps?.get(t.id) ?? null;
    const when = plan?.eta ?? ed;
    const tl = tls.get(t.id);
    const s = tl ? sampleAtTime(tl, when) : null;
    const status = a?.status ?? 'unknown';
    const rose = windRoseSVG(t.orientations, s ? s.windDirection : null);
    const stats = s
      ? `<div class="pu-stat"><b>${Math.round(s.windSpeed)}</b> km/h</div>
         <div class="pu-substat">gusts ${Math.round(s.windGusts)} km/h</div>
         <div class="pu-substat">from ${Math.round(s.windDirection)}°</div>
         ${s.precipitation >= 0.1 ? `<div class="pu-substat">☔ ${s.precipitation.toFixed(1)} mm</div>` : ''}
         <div class="pu-substat pu-when">at ${fmtTime(when)}</div>`
      : '<div class="pu-substat">no forecast data</div>';
    const total = plan ? totalTravelMin(plan) : null;
    const journey = plan && plan.eta && total != null
      ? `<div class="pu-journey">
           <div class="pu-total">${plan.rough ? '≈ ' : ''}${fmtDuration(total)} <span>door → launch</span></div>
           <div class="pu-journey-sub">arrive ${fmtTime(plan.eta)}${plan.connection ? ` · dep ${plan.connection.departure.slice(11, 16)}` : ''} · via ${plan.stop?.name ?? '?'}</div>
         </div>`
      : '';
    const reasons = (a?.reasons ?? []).map((r) => `<li>${r}</li>`).join('');
    new maplibregl.Popup({ maxWidth: '340px' })
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup">
          <h3>${t.name}</h3>
          <p class="meta">${t.altitude ?? '?'} m${t.hikeAndFly ? ' · <span class="hnf-badge">hike &amp; fly</span>' : ''}</p>
          <span class="status-chip" style="color:${STATUS_COLORS[status]};background:${STATUS_BG[status]}">${status.toUpperCase()}</span>
          <div class="pu-row">
            <div class="pu-rose">${rose}</div>
            <div class="pu-stats">${stats}</div>
          </div>
          ${journey}
          <ul class="pu-reasons">${reasons}</ul>
          <p class="meta"><a href="${t.link}" target="_blank" rel="noreferrer">ParaglidingEarth ↗</a></p>
        </div>`,
      )
      .addTo(map);
  };

  useEffect(() => {
    if (mapRef.current || !containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE(baseOpacity),
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    map.on('load', () => {
      for (const [status, color] of Object.entries(STATUS_COLORS)) {
        map.addImage(`m-${status}-circ`, markerImage(color, 'circ'));
        map.addImage(`m-${status}-tri`, markerImage(color, 'tri'));
      }
      map.addImage('m-station', stationImage());

      map.addSource('stations', { type: 'geojson', data: stationsFC(stations) });
      map.addLayer({
        id: 'station-markers',
        type: 'symbol',
        source: 'stations',
        layout: {
          'icon-image': 'm-station',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.55, 11, 1],
          'icon-allow-overlap': false,
          visibility: showStations ? 'visible' : 'none',
        },
      });

      map.addSource('takeoffs', {
        type: 'geojson',
        data: toFeatureCollection(dataRef.current.takeoffs, dataRef.current.assessments),
      });
      map.addLayer({
        id: 'takeoff-markers',
        type: 'symbol',
        source: 'takeoffs',
        layout: {
          'icon-image': [
            'concat',
            'm-',
            ['get', 'status'],
            ['case', ['get', 'hnf'], '-tri', '-circ'],
          ],
          'icon-size': 0.75,
          'icon-allow-overlap': true,
        },
      });

      map.on('click', 'takeoff-markers', (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const t = dataRef.current.takeoffs.find((x) => x.id === f.properties.id);
        if (t) openPopup(map, t, [e.lngLat.lng, e.lngLat.lat]);
      });
      map.on('click', 'station-markers', (e) => {
        const f = e.features?.[0];
        if (!f) return;
        new maplibregl.Popup({ closeButton: false })
          .setLngLat(e.lngLat)
          .setHTML(`<div class="popup pu-station">🚏 ${f.properties.name}</div>`)
          .addTo(map);
      });
      for (const layer of ['takeoff-markers', 'station-markers']) {
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
      }
      readyRef.current = true;
      (window as unknown as Record<string, unknown>).__map = map;
    });

    return () => {
      map.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    (map.getSource('takeoffs') as GeoJSONSource | undefined)?.setData(
      toFeatureCollection(takeoffs, assessments),
    );
  }, [takeoffs, assessments]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    map.setPaintProperty('base', 'raster-opacity', baseOpacity);
  }, [baseOpacity]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    map.setLayoutProperty('station-markers', 'visibility', showStations ? 'visible' : 'none');
  }, [showStations]);

  // On phones the bottom sheet covers the lower half — pad the camera so the
  // region stays in the visible part of the map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const pad = window.innerWidth <= 640 && sheetOpen
      ? Math.round(window.innerHeight * 0.5)
      : 0;
    map.easeTo({ padding: { top: 0, left: 0, right: 0, bottom: pad }, duration: 350 });
  }, [sheetOpen]);

  useEffect(() => {
    if (recenterTick === 0) return;
    const map = mapRef.current;
    if (!map) return;
    const fallback = () => {
      const sc = startRef.current;
      if (sc) map.flyTo({ center: sc, zoom: 11 });
      else map.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM });
    };
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => map.flyTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 11.5 }),
        fallback,
        { enableHighAccuracy: false, timeout: 6000 },
      );
    } else {
      fallback();
    }
  }, [recenterTick]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusId) return;
    const t = dataRef.current.takeoffs.find((x) => x.id === focusId);
    if (t) {
      map.flyTo({ center: [t.lng, t.lat], zoom: Math.max(map.getZoom(), 11) });
      openPopup(map, t, [t.lng, t.lat]);
    }
    onFocused();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId]);

  return <div ref={containerRef} className="map-container" />;
}
