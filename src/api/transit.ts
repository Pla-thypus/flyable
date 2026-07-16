import { isMockMode } from './forecast';

const BASE = 'https://transport.opendata.ch/v1';

export interface Stop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  distM?: number;
}

export interface Connection {
  departure: string; // ISO
  arrival: string;   // ISO
  durationMin: number;
  transfers: number;
  legs: string[];    // e.g. ["S 15:27 Luzern", "PB 16:40 Brunni-Bahnen"]
}

interface RawLocation {
  id: string | null;
  name: string;
  distance?: number | null;
  coordinate: { x: number | null; y: number | null };
}

interface RawSection {
  journey?: { category?: string; name?: string } | null;
  departure?: { station?: { name?: string }; departure?: string };
  arrival?: { station?: { name?: string }; arrival?: string };
  walk?: unknown;
}

interface RawConnection {
  from: { departure: string };
  to: { arrival: string };
  duration: string; // "00d01:19:00"
  transfers: number;
  sections: RawSection[];
}

// --- polite client: sequential queue + cache (transport.opendata.ch is rate-limited)

const GAP_MS = 350;
let queue: Promise<unknown> = Promise.resolve();
const cache = new Map<string, unknown>();

function enqueue<T>(key: string, job: () => Promise<T>): Promise<T> {
  if (cache.has(key)) return Promise.resolve(cache.get(key) as T);
  const next = queue.then(async () => {
    if (cache.has(key)) return cache.get(key) as T;
    const value = await job();
    cache.set(key, value);
    await new Promise((r) => setTimeout(r, GAP_MS));
    return value;
  });
  queue = next.catch(() => undefined);
  return next as Promise<T>;
}

function parseLocations(data: { stations: RawLocation[] }): Stop[] {
  return (data.stations ?? [])
    .filter((s) => s.id != null && s.coordinate?.x != null)
    .map((s) => ({
      id: String(s.id),
      name: s.name,
      lat: s.coordinate.x as number,
      lng: s.coordinate.y as number,
      distM: s.distance == null ? undefined : Math.round(s.distance),
    }));
}

const MOCK_STOPS: Stop[] = [
  { id: '8505000', name: 'Luzern', lat: 47.0502, lng: 8.3093 },
  { id: '8503000', name: 'Zürich HB', lat: 47.3779, lng: 8.5403 },
  { id: '8509002', name: 'Glarus', lat: 47.0407, lng: 9.0666 },
];

/** Search stops by name (for the start-point picker). */
export async function searchStops(query: string): Promise<Stop[]> {
  if (query.trim().length < 2) return [];
  if (isMockMode()) {
    return MOCK_STOPS.filter((s) => s.name.toLowerCase().includes(query.toLowerCase()));
  }
  return enqueue(`q:${query}`, async () => {
    const res = await fetch(`${BASE}/locations?type=station&query=${encodeURIComponent(query)}`);
    if (!res.ok) throw new Error(`locations ${res.status}`);
    return parseLocations(await res.json()).slice(0, 8);
  });
}

/** Nearest stops to a coordinate (for "use my location"). */
export async function nearestStops(lat: number, lng: number): Promise<Stop[]> {
  if (isMockMode()) return MOCK_STOPS;
  return enqueue(`xy:${lat.toFixed(4)},${lng.toFixed(4)}`, async () => {
    const res = await fetch(`${BASE}/locations?type=station&x=${lat}&y=${lng}`);
    if (!res.ok) throw new Error(`locations ${res.status}`);
    return parseLocations(await res.json());
  });
}

function parseDurationMin(d: string): number {
  const m = d.match(/(\d+)d(\d+):(\d+):/);
  if (!m) return 0;
  return Number(m[1]) * 1440 + Number(m[2]) * 60 + Number(m[3]);
}

/**
 * Best connection from a stop to a stop, departing at/after `departAfter`.
 * Cached per origin/destination/quarter-hour.
 */
export async function fetchConnection(
  fromId: string,
  toId: string,
  departAfter: Date,
): Promise<Connection | null> {
  if (isMockMode()) return mockConnection(departAfter);
  const q = new Date(Math.ceil(departAfter.getTime() / 900_000) * 900_000);
  const key = `c:${fromId}>${toId}@${q.toISOString().slice(0, 16)}`;
  return enqueue(key, async () => {
    const date = q.toISOString().slice(0, 10);
    const time = q.toTimeString().slice(0, 5);
    const res = await fetch(
      `${BASE}/connections?from=${fromId}&to=${toId}&date=${date}&time=${time}&limit=1`,
    );
    if (!res.ok) throw new Error(`connections ${res.status}`);
    const data: { connections: RawConnection[] } = await res.json();
    const c = data.connections?.[0];
    if (!c) return null;
    const legs = (c.sections ?? [])
      .filter((s) => s.journey)
      .map((s) => {
        const cat = s.journey?.category ?? '?';
        const at = s.departure?.departure?.slice(11, 16) ?? '';
        const st = s.departure?.station?.name ?? '';
        return `${cat} ${at} ${st}`.trim();
      });
    return {
      departure: c.from.departure,
      arrival: c.to.arrival,
      durationMin: parseDurationMin(c.duration),
      transfers: c.transfers,
      legs,
    };
  });
}

function mockConnection(departAfter: Date): Connection {
  const dep = new Date(Math.ceil(departAfter.getTime() / 900_000) * 900_000);
  const arr = new Date(dep.getTime() + 55 * 60_000);
  return {
    departure: dep.toISOString(),
    arrival: arr.toISOString(),
    durationMin: 55,
    transfers: 1,
    legs: [`S ${dep.toISOString().slice(11, 16)} Mock City`, 'PB mock cablecar'],
  };
}
