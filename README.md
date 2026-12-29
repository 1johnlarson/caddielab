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

**In-round screen**
- Full-screen map with a slim top bar (round menu · previous/next hole · score to par), a left tool rail (wind, elevation, SG map, green close-up, GPS) and a back/centre/front distance stack
- One bottom dock: club · lie · **Hit shot** · On green; on the green it becomes putts 1–4 · Hole out; when the hole is done, Next hole. Swipe the grip up for the shot list, putting detail, penalties and scorecard
- Round menu: **End round** (warns about unscored holes), Pause, map imagery, tap mode, outlines, **Delete round** (asks first)

**Strokes-gained map ("◐ SG map")**
- Shades the hole ahead by how good each spot is for your next shot: blue = better than your typical option from here, red = worse. ★ marks the best aim point in reach
- *Aim* mode averages over **your miss pattern** for the club that reaches that spot, so a spot next to water scores worse as an aim point than as a landing spot. *Landing* mode shows each spot on its own. Two rings round the target show the pattern: the inner holds about 40% of shots, the outer about 86%
- Your pattern = sideways spread and average miss (from every full swing), long/short spread and average miss (from approaches that could reach the pin), as fractions of distance. With few shots it is blended toward your all-club pattern, then a generic mid-handicap one (±7.5% sideways, ±6% long/short): your own data gets half the weight at 8 shots with a club. Each club page shows the pattern in yards
- Lies come from the course outlines (green, bunkers, water, fairway; rough elsewhere; "trees/recovery" more than 45 yd off the hole's centre line). Water = 1 penalty stroke and a drop in the rough
- Works in round replay too: pick a shot to see the map from where it was played, next to what the shot actually gained

**Green close-up**: the green with 5/10/20/30 ft rings round the pin, front/back distances, pin position, and putt distance

**Player (dashboard)**
- Goal handicap and analysis window (last 5 / 10 / 20 / all rounds)
- Scoring average, trend, and strokes per round away from your goal
- Strokes gained by category, graded as a handicap equivalent, with a "focus" category and trends; tap any category for a drill-down (by lie, by distance, approach result grid long/short/left/right, dispersion, club performance)
- Where to focus: the 3 situations (e.g. 10–16 ft putts, 15–20 yds from rough, driving penalties) that cost the most versus your goal, with a practice drill for each
- Mental game (bounce-back after a double), career highlights, scoring mix, SG trend chart

**Clubs**
- Smart distance (median), typical window, longest, left/right bias, SG per shot; compare two clubs
- Club detail: dispersion plot, distance distribution, distance by lie, recent shots

**Activity (rounds)**
- Searchable round cards: score, vs goal, FWY, GIR, up-and-down, putts, D/A/S/P strokes-gained bars
- Round story: auto summary, weather, distance played, MVP club, cumulative-SG round arc, best stretch and rough patch, per-category handicap grade, tee-shot misses, median/longest drive, best and costliest shots, every shot
- Replay and edit any round hole by hole: drag shots to where they really finished (or tap a shot, then tap the map), change club, lie or penalty, insert or delete shots, adjust putts and first-putt distance, move the pin, undo. Strokes gained and every stat recalculate as you edit; editing never reopens the round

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
- **SG map** inherits every limit of the outlines (OpenStreetMap coverage varies; the demo course's fairways, bunkers and water are made up) and of the miss-pattern model: it assumes you aimed at the pin (or the dogleg corner off the tee), so a deliberate aim away from the pin reads as a miss, and it assumes misses follow a bell curve (real patterns often have a two-way miss or a long tail).
- **Handicap grades and goal benchmarks** use an approximate model: strokes lost to Tour per 18 ≈ handicap + 3, split 25/40/17/18 % across driving, approach, short game, putting. Treat a grade as ±3 handicap.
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

## Putting, stat profile and round summary

**Putt by putt.** On the green the dock asks, for each putt: its distance (the first comes from where you marked the ball; after that it's the last putt's leave), then **Holed** or **Missed → how far it finished** (1–20+ ft). After a miss you can tap short/long and left/right; break and slope are optional. Each putt gets its own strokes gained: E(start) − E(leave) − 1. These add up to the same hole total as the old count-only entry, so mixing the two kinds of hole is fine. "Or just enter the number of putts" keeps the quick way. In Replay, any hole can be re-entered putt by putt.

**Stat profile** (Player → Full stat profile). Scoring, tee, approach, short game and putting, over your last N finished rounds. Every rate shows k/n and a 95% range (Wilson interval); every average shows its spread. A percentage only appears once it rests on enough tries (10 for most rates, 8 per putting distance band). The profile is labelled Provisional from 3 rounds, Established from 5 and Solid from 10.

**Round summary** (top of each round report). Up to three takeaways: the category that gained most and the one that lost most compared with your usual (or with your goal handicap until you have 2 earlier rounds), each with the evidence, plus the costliest hole and its worst shot. After that come a putting line and a today-vs-usual table.

**Approximate:** Tour make rates are derived from the strokes-gained table (≈77% at 5 ft, 40% at 10 ft, 15–18% at 20 ft), not taken from a published make-rate table. The Tour reference ticks for fairways (60%), GIR (67%), up-and-down (60%) and sand saves (50%) are round numbers close to typical PGA Tour averages.

**More in the stat profile:** penalties by type (how often, and the strokes lost on those swings); bunkers split into greenside (out in one, onto the green, sand saves, left to pin) and fairway (reached green, strokes gained per shot); chipping by distance (0–10/10–20/20–30 yd) and lie, plus chip-ins; approach results by lie (tee/fairway/rough/fairway bunker/trees); front 9 vs back 9; scoring by hole difficulty (needs stroke index on the course).
