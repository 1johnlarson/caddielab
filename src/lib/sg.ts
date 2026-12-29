/**
 * Strokes Gained engine.
 *
 * Baseline = expected strokes to hole out for a PGA Tour player, by lie and distance.
 * Values are approximations of Mark Broadie's published Tour baseline
 * ("Every Shot Counts", 2014). They are NOT an official dataset — treat third-decimal
 * precision as noise. Amateurs will see negative SG vs this baseline; that is expected.
 */
import type { Course, Hole, HoleScore, Lie, LL, Round } from './types';
import { distYd } from './geo';
import { PENALTY_INFO } from './types';

type Table = [number, number][]; // [distance, expected strokes]

const TEE: Table = [[100, 2.92], [120, 2.99], [140, 2.97], [160, 2.99], [180, 3.05], [200, 3.12], [220, 3.17], [240, 3.25], [260, 3.45], [280, 3.65], [300, 3.71], [320, 3.79], [340, 3.86], [360, 3.92], [380, 3.96], [400, 3.99], [420, 4.02], [440, 4.08], [460, 4.17], [480, 4.28], [500, 4.41], [520, 4.54], [540, 4.65], [560, 4.74], [580, 4.79], [600, 4.82]];
const FAIRWAY: Table = [[0, 1.0], [5, 2.1], [10, 2.18], [20, 2.4], [40, 2.6], [60, 2.7], [80, 2.75], [100, 2.8], [120, 2.85], [140, 2.91], [160, 2.98], [180, 3.08], [200, 3.19], [220, 3.32], [240, 3.45], [260, 3.58], [280, 3.69], [300, 3.78], [320, 3.84], [340, 3.88], [360, 3.95], [380, 4.03], [400, 4.11], [420, 4.15], [440, 4.2], [460, 4.29], [480, 4.4], [500, 4.53], [520, 4.66], [540, 4.78], [560, 4.86], [580, 4.94], [600, 5.03]];
const ROUGH: Table = [[0, 1.0], [5, 2.25], [10, 2.34], [20, 2.59], [40, 2.78], [60, 2.91], [80, 2.96], [100, 3.02], [120, 3.08], [140, 3.15], [160, 3.23], [180, 3.31], [200, 3.42], [220, 3.53], [240, 3.64], [260, 3.74], [280, 3.83], [300, 3.9], [320, 3.95], [340, 4.02], [360, 4.11], [380, 4.21], [400, 4.3], [420, 4.34], [440, 4.39], [460, 4.48], [480, 4.59], [500, 4.72], [520, 4.84], [540, 4.95], [560, 5.04], [580, 5.12], [600, 5.21]];
const SAND: Table = [[0, 1.0], [5, 2.35], [10, 2.43], [20, 2.53], [40, 2.82], [60, 3.15], [80, 3.24], [100, 3.23], [120, 3.21], [140, 3.22], [160, 3.28], [180, 3.4], [200, 3.55], [220, 3.7], [240, 3.84], [260, 3.93], [280, 4.0], [300, 4.04], [320, 4.12], [340, 4.26], [360, 4.41], [380, 4.55], [400, 4.69], [420, 4.73], [440, 4.78], [460, 4.87], [480, 4.98], [500, 5.11]];
const RECOVERY: Table = [[0, 1.0], [20, 3.0], [50, 3.6], [100, 3.8], [120, 3.78], [140, 3.8], [160, 3.81], [180, 3.82], [200, 3.87], [220, 3.92], [240, 3.97], [260, 4.03], [280, 4.1], [300, 4.2], [320, 4.31], [340, 4.44], [360, 4.56], [380, 4.66], [400, 4.75], [420, 4.84], [440, 4.92], [460, 5.0], [480, 5.08], [500, 5.15]];
/** Green: distance in FEET. */
const GREEN_FT: Table = [[0, 0], [1, 1.0], [2, 1.01], [3, 1.04], [4, 1.13], [5, 1.23], [6, 1.34], [7, 1.42], [8, 1.5], [9, 1.56], [10, 1.61], [15, 1.78], [20, 1.87], [30, 1.98], [40, 2.06], [50, 2.14], [60, 2.21], [90, 2.4], [120, 2.55]];

function interp(t: Table, x: number): number {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (x <= t[i][0]) {
      const [x0, y0] = t[i - 1], [x1, y1] = t[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  // extrapolate gently past the table end
  const [xa, ya] = t[t.length - 2], [xb, yb] = t[t.length - 1];
  return yb + ((yb - ya) * (x - xb)) / (xb - xa);
}

/** Expected strokes to hole out. `dist` in yards, except lie 'green' where it is feet. */
export function expected(lie: Lie, dist: number): number {
  switch (lie) {
    case 'tee': return dist < 100 ? interp(FAIRWAY, dist) : interp(TEE, dist);
    case 'fairway': return interp(FAIRWAY, dist);
    case 'rough': return interp(ROUGH, dist);
    case 'sand': return interp(SAND, dist);
    case 'recovery': return interp(RECOVERY, dist);
    case 'green': return interp(GREEN_FT, dist);
  }
}

export type SGCat = 'OTT' | 'APP' | 'ARG' | 'PUTT';
export const SG_CATS: SGCat[] = ['OTT', 'APP', 'ARG', 'PUTT'];
export const SG_LABEL: Record<SGCat, string> = { OTT: 'Off the tee', APP: 'Approach', ARG: 'Around green', PUTT: 'Putting' };

export interface ShotSG {
  shotIndex: number; // -1 for the putting block
  cat: SGCat;
  startLie: Lie;
  startDist: number; // yd (ft for putting)
  endDesc: string;
  strokes: number; // 1 + penalties (putting: number of putts)
  holed?: boolean; // putting: this putt (or the block's last putt) went in
  puttIndex?: number; // putt-by-putt entries: 0 = first putt
  sg: number;
  traveledYd?: number;
  provisional?: boolean; // scored against the ball's current spot; final once the next shot is hit
}

export const DEFAULT_FIRST_PUTT_FT = 20;

export function pinOf(hole: Hole, hs: HoleScore): LL { return hs.pin ?? hole.green; }

export function penaltyStrokes(hs: HoleScore) { return hs.shots.filter((s) => s.penalty).length; }

/** Score for a hole, or null if nothing entered. */
export function holeScore(hs: HoleScore): number | null {
  if (hs.shots.length === 0) return hs.manualScore ?? null;
  if (!hs.holed && hs.putts == null) return null;
  return hs.shots.length + penaltyStrokes(hs) + (hs.putts ?? 0);
}

/** Running stroke count, including strokes in progress. */
export function strokesSoFar(hs: HoleScore): number {
  if (hs.shots.length === 0 && hs.manualScore != null) return hs.manualScore;
  return hs.shots.length + penaltyStrokes(hs) + (hs.putts ?? 0);
}

/**
 * Per-shot strokes gained for one hole. Only meaningful for completed holes with tracked shots.
 * A full shot ends at the next shot's start, on the green at the first-putt distance, or in the hole.
 */
/** Expected strokes at a spot, with distance always given in yards (green converts to feet). */
export function expectedAt(lie: Lie, yd: number): number {
  return lie === 'green' ? expected('green', yd * 3) : expected(lie, yd);
}

export interface LiveBall { ball: LL; lie: Lie }

/**
 * Per-shot strokes gained for one hole.
 * A full shot ends at the next shot's start, on the green at the first-putt distance, or in the hole.
 * With `live`, the latest shot of an unfinished hole is scored against where the ball sits now
 * (marked provisional) as soon as the ball has been moved off the spot it was struck from.
 */
export function holeSG(hole: Hole, hs: HoleScore, live?: LiveBall): ShotSG[] {
  if (hs.shots.length === 0) return [];
  const complete = hs.holed || hs.putts != null;
  const pin = pinOf(hole, hs);
  const out: ShotSG[] = [];
  const putts = hs.putts ?? 0;
  const firstFt = hs.firstPuttFt ?? DEFAULT_FIRST_PUTT_FT;
  hs.shots.forEach((s, i) => {
    const startDist = distYd(s.pos, pin);
    const eStart = expectedAt(s.lie, startDist);
    const next = hs.shots[i + 1];
    const sd = !!s.penalty && PENALTY_INFO[s.penalty].strokeAndDistance;
    let eEnd: number, endDesc: string, traveled: number | undefined, provisional = false;
    if (next) {
      const nd = distYd(next.pos, pin);
      eEnd = expectedAt(next.lie, nd);
      endDesc = next.lie === 'green' ? `green ${Math.round(nd * 3)} ft` : `${next.lie} ${Math.round(nd)} yd`;
      if (!sd) traveled = distYd(s.pos, next.pos);
    } else if (complete && putts > 0) {
      eEnd = expected('green', firstFt);
      endDesc = `green ${firstFt} ft`;
      traveled = Math.max(0, startDist - firstFt / 3);
    } else if (complete) {
      eEnd = 0; endDesc = 'holed';
      traveled = startDist;
    } else if (live && (sd || distYd(live.ball, s.pos) > 2)) {
      const nd = sd ? startDist : distYd(live.ball, pin);
      const lie = sd ? s.lie : live.lie;
      eEnd = expectedAt(lie, nd);
      endDesc = lie === 'green' ? `green ${Math.round(nd * 3)} ft` : `${lie} ${Math.round(nd)} yd`;
      provisional = true;
    } else return; // ball not placed yet
    const strokes = 1 + (s.penalty ? 1 : 0);
    const isTeeShot = i === 0 && hole.par >= 4;
    const cat: SGCat = isTeeShot ? 'OTT' : startDist > 30 ? 'APP' : 'ARG';
    out.push({ shotIndex: i, cat, startLie: s.lie, startDist, endDesc, strokes, sg: eStart - eEnd - strokes, traveledYd: traveled, provisional });
  });
  const log = hs.puttLog;
  if (complete && log?.length && log[log.length - 1].leaveFt === 0) {
    // putt by putt: SG = E(start) − E(leave) − 1; the sum telescopes to E(first putt) − putts, as below
    log.forEach((p, k) => out.push({ shotIndex: -1, puttIndex: k, cat: 'PUTT', startLie: 'green', startDist: p.ft, endDesc: p.leaveFt ? `${p.leaveFt} ft` : 'holed', strokes: 1, holed: p.leaveFt === 0,
      sg: expected('green', Math.max(1, p.ft)) - (p.leaveFt ? expected('green', Math.max(1, p.leaveFt)) : 0) - 1 }));
  } else if (complete && putts > 0) {
    // Sum of per-putt SG telescopes to E(first putt) - number of putts.
    out.push({ shotIndex: -1, cat: 'PUTT', startLie: 'green', startDist: firstFt, endDesc: 'holed', strokes: putts, holed: putts === 1, sg: expected('green', firstFt) - putts });
  }
  return out;
}

export interface HoleStats {
  score: number | null; par: number; toPar: number | null;
  putts: number | null; penalties: number;
  fir: boolean | null; gir: boolean | null;
  sg: Record<SGCat, number>; sgTotal: number; tracked: boolean;
}

export function holeStats(hole: Hole, hs: HoleScore): HoleStats {
  const score = holeScore(hs);
  const sgList = holeSG(hole, hs);
  const sg: Record<SGCat, number> = { OTT: 0, APP: 0, ARG: 0, PUTT: 0 };
  sgList.forEach((x) => (sg[x.cat] += x.sg));
  const tracked = sgList.length > 0 && (hs.holed || hs.putts != null);
  let fir: boolean | null = null, gir: boolean | null = null;
  if (tracked) {
    if (hole.par >= 4) {
      const second = hs.shots[1];
      fir = hs.shots[0].penalty ? false : second ? second.lie === 'fairway' || second.lie === 'green' : (hs.putts ?? 0) > 0 || hs.holed;
    }
    const toGreen = hs.shots.length + penaltyStrokes(hs);
    gir = toGreen <= hole.par - 2;
  }
  return {
    score, par: hole.par, toPar: score == null ? null : score - hole.par,
    putts: hs.shots.length || hs.putts != null ? hs.putts : null,
    penalties: penaltyStrokes(hs), fir, gir, sg,
    sgTotal: SG_CATS.reduce((a, c) => a + sg[c], 0), tracked,
  };
}

export interface RoundStats {
  holesPlayed: number; score: number; par: number; toPar: number;
  putts: number; puttHoles: number; penalties: number;
  firHit: number; firChances: number; girHit: number; girChances: number;
  sg: Record<SGCat, number>; sgTotal: number; trackedHoles: number;
  dist: Record<'eagle' | 'birdie' | 'par' | 'bogey' | 'double', number>;
  perHole: HoleStats[];
}

export function roundStats(course: Course, round: Round): RoundStats {
  const perHole = course.holes.map((h, i) => holeStats(h, round.holes[i]));
  const rs: RoundStats = {
    holesPlayed: 0, score: 0, par: 0, toPar: 0, putts: 0, puttHoles: 0, penalties: 0,
    firHit: 0, firChances: 0, girHit: 0, girChances: 0,
    sg: { OTT: 0, APP: 0, ARG: 0, PUTT: 0 }, sgTotal: 0, trackedHoles: 0,
    dist: { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0 }, perHole,
  };
  perHole.forEach((h) => {
    if (h.score == null) return;
    rs.holesPlayed++; rs.score += h.score; rs.par += h.par;
    if (h.putts != null) { rs.putts += h.putts; rs.puttHoles++; }
    rs.penalties += h.penalties;
    if (h.fir != null) { rs.firChances++; if (h.fir) rs.firHit++; }
    if (h.gir != null) { rs.girChances++; if (h.gir) rs.girHit++; }
    if (h.tracked) { rs.trackedHoles++; SG_CATS.forEach((c) => (rs.sg[c] += h.sg[c])); }
    const d = h.score - h.par;
    rs.dist[d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'double']++;
  });
  rs.toPar = rs.score - rs.par;
  rs.sgTotal = SG_CATS.reduce((a, c) => a + rs.sg[c], 0);
  return rs;
}
