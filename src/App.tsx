import { useEffect, useMemo, useState } from 'react';
import MapView from './components/MapView';
import takeoffsData from './data/takeoffs.json';
import type { Takeoff, Assessment, WindSample } from './engine/flyability';
import { assess } from './engine/flyability';
import { fetchCurrentSamples, mockSamples } from './api/forecast';
import './App.css';

const TAKEOFFS = takeoffsData as Takeoff[];

export default function App() {
  const [samples, setSamples] = useState<Map<string, WindSample> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showHnF, setShowHnF] = useState(true);

  useEffect(() => {
    const mock = new URLSearchParams(window.location.search).has('mock');
    if (mock) {
      setSamples(mockSamples(TAKEOFFS));
      return;
    }
    fetchCurrentSamples(TAKEOFFS)
      .then(setSamples)
      .catch((e: Error) => setError(e.message));
  }, []);

  const assessments = useMemo(() => {
    const map = new Map<string, Assessment>();
    if (!samples) return map;
    for (const t of TAKEOFFS) {
      const s = samples.get(t.id);
      if (s) map.set(t.id, assess(t, s));
    }
    return map;
  }, [samples]);

  const visible = useMemo(
    () => (showHnF ? TAKEOFFS : TAKEOFFS.filter((t) => !t.hikeAndFly)),
    [showHnF],
  );

  const counts = useMemo(() => {
    const c = { good: 0, marginal: 0, nogo: 0, unknown: 0 };
    for (const t of visible) {
      c[assessments.get(t.id)?.status ?? 'unknown']++;
    }
    return c;
  }, [visible, assessments]);

  return (
    <div className="app">
      <MapView takeoffs={visible} assessments={assessments} samples={samples ?? new Map()} />
      <div className="panel">
        <h1>Flyable?</h1>
        <p className="subtitle">Zürich · Glarus · Central Switzerland</p>
        {error && <p className="error">Forecast unavailable: {error}</p>}
        {!samples && !error && <p className="loading">Loading MeteoSwiss ICON forecast…</p>}
        {samples && (
          <p className="counts">
            <span className="dot good" /> {counts.good} good
            <span className="dot marginal" /> {counts.marginal} marginal
            <span className="dot nogo" /> {counts.nogo} no-go
            <span className="dot unknown" /> {counts.unknown} unknown
          </p>
        )}
        <label className="toggle">
          <input
            type="checkbox"
            checked={showHnF}
            onChange={(e) => setShowHnF(e.target.checked)}
          />
          Show hike &amp; fly takeoffs <span className="tri">▲</span>
        </label>
        <p className="phase-note">
          Phase 0: colors show <strong>current</strong> conditions at each takeoff.
          Arrival-time planning (transit + hike ETA) comes next.
        </p>
        <p className="disclaimer">
          Decision support only — model wind at 10 m can miss ridge, valley-wind and föhn
          effects. Always verify on site.
        </p>
        <p className="attribution">
          Sites: <a href="https://paraglidingearth.com" target="_blank" rel="noreferrer">ParaglidingEarth</a> (CC BY-SA) ·
          Forecast: MeteoSwiss ICON via <a href="https://open-meteo.com" target="_blank" rel="noreferrer">Open-Meteo</a> ·
          Map: swisstopo
        </p>
      </div>
    </div>
  );
}
