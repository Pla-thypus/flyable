import { useEffect, useMemo, useState } from 'react';
import MapView from './components/MapView';
import ControlsPanel from './components/ControlsPanel';
import MapControls from './components/MapControls';
import PlanList from './components/PlanList';
import takeoffsData from './data/takeoffs.json';
import stopsData from './data/stops.json';
import overridesData from './data/overrides.json';
import type { Takeoff, Assessment, Timeline } from './engine/flyability';
import { assessAtTime, sampleAtTime } from './engine/flyability';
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
const WIND_MARGIN = 3; // km/h leeway on top of the personal tolerance

export default function App() {
  const [timelines, setTimelines] = useState<Map<string, Timeline> | null>(null);
  const [elevations, setElevations] = useState<Map<string, number>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [showHnF, setShowHnF] = useState(true);
  const [start, setStart] = useState<Stop | null>(null);
  const [readyIn, setReadyIn] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [hourOffset, setHourOffset] = useState(0);
  const [maxWind, setMaxWind] = useState(28);
  const [connections, setConnections] = useState<Map<string, Connection | null>>(new Map());
  const [focusId, setFocusId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(true);
  const [baseOpacity, setBaseOpacity] = useState(0.5);
  const [showStations, setShowStations] = useState(true);
  const [recenterTick, setRecenterTick] = useState(0);

  useEffect(() => {
    fetchTimelines(TAKEOFFS).then(setTimelines).catch((e: Error) => setError(e.message));
    fetchStationElevations(ALL_STATIONS).then(setElevations).catch(() => {});
    if (isMockMode() && new URLSearchParams(window.location.search).has('start')) {
      setStart({ id: '8505000', name: 'Luzern', lat: 47.0502, lng: 8.3093 });
    }
  }, []);

  useEffect(() => setConnections(new Map()), [start?.id, readyIn, speed]);

  const now = useMemo(() => new Date(), [start?.id, readyIn, speed, hourOffset]);
  const evalDate = useMemo(
    () => new Date(now.getTime() + hourOffset * 3600_000),
    [now, hourOffset],
  );

  const stopsWithElev = useMemo(() => {
    const map: Record<string, AccessStop[]> = {};
    for (const t of TAKEOFFS) {
      map[t.id] = (STOPS[t.id] ?? []).map((s) => ({ ...s, elevM: elevations.get(s.id) }));
    }
    return map;
  }, [elevations]);

  const hnfVisible = useMemo(
    () => (showHnF ? TAKEOFFS : TAKEOFFS.filter((t) => !t.hikeAndFly)),
    [showHnF],
  );

  // --- planning mode: rough plan per site, refined where connections exist
  const plans = useMemo(() => {
    if (!start || !timelines) return null;
    const inputs = { start, readyInMin: readyIn, hikeSpeedFactor: speed, maxWind };
    const map = new Map<string, SitePlan>();
    for (const t of hnfVisible) {
      let p = roughPlan(t, stopsWithElev[t.id], timelines.get(t.id), inputs, now);
      const conn = connections.get(t.id);
      if (conn !== undefined) p = refinePlan(p, conn, timelines.get(t.id), maxWind);
      map.set(t.id, p);
    }
    return map;
  }, [start, timelines, hnfVisible, stopsWithElev, readyIn, speed, maxWind, connections, now]);

  // --- wind-tolerance visibility: hide sites blowing beyond tolerance (+margin)
  const windSpeedAt = (t: Takeoff): number | null => {
    const tl = timelines?.get(t.id);
    if (!tl) return null;
    const when = plans?.get(t.id)?.eta ?? evalDate;
    return sampleAtTime(tl, when)?.windSpeed ?? null;
  };

  const { visible, moreWithPlus5 } = useMemo(() => {
    const shown: Takeoff[] = [];
    let plus5 = 0;
    for (const t of hnfVisible) {
      const w = windSpeedAt(t);
      if (w === null || w <= maxWind + WIND_MARGIN) shown.push(t);
      else if (w <= maxWind + 5 + WIND_MARGIN) plus5++;
    }
    return { visible: shown, moreWithPlus5: plus5 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hnfVisible, timelines, plans, evalDate, maxWind]);

  const rankedPlans = useMemo(() => {
    if (!plans) return [];
    const visibleIds = new Set(visible.map((t) => t.id));
    return [...plans.values()]
      .filter((p) => p.eta !== null && visibleIds.has(p.takeoff.id))
      .sort(comparePlans)
      .slice(0, 12);
  }, [plans, visible]);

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

  const assessments = useMemo(() => {
    const map = new Map<string, Assessment>();
    if (!timelines) return map;
    for (const t of visible) {
      if (plans) {
        const p = plans.get(t.id);
        if (p) map.set(t.id, p.assessment);
      } else {
        const tl = timelines.get(t.id);
        if (tl) map.set(t.id, assessAtTime(t, tl, evalDate, { maxWind }));
      }
    }
    return map;
  }, [timelines, visible, plans, evalDate, maxWind]);

  const counts = useMemo(() => {
    const c = { good: 0, marginal: 0, nogo: 0, unknown: 0 };
    for (const t of visible) c[assessments.get(t.id)?.status ?? 'unknown']++;
    return c;
  }, [visible, assessments]);

  return (
    <div className={`app ${sheetOpen ? 'sheet-open' : 'sheet-closed'}`}>
      <MapView
        takeoffs={visible}
        assessments={assessments}
        timelines={timelines ?? new Map()}
        plans={plans}
        evalDate={evalDate}
        focusId={focusId}
        onFocused={() => setFocusId(null)}
        baseOpacity={baseOpacity}
        showStations={showStations}
        stations={ALL_STATIONS}
        recenterTick={recenterTick}
        startCoords={start ? [start.lng, start.lat] : null}
        sheetOpen={sheetOpen}
      />
      <MapControls
        opacity={baseOpacity}
        onOpacity={setBaseOpacity}
        showStations={showStations}
        onShowStations={setShowStations}
        onRecenter={() => setRecenterTick((n) => n + 1)}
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
            maxWind={maxWind}
            onMaxWind={setMaxWind}
          />
          {plans ? (
            <>
              <h2 className="plan-title">Best options</h2>
              <PlanList plans={rankedPlans} onSelect={setFocusId} moreWithPlus5={moreWithPlus5} />
            </>
          ) : (
            moreWithPlus5 > 0 && (
              <p className="tolerance-hint">
                +5 km/h wind tolerance would show <strong>{moreWithPlus5}</strong> more takeoff
                {moreWithPlus5 === 1 ? '' : 's'}.
              </p>
            )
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
