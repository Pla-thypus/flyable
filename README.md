# Flyable? — Swiss Paragliding Takeoff Planner

Given where you are, when you can leave, and how fast you hike: **which takeoffs will have flyable wind when you actually arrive?**

Region: Zürich · Glarus · Central Switzerland (191 sites).

## How it works

- **Takeoffs** from [ParaglidingEarth](https://paraglidingearth.com) (CC BY-SA) — launch-direction ratings, altitude, hike & fly flags. Hand corrections go in `src/data/overrides.json`.
- **Forecast**: MeteoSwiss ICON (CH1 1 km / CH2 blend) via [Open-Meteo](https://open-meteo.com), hourly wind/gusts/precipitation for 2 days.
- **Transit**: [transport.opendata.ch](https://transport.opendata.ch) journey planner incl. cablecars, plus a precomputed takeoff↔station table (`src/data/stops.json`).
- **Hike times**: DIN 33466 / SAC formula with real station elevations, scaled by your pace (0.5×/1×/2×).
- The scoring engine is a pure module: `src/engine/flyability.ts` (unit-tested).

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine unit tests
npm run build      # production build → dist/
```

`?mock=1` runs on deterministic fake data (offline dev); add `&start=1` to exercise planning mode.

## Deploy

Cloudflare Pages: framework preset **Vite**, build `npm run build`, output `dist`. Every push to `main` auto-deploys.

## Disclaimer

Decision support only — 10 m model wind cannot capture ridge compression, valley wind systems or föhn. Always verify conditions on site before launching.
