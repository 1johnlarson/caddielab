import type { Course, Hole, Lie, LL } from './types';
import { bearing, destination, distYd, pointInPoly } from './geo';
import { expectedAt } from './sg';
import type { Pattern } from './pattern';

/**
 * Strokes-gained map: for a shot from `from`, how good is each spot on the hole?
 *
 *  landing value  SG(X) = E(from) − E(X) − 1          (E = Tour expected strokes to hole out)
 *  aim value      average of SG over a miss pattern centred on the aim point
 *
 * Lies come from the course outlines: green, bunker, water, fairway; rough elsewhere, and
 * "recovery" (trees / trouble) when far off the hole's centre line. These are assumptions:
 * the map only knows what the outlines show.
 */

export type MapLie = Lie | 'water';

/** Distance from p to the polyline, in yards (planar approximation, fine at hole scale). */
function distToPath(p: LL, path: LL[]): number {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const ab = distYd(a, b), ap = distYd(a, p);
    const t = ((bearing(a, p) - bearing(a, b)) * Math.PI) / 180;
    const along = ap * Math.cos(t);
    const d = along <= 0 ? ap : along >= ab ? distYd(b, p) : Math.abs(ap * Math.sin(t));
    best = Math.min(best, d);
  }
  return best;
}

export function makeLieAt(course: Course, hole: Hole) {
  const f = course.features;
  const near = (poly: LL[]) => poly.some((v) => distYd(v, hole.green) < 700 || distYd(v, hole.tee) < 700);
  const fairways = f?.fairways.filter(near) ?? [];
  const bunkers = f?.bunkers.filter(near) ?? [];
  const water = f?.water.filter(near) ?? [];
  const path = hole.path?.length ? hole.path : [hole.tee, hole.green];
  return (p: LL): MapLie => {
    if (hole.greenPoly && pointInPoly(p, hole.greenPoly)) return 'green';
    if (water.some((w) => pointInPoly(p, w))) return 'water';
    if (bunkers.some((b) => pointInPoly(p, b))) return 'sand';
    if (fairways.some((w) => pointInPoly(p, w))) return 'fairway';
    if (distToPath(p, path) > 45) return 'recovery';
    return fairways.length ? 'rough' : 'fairway';
  };
}

/** Expected strokes from a spot; water = one-stroke penalty and a drop in the rough at about the same distance. */
export function expectedSpot(lie: MapLie, yd: number): number {
  // a ball at rest needs at least one more stroke: floor at 1 ft (the tables fall to 0 only for a holed ball)
  const d = Math.max(yd, lie === 'green' ? 1 / 3 : 1);
  return lie === 'water' ? 1 + expectedAt('rough', d) : expectedAt(lie, d);
}

export interface SGCell { c: LL; sg: number; lie: MapLie }
export interface SGMap {
  cells: SGCell[];
  step: number; // cell size, yd
  up: number; // bearing the grid is aligned to
  best?: { at: LL; sg: number };
  /** Colour reference: the median value of the reachable spots. Colours show better/worse than this. */
  ref: number;
  /** False when no fairway outline covers this hole: fairway and rough then can't be told apart. */
  hasFairway: boolean;
  aimAt?: (p: LL) => number;
}

/** Miss pattern: one standard deviation, yards. Roughly a mid-handicap pattern (Tour players are about half this). */
export const missSD = (carryYd: number) => ({ side: Math.max(4, 0.075 * carryYd), depth: Math.max(4, 0.06 * carryYd) });

// 9×9 sample grid across ±2.4 SD with normal weights (coarser grids alias at hazard edges)
const OFFS = Array.from({ length: 9 }, (_, k) => -2.4 + k * 0.6);
const W = OFFS.map((k) => Math.exp(-(k * k) / 2));
const WSUM = W.reduce((a, b) => a + b, 0) ** 2;

export function buildSGMap(course: Course, hole: Hole, from: LL, fromLie: Lie, pin: LL, opts: { mode: 'land' | 'aim'; reachYd: number; pattern?: (carryYd: number) => Pick<Pattern, 'side' | 'depth' | 'biasSide' | 'biasDepth'> }): SGMap {
  const lieAt = makeLieAt(course, hole);
  const toPin = distYd(from, pin);
  const eFrom = expectedAt(fromLie, toPin);
  const up = bearing(from, pin);
  // Work in a flat frame centred on the ball: a = yards toward the pin, s = yards right of that line.
  const toFrame = (p: LL) => { const d = distYd(from, p), t = ((bearing(from, p) - up) * Math.PI) / 180; return [d * Math.cos(t), d * Math.sin(t)] as const; };
  const at = (a: number, sd: number) => destination(destination(from, up, a / 1.0936), up + 90, sd / 1.0936);
  const path = (hole.path?.length ? [...hole.path, pin] : [hole.tee, pin]).map(toFrame);
  const distPath = (a: number, sd: number) => {
    let best = Infinity;
    for (let i = 0; i < path.length - 1; i++) {
      const [x1, y1] = path[i], [x2, y2] = path[i + 1], dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((a - x1) * dx + (sd - y1) * dy) / L2));
      best = Math.min(best, Math.hypot(a - x1 - t * dx, sd - y1 - t * dy));
    }
    return best;
  };

  // where the ball can end up: from a short shot out to your reach, along the hole's corridor (doglegs included)
  const rMax = Math.min(opts.reachYd + 30, toPin + 25);
  const rMin = toPin > opts.reachYd ? Math.min(opts.reachYd * 0.35, rMax - 40) : Math.max(5, Math.min(toPin * 0.3, rMax - 30));
  const step = toPin > 150 ? 4 : toPin > 60 ? 3 : 2;
  const corridor = 60; // yd either side of the hole's centre line that the map covers
  const inArea = (a: number, sd: number) => { const r = Math.hypot(a, sd); return r >= rMin && r <= rMax && a > 0 && distPath(a, sd) <= corridor; };

  // lie raster at 2 yd over the area plus a margin for the miss pattern, so sampling is a lookup
  const R = 2, margin = 70;
  const aLo = Math.max(-20, rMin * 0.3 - margin), aHi = rMax + margin, sLo = -rMax - margin, sHi = rMax + margin;
  const nRa = Math.ceil((aHi - aLo) / R) + 1, nRs = Math.ceil((sHi - sLo) / R) + 1;
  const raster = new Array<MapLie | undefined>(nRa * nRs);
  const lieF = (a: number, sd: number): MapLie => {
    const i = Math.round((a - aLo) / R), j = Math.round((sd - sLo) / R);
    if (i < 0 || j < 0 || i >= nRa || j >= nRs) return distPath(a, sd) > 45 ? 'recovery' : 'rough';
    const k = i * nRs + j;
    return (raster[k] ??= lieAt(at(aLo + i * R, sLo + j * R)));
  };
  const [pa, ps] = [toPin, 0];
  const land = (a: number, sd: number) => eFrom - expectedSpot(lieF(a, sd), Math.hypot(a - pa, sd - ps)) - 1;
  const aim = (a: number, sd: number) => {
    const carry = Math.hypot(a, sd);
    const pt = opts.pattern ? opts.pattern(carry) : { ...missSD(carry), biasSide: 0, biasDepth: 0 };
    const ux = a / (carry || 1), uy = sd / (carry || 1); // direction of the shot
    let tot = 0;
    for (let ii = 0; ii < OFFS.length; ii++) for (let jj = 0; jj < OFFS.length; jj++) {
      const dep = pt.biasDepth + OFFS[ii] * pt.depth, side = pt.biasSide + OFFS[jj] * pt.side;
      tot += W[ii] * W[jj] * land(a + ux * dep - uy * side, sd + uy * dep + ux * side);
    }
    return tot / WSUM;
  };
  const value = opts.mode === 'land' ? land : aim;

  const cells: SGCell[] = [];
  const nA = Math.floor(rMax / step) + 1, sMax = Math.ceil(rMax / step);
  const grid = new Map<number, number>(); // key i*10000+j
  let best: SGMap['best'];
  for (let i = 0; i < nA; i++) {
    const a = i * step;
    for (let j = -sMax; j <= sMax; j++) {
      const sd = j * step;
      if (!inArea(a, sd)) continue;
      const v = value(a, sd);
      grid.set(i * 10000 + j, v);
      const c = at(a, sd);
      cells.push({ c, sg: v, lie: lieF(a, sd) });
      if (opts.mode === 'aim' && Math.hypot(a, sd) <= opts.reachYd + 5 && (!best || v > best.sg)) best = { at: c, sg: v };
    }
  }
  // value at any point = bilinear read of the same grid, so the number under the target matches its colour
  const read = (p: LL) => {
    const [a, sd] = toFrame(p);
    const fi = a / step, fj = sd / step, i0 = Math.floor(fi), j0 = Math.floor(fj), u = fi - i0, w = fj - j0;
    const g = [grid.get(i0 * 10000 + j0), grid.get((i0 + 1) * 10000 + j0), grid.get(i0 * 10000 + j0 + 1), grid.get((i0 + 1) * 10000 + j0 + 1)];
    if (g.some((x) => x == null)) return aim(a, sd);
    return g[0]! * (1 - u) * (1 - w) + g[1]! * u * (1 - w) + g[2]! * (1 - u) * w + g[3]! * u * w;
  };
  const reach = cells.filter((c) => distYd(from, c.c) <= opts.reachYd + 5).map((c) => c.sg).sort((x, y) => x - y);
  const ref = reach.length ? reach[Math.floor(reach.length / 2)] : 0;
  const f = course.features;
  const hasFairway = hole.par === 3 || !!f?.fairways.some((poly) => poly.some((v) => { const [a, sd] = toFrame(v); return distPath(a, sd) < 40 && a > -50 && a < toPin + 50; }));
  return { cells, step, up, best, ref, hasFairway, aimAt: opts.mode === 'aim' ? read : (p: LL) => { const [a, sd] = toFrame(p); return land(a, sd); } };
}
