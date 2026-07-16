import { describe, expect, it } from 'vitest';
import {
  assess, assessAtTime, directionRating, directionToSector, hikeMinutes,
  type Orientations, type Takeoff, type Timeline, type WindSample,
} from './flyability';

const orient = (partial: Partial<Orientations>): Orientations => ({
  N: 0, NE: 0, E: 0, SE: 0, S: 0, SW: 0, W: 0, NW: 0,
  ...partial,
});

const site = (o: Partial<Orientations>): Takeoff => ({
  id: 't1',
  name: 'Test',
  lat: 47,
  lng: 8.5,
  altitude: 1500,
  orientations: orient(o),
  hikeAndFly: false,
  thermals: true,
  soaring: true,
  xc: true,
  link: '',
});

const wind = (partial: Partial<WindSample>): WindSample => ({
  time: '2026-07-16T14:00',
  windSpeed: 10,
  windDirection: 270,
  windGusts: 14,
  precipitation: 0,
  ...partial,
});

describe('directionToSector', () => {
  it('maps degrees to 8-wind sectors', () => {
    expect(directionToSector(0)).toBe('N');
    expect(directionToSector(350)).toBe('N');
    expect(directionToSector(45)).toBe('NE');
    expect(directionToSector(90)).toBe('E');
    expect(directionToSector(270)).toBe('W');
    expect(directionToSector(315)).toBe('NW');
    expect(directionToSector(292)).toBe('W'); // 292° is 22° from W, 23° from NW
    expect(directionToSector(293)).toBe('NW'); // rounds to nearest sector
  });
});

describe('assess', () => {
  it('good: moderate wind in a good sector', () => {
    const a = assess(site({ W: 2, NW: 2 }), wind({ windSpeed: 15, windDirection: 270, windGusts: 20 }));
    expect(a.status).toBe('good');
  });

  it('nogo: wind from an unsuitable direction', () => {
    const a = assess(site({ W: 2 }), wind({ windDirection: 90 }));
    expect(a.status).toBe('nogo');
  });

  it('marginal: direction only rated possible', () => {
    const a = assess(site({ W: 2, SW: 1 }), wind({ windDirection: 225 }));
    expect(a.status).toBe('marginal');
  });

  it('nogo: mean wind too strong even in good sector', () => {
    const a = assess(site({ W: 2 }), wind({ windSpeed: 32, windGusts: 34 }));
    expect(a.status).toBe('nogo');
  });

  it('marginal: strong but launchable mean wind', () => {
    const a = assess(site({ W: 2 }), wind({ windSpeed: 24, windGusts: 27 }));
    expect(a.status).toBe('marginal');
  });

  it('nogo: gusts over limit', () => {
    const a = assess(site({ W: 2 }), wind({ windSpeed: 18, windGusts: 40 }));
    expect(a.status).toBe('nogo');
  });

  it('marginal: large gust spread', () => {
    const a = assess(site({ W: 2 }), wind({ windSpeed: 10, windGusts: 27 }));
    expect(a.status).toBe('marginal');
  });

  it('nogo: precipitation', () => {
    const a = assess(site({ W: 2 }), wind({ precipitation: 0.5 }));
    expect(a.status).toBe('nogo');
  });

  it('good: nearly calm, direction uncritical', () => {
    const a = assess(site({ W: 2 }), wind({ windSpeed: 3, windGusts: 5, windDirection: 90 }));
    expect(a.status).toBe('good');
  });

  it('unknown: site without direction data, weather otherwise fine', () => {
    const a = assess(site({}), wind({}));
    expect(a.status).toBe('unknown');
  });

  it('nogo beats unknown: no direction data but raining', () => {
    const a = assess(site({}), wind({ precipitation: 1 }));
    expect(a.status).toBe('nogo');
  });
});

describe('directionRating boundary blending', () => {
  it('282° at a NW-only site counts as NW (within blend tolerance)', () => {
    const r = directionRating(orient({ NW: 2 }), 282);
    expect(r.rating).toBe(2);
    expect(r.label).toBe('W/NW');
  });

  it('270° at a NW-only site stays no-go (outside tolerance)', () => {
    const r = directionRating(orient({ NW: 2 }), 270);
    expect(r.rating).toBe(0);
  });

  it('blend never downgrades: 282° at a W-good site stays good', () => {
    const r = directionRating(orient({ W: 2, NW: 0 }), 282);
    expect(r.rating).toBe(2);
    expect(r.label).toBe('W');
  });

  it('assess uses the blended rating', () => {
    const a = assess(site({ NW: 2 }), wind({ windDirection: 282, windSpeed: 15, windGusts: 18 }));
    expect(a.status).toBe('good');
  });
});

describe('hikeMinutes (DIN 33466)', () => {
  it('600 m ascent over 2 km crow-flies ≈ 2h20 at normal pace', () => {
    // horiz: 2.5 km trail / 4 = 0.625 h; vert: 600/300 = 2 h → 2 + 0.3125 h ≈ 139 min
    expect(hikeMinutes(2000, 1000, 1600, 1)).toBe(139);
  });

  it('speed factor halves/doubles the time', () => {
    // unrounded base is 138.75 min
    expect(hikeMinutes(2000, 1000, 1600, 2)).toBe(69);
    expect(hikeMinutes(2000, 1000, 1600, 0.5)).toBe(278);
  });

  it('station above takeoff counts gentler descent time', () => {
    const down = hikeMinutes(2000, 2000, 1600, 1); // 400 m down
    const up = hikeMinutes(2000, 1200, 1600, 1); // 400 m up
    expect(down).toBeLessThan(up);
  });

  it('missing elevation falls back to distance-based estimate', () => {
    expect(hikeMinutes(2000, null, 1600, 1)).toBeGreaterThan(0);
  });
});

describe('wind tolerance (maxWind option)', () => {
  it('low-tolerance pilot: 18 km/h is a no-go at maxWind 15', () => {
    const a = assess(site({ W: 2 }), wind({ windSpeed: 18, windGusts: 22 }), { maxWind: 15 });
    expect(a.status).toBe('nogo');
  });

  it('high-tolerance pilot: 30 km/h is marginal at maxWind 35', () => {
    const a = assess(site({ W: 2 }), wind({ windSpeed: 30, windGusts: 34 }), { maxWind: 35 });
    expect(a.status).toBe('marginal');
  });

  it('default behaviour unchanged without the option', () => {
    expect(assess(site({ W: 2 }), wind({ windSpeed: 15, windGusts: 18 })).status).toBe('good');
    expect(assess(site({ W: 2 }), wind({ windSpeed: 32, windGusts: 34 })).status).toBe('nogo');
  });
});

describe('assessAtTime', () => {
  const timeline = (): Timeline => {
    const t0 = Date.parse('2026-07-16T08:00:00');
    const tl: Timeline = { time: [], windSpeed: [], windDirection: [], windGusts: [], precipitation: [] };
    for (let h = 0; h < 6; h++) {
      tl.time.push(new Date(t0 + h * 3600_000).toISOString());
      tl.windSpeed.push(h < 3 ? 10 : 40); // flyable morning, storm afternoon
      tl.windDirection.push(270);
      tl.windGusts.push(h < 3 ? 14 : 55);
      tl.precipitation.push(0);
    }
    return tl;
  };

  it('same site flips good → nogo depending on arrival time', () => {
    const s = site({ W: 2 });
    expect(assessAtTime(s, timeline(), new Date('2026-07-16T09:00:00')).status).toBe('good');
    expect(assessAtTime(s, timeline(), new Date('2026-07-16T13:00:00')).status).toBe('nogo');
  });

  it('unknown beyond the forecast horizon', () => {
    const a = assessAtTime(site({ W: 2 }), timeline(), new Date('2026-07-17T10:00:00'));
    expect(a.status).toBe('unknown');
  });
});
