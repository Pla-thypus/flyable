import type { Takeoff, Timeline, Assessment, Status } from '../engine/flyability';
import { assessAtTime, hikeMinutes } from '../engine/flyability';
import type { Stop, Connection } from '../api/transit';

export interface AccessStop extends Stop {
  elevM?: number;
}

export interface PlanInputs {
  start: Stop;               // chosen starting stop
  readyInMin: number;        // "I can leave in X minutes"
  hikeSpeedFactor: number;   // 0.5 | 1 | 2
  maxWind?: number;          // personal wind tolerance (km/h)
}

export interface SitePlan {
  takeoff: Takeoff;
  stop: AccessStop | null;   // chosen access stop (nearest hikeable)
  hikeMin: number | null;
  transitMin: number | null; // null until a real connection is fetched
  connection: Connection | null;
  eta: Date | null;
  rough: boolean;            // true while transit is estimated, not queried
  assessment: Assessment;
}

const ROUGH_SPEED_KMH = 35;  // avg door-to-door public transport incl. waits
const ROUGH_OVERHEAD_MIN = 15;

export function crowfliesKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const x = dLng * Math.cos(((aLat + bLat) * Math.PI) / 360);
  return R * Math.sqrt(dLat * dLat + x * x);
}

/** Pick the access stop with the shortest hike (elevation-aware when known). */
export function bestStop(
  takeoff: Takeoff,
  stops: AccessStop[],
  speedFactor: number,
): { stop: AccessStop; hikeMin: number } | null {
  let best: { stop: AccessStop; hikeMin: number } | null = null;
  for (const s of stops) {
    const hike = hikeMinutes(s.distM ?? 0, s.elevM ?? null, takeoff.altitude, speedFactor);
    if (!best || hike < best.hikeMin) best = { stop: s, hikeMin: hike };
  }
  return best;
}

/**
 * Build a rough plan for one takeoff: estimated transit (crow-flies heuristic)
 * + hike, and the flyability assessment at the estimated arrival time.
 */
export function roughPlan(
  takeoff: Takeoff,
  stops: AccessStop[],
  timeline: Timeline | undefined,
  inputs: PlanInputs,
  now: Date,
): SitePlan {
  const chosen = bestStop(takeoff, stops, inputs.hikeSpeedFactor);
  if (!chosen || !timeline) {
    return {
      takeoff, stop: chosen?.stop ?? null, hikeMin: chosen?.hikeMin ?? null,
      transitMin: null, connection: null, eta: null, rough: true,
      assessment: {
        status: 'unknown',
        reasons: [chosen ? 'No forecast data' : 'No public transport stop within 4.5 km'],
      },
    };
  }
  const distKm = crowfliesKm(inputs.start.lat, inputs.start.lng, chosen.stop.lat, chosen.stop.lng);
  const transitMin = Math.round((distKm / ROUGH_SPEED_KMH) * 60 + ROUGH_OVERHEAD_MIN);
  const eta = new Date(now.getTime() + (inputs.readyInMin + transitMin + chosen.hikeMin) * 60_000);
  return {
    takeoff, stop: chosen.stop, hikeMin: chosen.hikeMin,
    transitMin, connection: null, eta, rough: true,
    assessment: assessAtTime(takeoff, timeline, eta, { maxWind: inputs.maxWind }),
  };
}

/** Upgrade a rough plan with a real queried connection. */
export function refinePlan(
  plan: SitePlan,
  connection: Connection | null,
  timeline: Timeline | undefined,
  maxWind?: number,
): SitePlan {
  if (!connection || !plan.stop || plan.hikeMin == null || !timeline) {
    return { ...plan, rough: true };
  }
  const eta = new Date(Date.parse(connection.arrival) + plan.hikeMin * 60_000);
  return {
    ...plan,
    connection,
    transitMin: connection.durationMin,
    eta,
    rough: false,
    assessment: assessAtTime(plan.takeoff, timeline, eta, { maxWind }),
  };
}

/** Total door-to-launch travel time in minutes (transit + hike). */
export function totalTravelMin(p: SitePlan): number | null {
  if (p.transitMin == null || p.hikeMin == null) return null;
  return p.transitMin + p.hikeMin;
}

const STATUS_RANK: Record<Status, number> = { good: 0, marginal: 1, unknown: 2, nogo: 3 };

/** Sort: best status first, then earliest arrival. */
export function comparePlans(a: SitePlan, b: SitePlan): number {
  const s = STATUS_RANK[a.assessment.status] - STATUS_RANK[b.assessment.status];
  if (s !== 0) return s;
  return (a.eta?.getTime() ?? Infinity) - (b.eta?.getTime() ?? Infinity);
}
