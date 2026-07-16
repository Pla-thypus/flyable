import { useEffect, useRef, useState } from 'react';
import type { Stop } from '../api/transit';
import { searchStops, nearestStops } from '../api/transit';

interface Props {
  start: Stop | null;
  onStart: (s: Stop | null) => void;
  readyIn: number;
  onReadyIn: (min: number) => void;
  speed: number;
  onSpeed: (f: number) => void;
  showHnF: boolean;
  onShowHnF: (v: boolean) => void;
  hourOffset: number;
  onHourOffset: (h: number) => void;
  maxWind: number;
  onMaxWind: (v: number) => void;
}

const READY_OPTIONS = [
  { v: 0, label: 'now' },
  { v: 15, label: 'in 15 min' },
  { v: 30, label: 'in 30 min' },
  { v: 60, label: 'in 1 h' },
  { v: 120, label: 'in 2 h' },
  { v: 240, label: 'in 4 h' },
];

const SPEED_OPTIONS = [
  { v: 0.5, label: '0.5× relaxed' },
  { v: 1, label: '1× normal' },
  { v: 2, label: '2× fast' },
];

export default function ControlsPanel(p: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Stop[]>([]);
  const [locating, setLocating] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    clearTimeout(debounce.current);
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    debounce.current = setTimeout(() => {
      searchStops(query).then(setResults).catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(debounce.current);
  }, [query]);

  const locate = () => {
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        nearestStops(pos.coords.latitude, pos.coords.longitude)
          .then((stops) => {
            if (stops[0]) p.onStart(stops[0]);
          })
          .finally(() => setLocating(false));
      },
      () => setLocating(false),
      { enableHighAccuracy: false, timeout: 8000 },
    );
  };

  return (
    <div className="controls">
      <div className="field">
        <label>Start</label>
        {p.start ? (
          <div className="start-chip">
            <span>{p.start.name}</span>
            <button className="chip-x" onClick={() => p.onStart(null)} aria-label="Clear start">
              ×
            </button>
          </div>
        ) : (
          <div className="start-search">
            <input
              type="text"
              placeholder="Station or stop…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button className="loc-btn" onClick={locate} disabled={locating} title="Use my location">
              {locating ? '…' : '📍'}
            </button>
            {results.length > 0 && (
              <ul className="search-results">
                {results.map((r) => (
                  <li key={r.id}>
                    <button
                      onClick={() => {
                        p.onStart(r);
                        setQuery('');
                        setResults([]);
                      }}
                    >
                      {r.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {p.start ? (
        <div className="field-row">
          <div className="field">
            <label>Ready to leave</label>
            <select value={p.readyIn} onChange={(e) => p.onReadyIn(Number(e.target.value))}>
              {READY_OPTIONS.map((o) => (
                <option key={o.v} value={o.v}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Hiking pace</label>
            <select value={p.speed} onChange={(e) => p.onSpeed(Number(e.target.value))}>
              {SPEED_OPTIONS.map((o) => (
                <option key={o.v} value={o.v}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        <div className="field">
          <label>
            Preview hour: {p.hourOffset === 0 ? 'now' : `+${p.hourOffset} h`}
          </label>
          <input
            type="range"
            min={0}
            max={36}
            value={p.hourOffset}
            onChange={(e) => p.onHourOffset(Number(e.target.value))}
          />
        </div>
      )}

      <div className="field">
        <label>Max wind you launch in: {p.maxWind} km/h</label>
        <input
          type="range"
          min={10}
          max={35}
          step={1}
          value={p.maxWind}
          onChange={(e) => p.onMaxWind(Number(e.target.value))}
        />
      </div>

      <label className="toggle">
        <input
          type="checkbox"
          checked={p.showHnF}
          onChange={(e) => p.onShowHnF(e.target.checked)}
        />
        Hike &amp; fly sites <span className="tri">▲</span>
      </label>
    </div>
  );
}
