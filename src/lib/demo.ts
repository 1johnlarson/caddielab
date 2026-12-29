import type { Course, Hole, LL } from './types';
import { destination, uid } from './geo';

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
  return { id: 'demo-' + uid(), name: 'Practice Course (demo)', source: 'demo', center, holes };
}
