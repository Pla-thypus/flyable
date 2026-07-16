import type { WindSample } from '../engine/flyability';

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

const BASE = 'https://api.open-meteo.com/v1/meteoswiss';
const CHUNK = 50;

/** Index of the hourly slot covering "now" (times are local, Europe/Zurich). */
function currentHourIndex(times: string[]): number {
  const now = Date.now();
  let idx = 0;
  for (let i = 0; i < times.length; i++) {
    if (Date.parse(times[i]) <= now) idx = i;
    else break;
  }
  return idx;
}

function sampleAt(hourly: OpenMeteoHourly, i: number): WindSample {
  return {
    time: hourly.time[i],
    windSpeed: hourly.wind_speed_10m[i],
    windDirection: hourly.wind_direction_10m[i],
    windGusts: hourly.wind_gusts_10m[i],
    precipitation: hourly.precipitation[i],
  };
}

/**
 * Fetch the current-hour wind sample for every site.
 * Batched: many coordinates per request (MeteoSwiss ICON via Open-Meteo).
 */
export async function fetchCurrentSamples(sites: SiteRef[]): Promise<Map<string, WindSample>> {
  const result = new Map<string, WindSample>();

  for (let start = 0; start < sites.length; start += CHUNK) {
    const chunk = sites.slice(start, start + CHUNK);
    const params = new URLSearchParams({
      latitude: chunk.map((s) => s.lat.toFixed(4)).join(','),
      longitude: chunk.map((s) => s.lng.toFixed(4)).join(','),
      hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation',
      forecast_days: '1',
      timezone: 'Europe/Zurich',
      wind_speed_unit: 'kmh',
    });
    const res = await fetch(`${BASE}?${params}`);
    if (!res.ok) throw new Error(`Forecast API ${res.status}`);
    const data: OpenMeteoLocation | OpenMeteoLocation[] = await res.json();
    const locations = Array.isArray(data) ? data : [data];
    locations.forEach((loc, i) => {
      const site = chunk[i];
      if (!site || !loc?.hourly?.time?.length) return;
      result.set(site.id, sampleAt(loc.hourly, currentHourIndex(loc.hourly.time)));
    });
  }
  return result;
}

/** Deterministic fake samples for offline dev/tests (?mock=1). */
export function mockSamples(sites: SiteRef[]): Map<string, WindSample> {
  const map = new Map<string, WindSample>();
  sites.forEach((s, i) => {
    const speed = 3 + ((i * 7) % 28);
    map.set(s.id, {
      time: new Date().toISOString(),
      windSpeed: speed,
      windDirection: (i * 53) % 360,
      windGusts: speed + (i % 3) * 9,
      precipitation: i % 13 === 0 ? 0.4 : 0,
    });
  });
  return map;
}
