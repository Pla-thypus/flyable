import type { Timeline, WindSample } from '../engine/flyability';
import { sampleAtTime } from '../engine/flyability';

interface SiteRef {
  id: string;
  lat: number;
  lng: number;
}

interface OpenMeteoHourly {
  time: string[];
  wind_speed_10m: number[];
  wind_direction_10m: number[];
  wind_gusts_10m: number[];
  precipitation: number[];
}

interface OpenMeteoLocation {
  hourly: OpenMeteoHourly;
}

// MeteoSwiss ICON runs through Open-Meteo's generic forecast endpoint with a
// models= selector ("seamless" = ICON-CH1 1 km blended into CH2 beyond 33 h).
const BASE = 'https://api.open-meteo.com/v1/forecast';
const MODELS = 'meteoswiss_icon_seamless';
const CHUNK = 50;

export function isMockMode(): boolean {
  return new URLSearchParams(window.location.search).has('mock');
}

/**
 * Fetch hourly wind/precipitation timelines (2 days, MeteoSwiss ICON via
 * Open-Meteo) for every site. Batched: many coordinates per request.
 */
export async function fetchTimelines(sites: SiteRef[]): Promise<Map<string, Timeline>> {
  if (isMockMode()) return mockTimelines(sites);
  const result = new Map<string, Timeline>();

  for (let start = 0; start < sites.length; start += CHUNK) {
    const chunk = sites.slice(start, start + CHUNK);
    const params = new URLSearchParams({
      latitude: chunk.map((s) => s.lat.toFixed(4)).join(','),
      longitude: chunk.map((s) => s.lng.toFixed(4)).join(','),
      hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation',
      forecast_days: '2',
      timezone: 'Europe/Zurich',
      wind_speed_unit: 'kmh',
      models: MODELS,
    });
    const res = await fetch(`${BASE}?${params}`);
    if (!res.ok) throw new Error(`Forecast API ${res.status}`);
    const data: OpenMeteoLocation | OpenMeteoLocation[] = await res.json();
    const locations = Array.isArray(data) ? data : [data];
    locations.forEach((loc, i) => {
      const site = chunk[i];
      if (!site || !loc?.hourly?.time?.length) return;
      result.set(site.id, {
        time: loc.hourly.time,
        windSpeed: loc.hourly.wind_speed_10m,
        windDirection: loc.hourly.wind_direction_10m,
        windGusts: loc.hourly.wind_gusts_10m,
        precipitation: loc.hourly.precipitation,
      });
    });
  }
  return result;
}

export function currentSample(tl: Timeline): WindSample | null {
  return sampleAtTime(tl, new Date());
}

/** Deterministic fake timelines for offline dev/tests (?mock=1). */
export function mockTimelines(sites: SiteRef[]): Map<string, Timeline> {
  const map = new Map<string, Timeline>();
  const start = new Date();
  start.setMinutes(0, 0, 0);
  sites.forEach((s, i) => {
    const tl: Timeline = { time: [], windSpeed: [], windDirection: [], windGusts: [], precipitation: [] };
    for (let h = 0; h < 48; h++) {
      const t = new Date(start.getTime() + h * 3600_000);
      tl.time.push(t.toISOString());
      const speed = 3 + ((i * 7 + h * 3) % 28);
      tl.windSpeed.push(speed);
      tl.windDirection.push((i * 53 + h * 15) % 360);
      tl.windGusts.push(speed + ((i + h) % 3) * 9);
      tl.precipitation.push((i + h) % 13 === 0 ? 0.4 : 0);
    }
    map.set(s.id, tl);
  });
  return map;
}
