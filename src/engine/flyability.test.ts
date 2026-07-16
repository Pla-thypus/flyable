import { describe, expect, it } from 'vitest';
import { assess, directionToSector, type Orientations, type Takeoff, type WindSample } from './flyability';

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
