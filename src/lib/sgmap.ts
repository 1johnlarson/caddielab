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
  const eFrom = expectedAt(fromLie, distYd(from, pin));
  const toPin = distYd(from, pin);
  const up = bearing(from, pin);
  const step = toPin > 250 ? 6 : toPin > 120 ? 5 : 3;
  const maxAlong = Math.min(toPin + 30, opts.reachYd + 25);
  const minAlong = Math.max(10, Math.min(toPin - 60, opts.reachYd * 0.45));
  const halfW = Math.min(60, Math.max(25, maxAlong * 0.22));
  const at = (along: number, side: number) => destination(destination(from, up, along / 1.0936), up + 90, side / 1.0936);
  const land = (p: LL) => eFrom - expectedSpot(lieAt(p), distYd(p, pin)) - 1;
  const aim = (p: LL) => {
    const carry = distYd(from, p), b = bearing(from, p);
    const pt = opts.pattern ? opts.pattern(carry) : { ...missSD(carry), biasSide: 0, biasDepth: 0 };
    let s = 0;
    OFFS.forEach((i, ii) => OFFS.forEach((j, jj) => {
      const q = destination(destination(from, b, Math.max(1, carry + pt.biasDepth + i * pt.depth) / 1.0936), b + 90, (pt.biasSide + j * pt.side) / 1.0936);
      s += W[ii] * W[jj] * land(q);
    }));
    return s / WSUM;
  };
  const value = opts.mode === 'land' ? land : aim;
  const cells: SGCell[] = [];
  const nA = Math.floor((maxAlong - minAlong) / step) + 1, nS = Math.floor((2 * halfW) / step) + 1;
  const grid: number[][] = [];
  let best: SGMap['best'];
  for (let i = 0; i < nA; i++) {
    const a = minAlong + i * step; grid.push([]);
    for (let j = 0; j < nS; j++) {
      const c = at(a, -halfW + j * step);
      const v = value(c);
      grid[i].push(v);
      cells.push({ c, sg: v, lie: lieAt(c) });
      if (opts.mode === 'aim' && distYd(from, c) <= opts.reachYd + 5 && (!best || v > best.sg)) best = { at: c, sg: v };
    }
  }
  // value at any point = bilinear read of the same grid, so the number under the target matches its colour
  const read = (p: LL) => {
    const d = distYd(from, p), t = ((bearing(from, p) - up) * Math.PI) / 180;
    const fi = (d * Math.cos(t) - minAlong) / step, fj = (d * Math.sin(t) + halfW) / step;
    if (fi < 0 || fj < 0 || fi > nA - 1 || fj > nS - 1) return aim(p); // off the map: compute directly
    const i0 = Math.min(nA - 2, Math.floor(fi)), j0 = Math.min(nS - 2, Math.floor(fj)), u = fi - i0, w = fj - j0;
    if (nA < 2 || nS < 2) return grid[0][0];
    return grid[i0][j0] * (1 - u) * (1 - w) + grid[i0 + 1][j0] * u * (1 - w) + grid[i0][j0 + 1] * (1 - u) * w + grid[i0 + 1][j0 + 1] * u * w;
  };
  const reach = cells.filter((c) => distYd(from, c.c) <= opts.reachYd + 5).map((c) => c.sg).sort((x, y) => x - y);
  const ref = reach.length ? reach[Math.floor(reach.length / 2)] : 0;
  return { cells, step, up, best, ref, aimAt: opts.mode === 'aim' ? read : aim };
}
