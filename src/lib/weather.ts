import type { LL, WeatherNow } from './types';

export async function fetchWeather(p: LL): Promise<WeatherNow> {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(4)}&longitude=${p.lng.toFixed(4)}` +
    `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code` +
    `&wind_speed_unit=mph&temperature_unit=fahrenheit`;
  const r = await fetch(u);
  if (!r.ok) throw new Error(`weather ${r.status}`);
  const c = (await r.json()).current;
  return {
    tempF: c.temperature_2m, windMph: c.wind_speed_10m, gustMph: c.wind_gusts_10m,
    windFromDeg: c.wind_direction_10m, humidity: c.relative_humidity_2m, code: c.weather_code,
    fetchedAt: new Date().toISOString(),
  };
}

const elevCache = new Map<string, number>();
const key = (p: LL) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;

/**
 * Elevation in meters from Open-Meteo (Copernicus GLO-90 DEM, ~90 m grid).
 * Coarse: good for a 20 ft uphill hole, blind to green-scale contour.
 */
export async function fetchElevations(pts: LL[]): Promise<number[]> {
  const missing = pts.filter((p) => !elevCache.has(key(p)));
  if (missing.length) {
    const lat = missing.map((p) => p.lat.toFixed(5)).join(',');
    const lng = missing.map((p) => p.lng.toFixed(5)).join(',');
    const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`);
    if (!r.ok) throw new Error(`elevation ${r.status}`);
    const e: number[] = (await r.json()).elevation;
    missing.forEach((p, i) => elevCache.set(key(p), e[i]));
  }
  return pts.map((p) => elevCache.get(key(p))!);
}

export interface PlaysLike {
  raw: number; total: number;
  elev: number; wind: number; temp: number;
  headMph: number; crossMph: number; dropFt: number;
}

/**
 * "Plays like" distance. All adjustments are rules of thumb, not ball-flight physics:
 *  - elevation: +1 yd per yd uphill (−1 per yd downhill)
 *  - wind: +1% per mph of headwind, −0.5% per mph of tailwind (tailwind helps less)
 *  - temperature: −1% per 10 °F above 70 °F (+1% per 10 °F below)
 */
export function playsLike(rawYd: number, shotBearing: number, opts: {
  elevDeltaM?: number | null; weather?: WeatherNow | null; useElev: boolean; useWeather: boolean;
}): PlaysLike {
  let elev = 0, wind = 0, temp = 0, head = 0, cross = 0;
  if (opts.useElev && opts.elevDeltaM != null) elev = opts.elevDeltaM * 1.0936;
  const w = opts.weather;
  if (opts.useWeather && w) {
    const a = ((w.windFromDeg - shotBearing) * Math.PI) / 180;
    head = w.windMph * Math.cos(a); // + = into the player's face
    cross = w.windMph * Math.sin(a); // + = from the right (pushes ball left)
    wind = head >= 0 ? rawYd * 0.01 * head : rawYd * 0.005 * head;
    temp = rawYd * -0.01 * ((w.tempF - 70) / 10);
  }
  return { raw: rawYd, total: rawYd + elev + wind + temp, elev, wind, temp, headMph: head, crossMph: cross, dropFt: (opts.elevDeltaM ?? 0) * 3.281 };
}

export function weatherLabel(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 3) return 'Partly cloudy';
  if (code <= 48) return 'Fog';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Showers';
  return 'Storms';
}
