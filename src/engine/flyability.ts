// Flyability engine v1 — pure module, no I/O.
// Conservative defaults; thresholds become user-configurable in a later phase.

export type SectorRating = 0 | 1 | 2; // 0 = unsuitable, 1 = possible, 2 = good

export interface Orientations {
  N: SectorRating; NE: SectorRating; E: SectorRating; SE: SectorRating;
  S: SectorRating; SW: SectorRating; W: SectorRating; NW: SectorRating;
}

export interface Takeoff {
  id: string;
  name: string;
  lat: number;
  lng: number;
  altitude: number | null;
  orientations: Orientations;
  hikeAndFly: boolean;
  thermals: boolean;
  soaring: boolean;
  xc: boolean;
  description?: string;
  link: string;
}

export interface WindSample {
  time: string;          // ISO timestamp
  windSpeed: number;     // km/h, 10 m mean
  windDirection: number; // degrees, meteorological (wind FROM)
  windGusts: number;     // km/h
  precipitation: number; // mm
}

export type Status = 'good' | 'marginal' | 'nogo' | 'unknown';

export interface Assessment {
  status: Status;
  reasons: string[];
}

export const THRESHOLDS = {
  calmWind: 5,        // below this, launch direction barely matters
  meanGood: 20,       // km/h (default; scales with personal tolerance)
  meanMarginal: 28,   // km/h; above = no-go (default = tolerance)
  gustMax: 35,        // km/h; above = no-go (default; scales with tolerance)
  gustSpreadMarginal: 15, // gusts minus mean
  precipNoGo: 0.1,    // mm/h
} as const;

export interface AssessOptions {
  /** Personal max mean wind (km/h) the pilot can launch in. Default 28. */
  maxWind?: number;
}

/** Derive speed thresholds from a personal wind tolerance. */
export function speedThresholds(maxWind?: number) {
  const marginal = maxWind ?? THRESHOLDS.meanMarginal;
  return {
    meanGood: Math.round(Math.min(THRESHOLDS.meanGood, marginal * 0.75)),
    meanMarginal: marginal,
    gustMax: Math.min(marginal + 10, 40),
  };
}

export const SECTORS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Sector = (typeof SECTORS)[number];

/** Tolerance beyond the 22.5° half-sector for counting the adjacent sector too. */
export const BOUNDARY_BLEND_DEG = 15;

/** Meteorological direction (degrees FROM) → 8-wind sector. */
export function directionToSector(deg: number): Sector {
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return SECTORS[idx];
}

function angularDistance(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
}

/**
 * Effective launch rating for a wind direction, with boundary blending:
 * near a sector boundary (within 22.5° + BOUNDARY_BLEND_DEG of the adjacent
 * sector's center) the better of the two sector ratings applies —
 * 282° at a NW-rated site should not count as a hard W no-go.
 */
export function directionRating(
  o: Orientations,
  deg: number,
): { rating: SectorRating; label: string } {
  const primary = directionToSector(deg);
  let rating = o[primary];
  let label: string = primary;
  for (const s of SECTORS) {
    if (s === primary) continue;
    const center = SECTORS.indexOf(s) * 45;
    if (angularDistance(deg, center) <= 22.5 + BOUNDARY_BLEND_DEG && o[s] > rating) {
      rating = o[s];
      label = `${primary}/${s}`;
    }
  }
  return { rating, label };
}

function worst(a: Status, b: Status): Status {
  const order: Status[] = ['good', 'marginal', 'nogo'];
  return order[Math.max(order.indexOf(a), order.indexOf(b))];
}

/** Assess one takeoff against one wind/weather sample. */
export function assess(takeoff: Takeoff, sample: WindSample, opts?: AssessOptions): Assessment {
  const limits = speedThresholds(opts?.maxWind);
  const reasons: string[] = [];
  let status: Status = 'good';
  let directionUnknown = false;

  const { windSpeed, windDirection, windGusts, precipitation } = sample;
  const { rating, label } = directionRating(takeoff.orientations, windDirection);
  const noDirectionData = SECTORS.every((s) => takeoff.orientations[s] === 0);

  // Precipitation
  if (precipitation >= THRESHOLDS.precipNoGo) {
    reasons.push(`Precipitation (${precipitation.toFixed(1)} mm/h)`);
    status = 'nogo';
  }

  // Direction
  if (noDirectionData) {
    reasons.push('No launch-direction data for this site');
    directionUnknown = true;
  } else if (windSpeed <= THRESHOLDS.calmWind) {
    reasons.push(`Nearly calm (${Math.round(windSpeed)} km/h) — direction uncritical`);
  } else if (rating === 2) {
    reasons.push(`Wind from ${label} (${Math.round(windDirection)}°) — rated good for this site`);
  } else if (rating === 1) {
    reasons.push(`Wind from ${label} (${Math.round(windDirection)}°) — only rated "possible" here`);
    status = worst(status, 'marginal');
  } else {
    reasons.push(`Wind from ${label} (${Math.round(windDirection)}°) — site does not face this direction`);
    status = worst(status, 'nogo');
  }

  // Mean speed
  if (windSpeed > limits.meanMarginal) {
    reasons.push(`Too strong for you: ${Math.round(windSpeed)} km/h mean (your limit ${limits.meanMarginal})`);
    status = worst(status, 'nogo');
  } else if (windSpeed > limits.meanGood) {
    reasons.push(`Strong: ${Math.round(windSpeed)} km/h mean`);
    status = worst(status, 'marginal');
  }

  // Gusts
  if (windGusts > limits.gustMax) {
    reasons.push(`Gusts ${Math.round(windGusts)} km/h`);
    status = worst(status, 'nogo');
  } else if (windGusts - windSpeed > THRESHOLDS.gustSpreadMarginal) {
    reasons.push(`Gusty: spread ${Math.round(windGusts - windSpeed)} km/h over mean`);
    status = worst(status, 'marginal');
  }

  if (directionUnknown && status !== 'nogo') {
    return { status: 'unknown', reasons };
  }
  return { status, reasons };
}

// ---------------------------------------------------------------------------
// Hiking time (DIN 33466 / SAC formula) and arrival-time assessment
// ---------------------------------------------------------------------------

export const TRAIL_FACTOR = 1.25; // crow-flies → trail distance estimate

/**
 * Hiking time in minutes from a station to a takeoff.
 * DIN 33466: horizontal at 4 km/h, ascent at 300 m/h, descent at 500 m/h;
 * total = larger component + half the smaller.
 * `speedFactor`: 0.5 = half speed, 1 = normal, 2 = double (trail-runner) pace.
 */
export function hikeMinutes(
  crowfliesM: number,
  stationElev: number | null,
  takeoffElev: number | null,
  speedFactor: number,
): number {
  const horizontalH = (crowfliesM * TRAIL_FACTOR) / 4000;
  let verticalH = 0;
  if (stationElev != null && takeoffElev != null) {
    const dz = takeoffElev - stationElev;
    verticalH = dz >= 0 ? dz / 300 : -dz / 500;
  } else {
    // No elevation data: assume a moderate climb proportional to distance
    verticalH = horizontalH * 0.5;
  }
  const hours = Math.max(horizontalH, verticalH) + Math.min(horizontalH, verticalH) / 2;
  return Math.round((hours * 60) / speedFactor);
}

/** Hourly forecast series for one location. */
export interface Timeline {
  time: string[];
  windSpeed: number[];
  windDirection: number[];
  windGusts: number[];
  precipitation: number[];
}

/** Sample the timeline at the hour closest to `when`; null outside the horizon. */
export function sampleAtTime(tl: Timeline, when: Date): WindSample | null {
  if (!tl.time.length) return null;
  const target = when.getTime();
  let best = -1;
  let bestDiff = Infinity;
  for (let i = 0; i < tl.time.length; i++) {
    const diff = Math.abs(Date.parse(tl.time[i]) - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  }
  if (best < 0 || bestDiff > 90 * 60 * 1000) return null; // >1.5 h outside horizon
  return {
    time: tl.time[best],
    windSpeed: tl.windSpeed[best],
    windDirection: tl.windDirection[best],
    windGusts: tl.windGusts[best],
    precipitation: tl.precipitation[best],
  };
}

/** Assess a takeoff at a specific time; 'unknown' beyond the forecast horizon. */
export function assessAtTime(
  takeoff: Takeoff,
  tl: Timeline,
  when: Date,
  opts?: AssessOptions,
): Assessment {
  const sample = sampleAtTime(tl, when);
  if (!sample) {
    return { status: 'unknown', reasons: ['Arrival is beyond the forecast horizon'] };
  }
  return assess(takeoff, sample, opts);
}

/** "45min" / "1h05min" */
export function fmtDuration(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m}min`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}min`;
}

/** Human-readable summary of a site's launchable directions. */
export function launchableSummary(o: Orientations): string {
  const good = SECTORS.filter((s) => o[s] === 2);
  const possible = SECTORS.filter((s) => o[s] === 1);
  const parts: string[] = [];
  if (good.length) parts.push(`good: ${good.join(', ')}`);
  if (possible.length) parts.push(`possible: ${possible.join(', ')}`);
  return parts.length ? parts.join(' · ') : 'no direction data';
}
