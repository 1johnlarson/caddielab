import type { Course, CourseFeatures, Hole, LL } from './types';
import { bearing, destination, distYd, uid } from './geo';

/** Procedurally laid-out 18-hole practice course so the app works with no network data. */
export function demoCourse(center: LL = { lat: 33.5031, lng: -82.0219 }): Course {
  const pars = [4, 5, 3, 4, 4, 3, 4, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
  const yds = [410, 545, 180, 395, 440, 165, 375, 570, 460, 425, 505, 155, 510, 440, 530, 170, 440, 465];
  const hcp = [7, 3, 17, 11, 1, 15, 13, 5, 9, 6, 2, 16, 4, 10, 8, 18, 12, 14];
  const holes: Hole[] = [];
  let at = center;
  let heading = 20;
  pars.forEach((par, i) => {
    const tee = at;
    const lenM = yds[i] / 1.0936;
    const dog = par === 3 ? 0 : i % 3 === 0 ? 18 : i % 3 === 1 ? -14 : 0;
    const mid = destination(tee, heading, lenM * 0.6);
    const green = destination(mid, heading + dog, lenM * 0.42);
    const greenPoly = Array.from({ length: 16 }, (_, k) => destination(green, k * 22.5, 14 + 3 * Math.sin(k)));
    holes.push({ number: i + 1, par, handicap: hcp[i], tee, green, path: [tee, mid, green], greenPoly });
    heading = (heading + (i % 2 ? 150 : -165) + 360) % 360;
    at = destination(green, heading, 40);
  });
  return { id: 'demo-' + uid(), name: 'Practice Course (demo)', source: 'demo', center, holes, features: demoFeatures(holes) };
}

/** Point `d` yards along the hole's centre line, offset `side` yards (+ = right), with the local heading. */
function along(path: LL[], d: number, side = 0): LL {
  let left = d;
  for (let i = 0; i < path.length - 1; i++) {
    const seg = distYd(path[i], path[i + 1]), b = bearing(path[i], path[i + 1]);
    if (left <= seg || i === path.length - 2) return destination(destination(path[i], b, Math.min(left, seg + 50) / 1.0936), b + 90, side / 1.0936);
    left -= seg;
  }
  return path[0];
}
const blob = (c: LL, rYd: number, n = 12): LL[] => Array.from({ length: n }, (_, k) => destination(c, (k * 360) / n, (rYd * (1 + 0.18 * Math.sin(k * 2.3))) / 1.0936));

/** Made-up fairways, bunkers and water for the demo course, so lie-dependent features have something to read. */
export function demoFeatures(holes: Hole[]): CourseFeatures {
  const fairways: LL[][] = [], bunkers: LL[][] = [], water: LL[][] = [];
  holes.forEach((h, i) => {
    const path = h.path ?? [h.tee, h.green];
    const len = path.slice(1).reduce((a, p, k) => a + distYd(path[k], p), 0);
    const dog = Math.sign(bearing(path[1], path[path.length - 1]) - bearing(path[0], path[1]) || 0);
    if (h.par > 3) {
      const ds: number[] = []; for (let d = 165; d <= len - 22; d += 15) ds.push(d);
      const w = (d: number) => 15 + 3 * Math.sin(d / 40 + i);
      fairways.push([...ds.map((d) => along(path, d, -w(d))), ...ds.reverse().map((d) => along(path, d, w(d)))]);
      bunkers.push(blob(along(path, 255, (dog || 1) * 24), 9)); // fairway bunker on the outside of the corner
    }
    bunkers.push(blob(along(path, len - 8, -22), 7), blob(along(path, len - 4, 22), 6)); // greenside
    if (i === 4 || i === 10 || i === 13) { // water down the right
      const ds: number[] = []; for (let d = 200; d <= len - 45; d += 20) ds.push(d);
      water.push([...ds.map((d) => along(path, d, 30)), ...ds.reverse().map((d) => along(path, d, 60))]);
    }
    if (i === 15) water.push(blob(along(path, len - 40, 0), 17, 16)); // pond in front of the par-3 green
  });
  return { fairways, bunkers, water, greens: holes.map((h) => h.greenPoly ?? []) };
}
