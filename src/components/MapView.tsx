import { useEffect, useRef } from 'react';
import maplibregl, { Map as MLMap, GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Takeoff, Assessment, WindSample } from '../engine/flyability';
import { launchableSummary } from '../engine/flyability';

const STATUS_COLORS: Record<string, string> = {
  good: '#2e9e44',
  marginal: '#e6a817',
  nogo: '#d64545',
  unknown: '#8a919c',
};

const STYLE: maplibregl.StyleSpecification = {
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
    { id: 'bg', type: 'background', paint: { 'background-color': '#dfe6ec' } },
    { id: 'base', type: 'raster', source: 'swisstopo' },
  ],
};

/** Draw a circle (regular takeoff) or triangle (hike & fly) marker. */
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

interface Props {
  takeoffs: Takeoff[];
  assessments: Map<string, Assessment>;
  samples: Map<string, WindSample>;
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

export default function MapView({ takeoffs, assessments, samples }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const readyRef = useRef(false);
  // Keep latest data in refs so the click handler always sees current state
  const dataRef = useRef({ takeoffs, assessments, samples });
  dataRef.current = { takeoffs, assessments, samples };

  useEffect(() => {
    if (mapRef.current || !containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE,
      center: [8.6, 47.0],
      zoom: 8.3,
      attributionControl: { compact: false },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), 'top-right');

    map.on('load', () => {
      for (const [status, color] of Object.entries(STATUS_COLORS)) {
        map.addImage(`m-${status}-circ`, markerImage(color, 'circ'));
        map.addImage(`m-${status}-tri`, markerImage(color, 'tri'));
      }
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
        const { takeoffs: ts, assessments: as, samples: ss } = dataRef.current;
        const t = ts.find((x) => x.id === f.properties.id);
        if (!t) return;
        const a = as.get(t.id);
        const s = ss.get(t.id);
        const color = STATUS_COLORS[a?.status ?? 'unknown'];
        const reasons = (a?.reasons ?? []).map((r) => `<li>${r}</li>`).join('');
        const wind = s
          ? `${Math.round(s.windSpeed)} km/h (gusts ${Math.round(s.windGusts)}) from ${Math.round(s.windDirection)}°`
          : 'no data';
        new maplibregl.Popup({ maxWidth: '320px' })
          .setLngLat(e.lngLat)
          .setHTML(
            `<div class="popup">
              <h3>${t.name}</h3>
              <p class="meta">${t.altitude ?? '?'} m${t.hikeAndFly ? ' · <span class="hnf-badge">hike &amp; fly</span>' : ''}</p>
              <p class="status" style="color:${color}"><strong>${(a?.status ?? 'unknown').toUpperCase()}</strong></p>
              <ul>${reasons}</ul>
              <p class="meta">Now: ${wind}</p>
              <p class="meta">Launch directions — ${launchableSummary(t.orientations)}</p>
              <p class="meta"><a href="${t.link}" target="_blank" rel="noreferrer">ParaglidingEarth ↗</a></p>
            </div>`,
          )
          .addTo(map);
      });
      map.on('mouseenter', 'takeoff-markers', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'takeoff-markers', () => (map.getCanvas().style.cursor = ''));
      readyRef.current = true;
      // Test/debug hook (harmless in production)
      (window as unknown as Record<string, unknown>).__map = map;
    });

    return () => {
      map.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const src = map.getSource('takeoffs') as GeoJSONSource | undefined;
    src?.setData(toFeatureCollection(takeoffs, assessments));
  }, [takeoffs, assessments]);

  return <div ref={containerRef} className="map-container" />;
}
