import type { LL } from './types';

const R = 6371008.8; // m
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
export const M_TO_YD = 1.0936133;

export function distM(a: LL, b: LL): number {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const distYd = (a: LL, b: LL) => distM(a, b) * M_TO_YD;

/** Initial bearing a->b, degrees clockwise from north. */
export function bearing(a: LL, b: LL): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function destination(a: LL, bearingDeg: number, meters: number): LL {
  const d = meters / R, b = rad(bearingDeg), la = rad(a.lat), lo = rad(a.lng);
  const lat2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lng2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(lat2));
  return { lat: deg(lat2), lng: deg(lng2) };
}

export function centroid(poly: LL[]): LL {
  const n = poly.length;
  return { lat: poly.reduce((s, p) => s + p.lat, 0) / n, lng: poly.reduce((s, p) => s + p.lng, 0) / n };
}

export function pointInPoly(p: LL, poly: LL[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
}

/**
 * Front / back of green as seen from `from`: project the green outline onto the
 * from->pin line and take the nearest / farthest extent (yards from `from`).
 */
export function frontBack(from: LL, pin: LL, poly?: LL[]): { front: number; center: number; back: number } {
  const center = distYd(from, pin);
  if (!poly || poly.length < 3) return { front: center - 12, center, back: center + 12 };
  const b = rad(bearing(from, pin));
  let lo = Infinity, hi = -Infinity;
  for (const v of poly) {
    const d = distYd(from, v), t = rad(bearing(from, v));
    const along = d * Math.cos(t - b);
    lo = Math.min(lo, along); hi = Math.max(hi, along);
  }
  return { front: lo, center, back: hi };
}

export const fmtDist = (yd: number, units: 'yd' | 'm') => Math.round(units === 'm' ? yd / M_TO_YD : yd);

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/**
 * Where the pin sits on the green, seen from `from` (usually the approach spot).
 * Depth splits the green into front/middle/back thirds along the line of play; side into left/center/right.
 */
export function pinZone(from: LL, pin: LL, poly?: LL[]) {
  const fb = frontBack(from, pin, poly);
  const deep = Math.max(1, fb.back - fb.front);
  const onYd = fb.center - fb.front;
  const b = rad(bearing(from, pin));
  let lo = -10, hi = 10;
  if (poly && poly.length >= 3) {
    lo = Infinity; hi = -Infinity;
    for (const v of poly) {
      const d = distYd(pin, v), t = rad(bearing(pin, v));
      const cross = d * Math.sin(t - b); // + = right of the line of play
      lo = Math.min(lo, cross); hi = Math.max(hi, cross);
    }
  }
  const dF = onYd / deep, sF = (0 - lo) / Math.max(1, hi - lo);
  return {
    depth: (dF < 1 / 3 ? 'front' : dF > 2 / 3 ? 'back' : 'middle') as 'front' | 'middle' | 'back',
    side: (sF < 1 / 3 ? 'left' : sF > 2 / 3 ? 'right' : 'center') as 'left' | 'center' | 'right',
    onYd, deep, wide: hi - lo, leftYd: -lo, rightYd: hi,
  };
}
