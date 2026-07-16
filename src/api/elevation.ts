import { isMockMode } from './forecast';

interface StationRef {
  id: string;
  lat: number;
  lng: number;
}

const CACHE_KEY = 'flyable-elev-v1';
const CHUNK = 50;

function readCache(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

/**
 * Elevation (m) per station id, via Open-Meteo's elevation API (Copernicus
 * DEM 90 m). Cached in localStorage forever — terrain doesn't move.
 */
export async function fetchStationElevations(
  stations: StationRef[],
): Promise<Map<string, number>> {
  const cache = readCache();
  const result = new Map<string, number>();

  if (isMockMode()) {
    for (const s of stations) result.set(s.id, 800); // flat mock world
    return result;
  }

  const missing = stations.filter((s) => {
    if (cache[s.id] != null) {
      result.set(s.id, cache[s.id]);
      return false;
    }
    return true;
  });

  for (let i = 0; i < missing.length; i += CHUNK) {
    const chunk = missing.slice(i, i + CHUNK);
    const params = new URLSearchParams({
      latitude: chunk.map((s) => s.lat.toFixed(5)).join(','),
      longitude: chunk.map((s) => s.lng.toFixed(5)).join(','),
    });
    try {
      const res = await fetch(`https://api.open-meteo.com/v1/elevation?${params}`);
      if (!res.ok) continue; // elevations are an enhancement, not a blocker
      const data: { elevation: number[] } = await res.json();
      chunk.forEach((s, j) => {
        const elev = data.elevation?.[j];
        if (typeof elev === 'number') {
          result.set(s.id, elev);
          cache[s.id] = elev;
        }
      });
    } catch {
      // offline / blocked: hike times fall back to distance-based estimate
    }
  }
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // storage full/unavailable — fine, we just refetch next time
  }
  return result;
}
