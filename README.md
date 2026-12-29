# CaddieLab

A personal, local-first golf GPS + shot tracker + strokes-gained app. React + TypeScript + Leaflet.
All data lives in your browser's localStorage (export/import JSON from Home → Settings).

## Run it

```
npm install
npm run dev            # http://localhost:5173
npm run dev -- --host  # also reachable from your phone on the same Wi-Fi
```

GPS on a phone needs HTTPS (browsers block geolocation on plain http except `localhost`).
Easiest: `npm run build` and host `dist/` on any static HTTPS host, or use a tunnel (e.g. `cloudflared`).

## Features

**In-round**
- Satellite hole view, auto-rotated so the tee is at the bottom and the green at the top
- Draggable ball, target and pin; distance on each leg (ball → target → pin)
- Front / center / back to the green, computed from the real green outline when available
- "Plays like" distance with toggles for elevation and wind/temperature, with a breakdown
- Club suggestion from *your* average distances (defaults until you've 3+ shots per club)
- Live weather (wind arrow relative to the hole)
- Shot tracking: pick club and lie (auto-detected from OSM fairway/bunker/green polygons), "Hit", then GPS or a map tap marks where it finished
- Penalties: OB / lost (stroke and distance, ball goes back), penalty area / unplayable (+1, drop)
- Putting: number of putts + first-putt distance; chip-ins via "Holed"
- Live per-shot and per-hole strokes gained; scorecard with birdie/bogey markings, FIR, GIR, penalties
- Quick-score mode for holes you don't want to track shot by shot

**Post-round and trends**
- Score, SG total, putts, fairways, GIR, scrambling, penalties, scoring mix
- SG by category (off the tee, approach, around the green, putting) and SG by hole
- Best/costliest shots, full shot-by-shot table
- Multi-round trends: SG per 18 by category, score to par, club distances, putting by distance bucket

**Courses**
- Import from OpenStreetMap (search by name or "near me"): holes, par, handicap, greens, bunkers, water
- Manual course builder (tap tee, tap green, per hole) for courses OSM doesn't cover
- Built-in demo course

## Data sources (all free, no API keys)
| What | Source |
|---|---|
| Satellite imagery | Esri World Imagery |
| Course geometry | OpenStreetMap via Overpass API; search via Nominatim |
| Weather | Open-Meteo forecast API |
| Elevation | Open-Meteo elevation API (Copernicus GLO-90 DEM) |

## What is approximate (read this)
- **SG baseline**: approximate PGA Tour expected-strokes values after Mark Broadie's published tables, typed in from memory of those tables. They are not an official dataset. Treat SG to about ±0.05 per shot. Amateur SG vs Tour is negative by design. The *category split* is the useful signal.
- **Plays-like**: rules of thumb, not ball-flight physics. +1 yd per yd of rise; +1%/mph headwind and −0.5%/mph tailwind; −1% per 10 °F above 70 °F.
- **Elevation** is a ~90 m grid: fine for an uphill hole, blind to green contours.
- **Phone GPS** is good to roughly ±3–5 m, so a shot-start position (and therefore SG) inherits that error.
- **Putting SG** uses only first-putt distance and putt count. That is exact for the putting total, but it doesn't grade individual putts.

## Code map
- `src/lib/sg.ts`: strokes-gained engine, baseline tables, round and hole stats
- `src/lib/weather.ts`: weather, elevation, plays-like
- `src/lib/osm.ts`: OpenStreetMap course import
- `src/components/HoleMap.tsx`: the interactive map
- `src/views/PlayView.tsx`: the in-round screen
- `src/views/RoundAnalytics.tsx`, `src/views/StatsView.tsx`: analytics
