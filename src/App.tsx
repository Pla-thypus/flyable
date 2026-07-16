import { useEffect, useMemo, useState } from 'react';
import MapView from './components/MapView';
import ControlsPanel from './components/ControlsPanel';
import PlanList from './components/PlanList';
import takeoffsData from './data/takeoffs.json';
import stopsData from './data/stops.json';
import overridesData from './data/overrides.json';
import type { Takeoff, Assessment, Timeline } from './engine/flyability';
import { assessAtTime } from './engine/flyability';
import { fetchTimelines, isMockMode } from './api/forecast';
import { fetchStationElevations } from './api/elevation';
import { fetchConnection, type Stop, type Connection } from './api/transit';
import { roughPlan, refinePlan, comparePlans, type SitePlan, type AccessStop } from './lib/plan';
import './App.css';

// --- static data, with hand-curated overrides applied
const OVERRIDES = overridesData as unknown as Record<string, Partial<Takeoff>>;
const TAKEOFFS: Takeoff[] = (takeoffsData as Takeoff[]).map((t) =>
  OVERRIDES[t.id] ? { ...t, ...OVERRIDES[t.id], id: t.id } : t,
);
const STOPS = stopsData as Record<string, AccessStop[]>;
const ALL_STATIONS = (() => {
  const seen = new Map<string, AccessStop>();
  for (const list of Object.values(STOPS)) for (const s of list) seen.set(s.id, s);
  return [...seen.values()];
})();

const REFINE_TOP_N = 8;

export default function App() {
  const [timelines, setTimelines] = useState<Map<string, Timeline> | null>(null);
  const [elevations, setElevations] = useState<Map<string, number>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [showHnF, setShowHnF] = useState(true);
  const [start, setStart] = useState<Stop | null>(null);
  const [readyIn, setReadyIn] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [hourOffset, setHourOffset] = useState(0);
  const [connections, setConnections] = useState<Map<string, Connection | null>>(new Map());
  const [focusId, setFocusId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(true);

  useEffect(() => {
    fetchTimelines(TAKEOFFS).then(setTimelines).catch((e: Error) => setError(e.message));
    fetchStationElevations(ALL_STATIONS).then(setElevations).catch(() => {});
    if (isMockMode() && new URLSearchParams(window.location.search).has('start')) {
      setStart({ id: '8505000', name: 'Luzern', lat: 47.0502, lng: 8.3093 });
    }
  }, []);

  // Clear fetched connections whenever the planning inputs change
  useEffect(() => setConnections(new Map()), [start?.id, readyIn, speed]);

  const now = useMemo(() => new Date(), [start?.id, readyIn, speed, hourOffset]);

  const stopsWithElev = useMemo(() => {
    const map: Record<string, AccessStop[]> = {};
    for (const t of TAKEOFFS) {
      map[t.id] = (STOPS[t.id] ?? []).map((s) => ({ ...s, elevM: elevations.get(s.id) }));
    }
    return map;
  }, [elevations]);

  const visible = useMemo(
    () => (showHnF ? TAKEOFFS : TAKEOFFS.filter((t) => !t.hikeAndFly)),
    [showHnF],
  );

  // --- planning mode: rough plan per site, refined where connections exist
  const plans = useMemo(() => {
    if (!start || !timelines) return null;
    const inputs = { start, readyInMin: readyIn, hikeSpeedFactor: speed };
    const map = new Map<string, SitePlan>();
    for (const t of visible) {
      let p = roughPlan(t, stopsWithElev[t.id], timelines.get(t.id), inputs, now);
      const conn = connections.get(t.id);
      if (conn !== undefined) p = refinePlan(p, conn, timelines.get(t.id));
      map.set(t.id, p);
    }
    return map;
  }, [start, timelines, visible, stopsWithElev, readyIn, speed, connections, now]);

  const rankedPlans = useMemo(() => {
    if (!plans) return [];
    return [...plans.values()]
      .filter((p) => p.eta !== null)
      .sort(comparePlans)
      .slice(0, 12);
  }, [plans]);

  // Refine the most promising sites with real timetable queries (politely, in rank order)
  useEffect(() => {
    if (!start || !rankedPlans.length) return;
    let cancelled = false;
    const targets = rankedPlans
      .filter((p) => p.rough && p.stop && p.assessment.status !== 'nogo')
      .slice(0, REFINE_TOP_N);
    const departAfter = new Date(now.getTime() + readyIn * 60_000);
    (async () => {
      for (const p of targets) {
        if (cancelled) return;
        try {
          const conn = await fetchConnection(start.id, p.stop!.id, departAfter);
          if (cancelled) return;
          setConnections((prev) => new Map(prev).set(p.takeoff.id, conn));
        } catch {
          // rate limited or offline — rough estimate stays
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [start, rankedPlans, now, readyIn]);

  // --- map coloring: at arrival time (planning) or at the preview hour (browse)
  const evalDate = useMemo(
    () => new Date(now.getTime() + hourOffset * 3600_000),
    [now, hourOffset],
  );
  const assessments = useMemo(() => {
    const map = new Map<string, Assessment>();
    if (!timelines) return map;
    for (const t of visible) {
      if (plans) {
        const p = plans.get(t.id);
        if (p) map.set(t.id, p.assessment);
      } else {
        const tl = timelines.get(t.id);
        if (tl) map.set(t.id, assessAtTime(t, tl, evalDate));
      }
    }
    return map;
  }, [timelines, visible, plans, evalDate]);

  const counts = useMemo(() => {
    const c = { good: 0, marginal: 0, nogo: 0, unknown: 0 };
    for (const t of visible) c[assessments.get(t.id)?.status ?? 'unknown']++;
    return c;
  }, [visible, assessments]);

  return (
    <div className="app">
      <MapView
        takeoffs={visible}
        assessments={assessments}
        timelines={timelines ?? new Map()}
        plans={plans}
        evalDate={evalDate}
        focusId={focusId}
        onFocused={() => setFocusId(null)}
      />
      <div className={`panel ${sheetOpen ? 'open' : 'closed'}`}>
        <button
          className="sheet-handle"
          onClick={() => setSheetOpen(!sheetOpen)}
          aria-label="Toggle panel"
        >
          <span />
        </button>
        <div className="panel-scroll">
          <div className="panel-head">
            <h1>Flyable?</h1>
            <p className="subtitle">Zürich · Glarus · Central Switzerland</p>
          </div>
          {error && <p className="error">Forecast unavailable: {error}</p>}
          {!timelines && !error && <p className="loading">Loading MeteoSwiss ICON forecast…</p>}
          {timelines && (
            <p className="counts">
              <span className="dot good" /> {counts.good}
              <span className="dot marginal" /> {counts.marginal}
              <span className="dot nogo" /> {counts.nogo}
              <span className="dot unknown" /> {counts.unknown}
              <span className="counts-label">
                {plans ? ' at your arrival time' : hourOffset === 0 ? ' now' : ` in ${hourOffset} h`}
              </span>
            </p>
          )}
          <ControlsPanel
            start={start}
            onStart={setStart}
            readyIn={readyIn}
            onReadyIn={setReadyIn}
            speed={speed}
            onSpeed={setSpeed}
            showHnF={showHnF}
            onShowHnF={setShowHnF}
            hourOffset={hourOffset}
            onHourOffset={setHourOffset}
          />
          {plans && (
            <>
              <h2 className="plan-title">Best options</h2>
              <PlanList plans={rankedPlans} onSelect={setFocusId} />
            </>
          )}
          <p className="disclaimer">
            Decision support only — model wind at 10 m can miss ridge, valley-wind and föhn
            effects. Always verify on site.
          </p>
          <p className="attribution">
            Sites: <a href="https://paraglidingearth.com" target="_blank" rel="noreferrer">ParaglidingEarth</a> (CC BY-SA) ·
            Forecast: MeteoSwiss ICON via <a href="https://open-meteo.com" target="_blank" rel="noreferrer">Open-Meteo</a> ·
            Timetables: <a href="https://transport.opendata.ch" target="_blank" rel="noreferrer">transport.opendata.ch</a> ·
            Map: swisstopo
          </p>
        </div>
      </div>
    </div>
  );
}
