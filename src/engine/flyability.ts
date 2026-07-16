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
  meanGood: 20,       // km/h
  meanMarginal: 28,   // km/h; above = no-go
  gustMax: 35,        // km/h; above = no-go
  gustSpreadMarginal: 15, // gusts minus mean
  precipNoGo: 0.1,    // mm/h
} as const;

export const SECTORS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Sector = (typeof SECTORS)[number];

/** Meteorological direction (degrees FROM) → 8-wind sector. */
export function directionToSector(deg: number): Sector {
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return SECTORS[idx];
}

function worst(a: Status, b: Status): Status {
  const order: Status[] = ['good', 'marginal', 'nogo'];
  return order[Math.max(order.indexOf(a), order.indexOf(b))];
}

/** Assess one takeoff against one wind/weather sample. */
export function assess(takeoff: Takeoff, sample: WindSample): Assessment {
  const reasons: string[] = [];
  let status: Status = 'good';
  let directionUnknown = false;

  const { windSpeed, windDirection, windGusts, precipitation } = sample;
  const sector = directionToSector(windDirection);
  const rating = takeoff.orientations[sector];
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
    reasons.push(`Wind from ${sector} (${Math.round(windDirection)}°) — rated good for this site`);
  } else if (rating === 1) {
    reasons.push(`Wind from ${sector} (${Math.round(windDirection)}°) — only rated "possible" here`);
    status = worst(status, 'marginal');
  } else {
    reasons.push(`Wind from ${sector} (${Math.round(windDirection)}°) — site does not face this direction`);
    status = worst(status, 'nogo');
  }

  // Mean speed
  if (windSpeed > THRESHOLDS.meanMarginal) {
    reasons.push(`Too strong: ${Math.round(windSpeed)} km/h mean`);
    status = worst(status, 'nogo');
  } else if (windSpeed > THRESHOLDS.meanGood) {
    reasons.push(`Strong: ${Math.round(windSpeed)} km/h mean`);
    status = worst(status, 'marginal');
  }

  // Gusts
  if (windGusts > THRESHOLDS.gustMax) {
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

/** Human-readable summary of a site's launchable directions. */
export function launchableSummary(o: Orientations): string {
  const good = SECTORS.filter((s) => o[s] === 2);
  const possible = SECTORS.filter((s) => o[s] === 1);
  const parts: string[] = [];
  if (good.length) parts.push(`good: ${good.join(', ')}`);
  if (possible.length) parts.push(`possible: ${possible.join(', ')}`);
  return parts.length ? parts.join(' · ') : 'no direction data';
}
