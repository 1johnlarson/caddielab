/**
 * Player-level insights: everything the dashboard, club pages, passport and round story need.
 * Built on one flat table of shots from completed holes.
 */
import type { Club, Course, LL, Lie, Penalty, Round } from './types';
import { bearing, distYd } from './geo';
import { holeSG, pinOf, roundStats, SG_CATS, type RoundStats, type SGCat } from './sg';

// ---------------------------------------------------------------- shot table

export interface ShotRec {
  roundId: string; date: string; courseName: string;
  hole: number; holeIdx: number; par: number;
  shotIndex: number; // -1 = putting block
  club: Club | 'Putter'; lie: Lie; cat: SGCat;
  start: number; // yd (ft for putting)
  sg: number; strokes: number;
  penalty?: Penalty;
  traveled?: number; // yd, start to finish
  along?: number; // yd along the aim line
  lateral?: number; // yd, + = right of aim
  endLie?: Lie | 'holed';
  teeShot: boolean;
  holed?: boolean; // putting: made
}

/** Where a full shot finished: next shot, the spot tapped "On green", or the hole. */
function endOf(hs: Round['holes'][number], i: number, pin: LL): { pos?: LL; lie?: Lie | 'holed' } {
  const next = hs.shots[i + 1];
  if (next) return { pos: next.pos, lie: next.lie };
  if ((hs.putts ?? 0) > 0) return { pos: hs.greenPos, lie: 'green' };
  if (hs.holed) return { pos: pin, lie: 'holed' };
  return {};
}

export function shotTable(courses: Course[], rounds: Round[]): ShotRec[] {
  const out: ShotRec[] = [];
  for (const r of rounds) {
    const c = courses.find((x) => x.id === r.courseId); if (!c) continue;
    c.holes.forEach((h, hi) => {
      const hs = r.holes[hi]; if (!hs || !(hs.holed || hs.putts != null)) return;
      const pin = pinOf(h, hs);
      for (const x of holeSG(h, hs)) {
        const base = { roundId: r.id, date: r.date, courseName: r.courseName, hole: h.number, holeIdx: hi, par: h.par, cat: x.cat, start: x.startDist, sg: x.sg, strokes: x.strokes };
        if (x.shotIndex < 0) { out.push({ ...base, shotIndex: -1, club: 'Putter', lie: 'green', endLie: 'holed', teeShot: false, holed: x.holed }); continue; }
        const s = hs.shots[x.shotIndex];
        const teeShot = x.shotIndex === 0;
        const end = endOf(hs, x.shotIndex, pin);
        let along: number | undefined, lateral: number | undefined;
        const sd = s.penalty === 'OB' || s.penalty === 'lost';
        if (end.pos && !sd) {
          // aim: the dogleg point for tee shots on holes with a centreline, otherwise the pin
          const aimAt = teeShot && h.par >= 4 && h.path && h.path.length > 2 ? h.path[1] : pin;
          const a = (bearing(s.pos, aimAt) * Math.PI) / 180, b = (bearing(s.pos, end.pos) * Math.PI) / 180, d = distYd(s.pos, end.pos);
          along = d * Math.cos(b - a); lateral = d * Math.sin(b - a);
        }
        out.push({ ...base, shotIndex: x.shotIndex, club: s.club, lie: s.lie, penalty: s.penalty, traveled: sd ? undefined : x.traveledYd, along, lateral, endLie: end.lie, teeShot });
      }
    });
  }
  return out;
}

// ---------------------------------------------------------------- handicap model
/**
 * APPROXIMATE model, not an official formula: strokes lost to a Tour player per 18 holes
 * for a golfer of handicap index H ≈ H + 3 (scratch ≈ 3 behind Tour), split by category
 * in roughly the proportions Broadie reports for amateurs. Used only to translate SG into a
 * "plays like a X handicap" grade and to set goal benchmarks. Treat grades as ±3 handicap.
 */
export const CAT_SHARE: Record<SGCat, number> = { OTT: 0.25, APP: 0.4, ARG: 0.17, PUTT: 0.18 };
export const lossAt = (hcp: number) => hcp + 3;
export const goalSG = (hcp: number, cat?: SGCat) => -lossAt(hcp) * (cat ? CAT_SHARE[cat] : 1);
export function hcpFromSG(sgPer18: number, cat?: SGCat): number {
  const loss = -sgPer18 / (cat ? CAT_SHARE[cat] : 1);
  return loss - 3;
}
export const fmtHcp = (h: number) => { const v = Math.abs(h), t = Number.isInteger(v) ? String(v) : v.toFixed(1); return h < 0 ? `+${t}` : t; };

// ---------------------------------------------------------------- window + trend

export interface Scoped { course: Course; round: Round; s: RoundStats }

export function scopedRounds(courses: Course[], rounds: Round[], window: number): Scoped[] {
  const all = rounds
    .map((round) => ({ round, course: courses.find((c) => c.id === round.courseId)! }))
    .filter((x) => x.course)
    .map((x) => ({ ...x, s: roundStats(x.course, x.round) }))
    .filter((x) => x.s.holesPlayed > 0)
    .sort((a, b) => a.round.date.localeCompare(b.round.date));
  return window ? all.slice(-window) : all;
}

/** Least-squares slope per round (positive = numbers going up). */
export function slope(ys: number[]): number {
  const n = ys.length; if (n < 2) return 0;
  const mx = (n - 1) / 2, my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  ys.forEach((y, i) => { num += (i - mx) * (y - my); den += (i - mx) ** 2; });
  return num / den;
}

export interface PlayerSummary {
  n: number; avgScore18: number; avgToPar18: number; strokesToGoal: number;
  scoreTrend: number; // change over the window, strokes per 18 (positive = scores rising = slipping)
  sg18: Record<SGCat, number>; sgTotal18: number; hcpCat: Record<SGCat, number>; hcpTotal: number;
  catTrend: Record<SGCat, number>; // change over window in SG/18 (positive = improving)
  focus: SGCat; tracked: number;
}

export function playerSummary(sc: Scoped[], goal: number): PlayerSummary | null {
  if (!sc.length) return null;
  const per18 = (v: number, holes: number) => (holes ? (v * 18) / holes : 0);
  const holes = sc.reduce((a, x) => a + x.s.holesPlayed, 0);
  const tracked = sc.reduce((a, x) => a + x.s.trackedHoles, 0);
  const avgScore18 = per18(sc.reduce((a, x) => a + x.s.score, 0), holes);
  const avgToPar18 = per18(sc.reduce((a, x) => a + x.s.toPar, 0), holes);
  const sg18 = {} as Record<SGCat, number>, hcpCat = {} as Record<SGCat, number>, catTrend = {} as Record<SGCat, number>;
  for (const c of SG_CATS) {
    sg18[c] = per18(sc.reduce((a, x) => a + x.s.sg[c], 0), tracked);
    hcpCat[c] = hcpFromSG(sg18[c], c);
    const ys = sc.filter((x) => x.s.trackedHoles).map((x) => per18(x.s.sg[c], x.s.trackedHoles));
    catTrend[c] = slope(ys) * Math.max(0, ys.length - 1);
  }
  const sgTotal18 = SG_CATS.reduce((a, c) => a + sg18[c], 0);
  const toPars = sc.map((x) => per18(x.s.toPar, x.s.holesPlayed));
  // gap to goal: the extra strokes per round versus a goal-handicap player (approximate model)
  const strokesToGoal = tracked ? Math.max(0, goalSG(goal) - sgTotal18) : Math.max(0, avgToPar18 - goal);
  const focus = SG_CATS.reduce((w, c) => (sg18[c] - goalSG(goal, c) < sg18[w] - goalSG(goal, w) ? c : w), SG_CATS[0]);
  return {
    n: sc.length, avgScore18, avgToPar18, strokesToGoal, scoreTrend: slope(toPars) * Math.max(0, toPars.length - 1),
    sg18, sgTotal18, hcpCat, hcpTotal: hcpFromSG(sgTotal18), catTrend, focus, tracked,
  };
}

// ---------------------------------------------------------------- where to focus

export interface FocusCard { key: string; title: string; cat: SGCat; gain: number; share: number; tip: string; shots: number }

const PUTT_B: [number, number][] = [[0, 4], [4, 7], [7, 10], [10, 16], [16, 25], [25, 40], [40, 999]];
const APP_B: [number, number][] = [[30, 75], [75, 100], [100, 125], [125, 150], [150, 175], [175, 200], [200, 999]];
const ARG_B: [number, number][] = [[0, 10], [10, 20], [20, 31]];
const rng = (a: number, b: number, u: string) => (b >= 999 ? `${a}+${u}` : `${a}–${b}${u}`);

const TIPS: Record<string, string> = {
  PUTT_short: 'Circle drill: 8 balls around the hole at 3–5 ft; restart if you miss. Same routine every time.',
  PUTT_mid: 'Gate drill for start line plus a ladder at 8, 12 and 16 ft. Count makes out of 10 and log it.',
  PUTT_long: 'Lag to a towel 2 ft past the hole from 30–50 ft. Goal: every ball finishes inside 3 ft.',
  APP: 'Calibrate this yardage: hit 10 balls to one flag, note carry and dispersion, then pick the club that covers the middle of the green.',
  ARG_rough: 'From rough, open the face slightly and land it on a spot; play 10 balls to 3 different pins and track up-and-downs.',
  ARG: 'One club, three landing spots. Track how many finish inside 6 ft out of 10.',
  OTT_pen: 'Pick a target that takes the penalty side out of play, even at the cost of 20 yards. A 3-wood off tight tees is often the right call.',
  OTT: 'Work on centredness of contact (spray the face) before chasing speed: fairways and distance both follow.',
};

export function focusCards(shots: ShotRec[], nRounds: number, goal: number): FocusCard[] {
  if (!nRounds) return [];
  const cards: FocusCard[] = [];
  const catTotals: Record<SGCat, number> = { OTT: 0, APP: 0, ARG: 0, PUTT: 0 };
  shots.forEach((s) => (catTotals[s.cat] += 1));
  const add = (key: string, title: string, cat: SGCat, list: ShotRec[], tip: string) => {
    if (list.length < 3) return;
    const sgPerRnd = list.reduce((a, s) => a + s.sg, 0) / nRounds;
    // goal benchmark for this slice = its share of the category's shots × the goal-level category loss
    const bench = goalSG(goal, cat) * (list.length / Math.max(1, catTotals[cat]));
    const gain = bench - sgPerRnd;
    if (gain > 0.05) cards.push({ key, title, cat, gain, share: 0, tip, shots: list.length });
  };
  for (const [a, b] of PUTT_B) add(`P${a}`, `${rng(a, b, 'ft')} putts`, 'PUTT', shots.filter((s) => s.cat === 'PUTT' && s.start >= a && s.start < b), TIPS[a < 7 ? 'PUTT_short' : a < 25 ? 'PUTT_mid' : 'PUTT_long']);
  for (const [a, b] of APP_B) add(`A${a}`, `${rng(a, b, ' yds')} approaches`, 'APP', shots.filter((s) => s.cat === 'APP' && s.start >= a && s.start < b), TIPS.APP);
  for (const lie of ['rough', 'fairway', 'sand'] as Lie[]) for (const [a, b] of ARG_B)
    add(`G${lie}${a}`, `${rng(a, b - 1, ' yds')} from ${lie}`, 'ARG', shots.filter((s) => s.cat === 'ARG' && s.lie === lie && s.start >= a && s.start < b), TIPS[lie === 'rough' ? 'ARG_rough' : 'ARG']);
  const tee = shots.filter((s) => s.cat === 'OTT');
  add('Dpen', 'Driving penalties', 'OTT', tee.filter((s) => s.penalty), TIPS.OTT_pen);
  add('Dplay', 'Tee shots in play', 'OTT', tee.filter((s) => !s.penalty), TIPS.OTT);
  cards.sort((x, y) => y.gain - x.gain);
  const top = cards.slice(0, 3);
  const sum = top.reduce((a, c) => a + c.gain, 0);
  top.forEach((c) => (c.share = sum ? c.gain / sum : 0));
  return top;
}

// ---------------------------------------------------------------- mental game
/** Bad hole = double bogey or worse. Bounce back = next hole par or better; repeat = next hole also double+. */
export function mentalGame(sc: Scoped[]) {
  let bad = 0, bounce = 0, repeat = 0;
  for (const { s } of sc) {
    const h = s.perHole;
    for (let i = 0; i < h.length - 1; i++) {
      if (h[i].toPar == null || h[i].toPar! < 2 || h[i + 1].toPar == null) continue;
      bad++; if (h[i + 1].toPar! <= 0) bounce++; if (h[i + 1].toPar! >= 2) repeat++;
    }
  }
  return { bad, bounce: bad ? bounce / bad : 0, repeat: bad ? repeat / bad : 0 };
}

// ---------------------------------------------------------------- highlights

export interface Highlight { icon: string; label: string; where: string; value: string }

export function highlights(sc: Scoped[], shots: ShotRec[]): Highlight[] {
  const out: Highlight[] = [];
  const holed = shots.filter((s) => s.cat === 'PUTT' && s.holed).sort((a, b) => b.start - a.start)[0];
  if (holed) out.push({ icon: '⛳', label: 'Longest putt made', where: holed.courseName, value: `${Math.round(holed.start)} ft` });
  const drive = shots.filter((s) => s.teeShot && s.club === 'Dr' && s.traveled).sort((a, b) => b.traveled! - a.traveled!)[0];
  if (drive) out.push({ icon: '➶', label: 'Longest drive', where: drive.courseName, value: `${Math.round(drive.traveled!)} yd` });
  const full = sc.filter((x) => x.s.holesPlayed === 18).sort((a, b) => a.s.score - b.s.score)[0];
  if (full) out.push({ icon: '★', label: 'Best 18-hole round', where: full.round.courseName, value: `${full.s.score} (${full.s.toPar >= 0 ? '+' : ''}${full.s.toPar})` });
  const birdies = [...sc].sort((a, b) => b.s.dist.birdie + b.s.dist.eagle - (a.s.dist.birdie + a.s.dist.eagle))[0];
  if (birdies && birdies.s.dist.birdie + birdies.s.dist.eagle > 0) out.push({ icon: '◆', label: 'Most birdies', where: birdies.round.courseName, value: String(birdies.s.dist.birdie + birdies.s.dist.eagle) });
  let parRun = 0, bestPar = 0, birdRun = 0, bestBird = 0;
  for (const { s } of sc) for (const h of s.perHole) {
    if (h.toPar == null) continue;
    parRun = h.toPar <= 0 ? parRun + 1 : 0; bestPar = Math.max(bestPar, parRun);
    birdRun = h.toPar < 0 ? birdRun + 1 : 0; bestBird = Math.max(bestBird, birdRun);
  }
  if (bestPar) out.push({ icon: '▲', label: 'Par-or-better streak', where: `${sc.length} rounds`, value: `${bestPar} holes` });
  if (bestBird > 1) out.push({ icon: '▲', label: 'Birdie streak', where: `${sc.length} rounds`, value: `${bestBird} holes` });
  const sgShot = shots.filter((s) => s.shotIndex >= 0).sort((a, b) => b.sg - a.sg)[0];
  if (sgShot) out.push({ icon: '✦', label: 'Best shot (SG)', where: `#${sgShot.hole} ${sgShot.courseName}`, value: `+${sgShot.sg.toFixed(2)}` });
  return out;
}

// ---------------------------------------------------------------- clubs

export interface ClubStats {
  club: Club; n: number; smart: number; lo: number; hi: number; longest: number;
  byLie: Partial<Record<Lie, { avg: number; n: number }>>;
  sgPerShot: number; sgN: number; sgTotal: number;
  latMean: number; latSpread: number; leftPct: number; rightPct: number; depthSpread: number;
  pts: { along: number; lateral: number; sg: number; label: string }[];
  recent: ShotRec[];
}

const q = (xs: number[], p: number) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };
const sd = (xs: number[]) => { if (xs.length < 2) return 0; const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)); };

/** Full-swing shots used for distances: no penalties, no recovery punches, not partial chips. */
export function clubStats(shots: ShotRec[], club: Club): ClubStats {
  const all = shots.filter((s) => s.club === club && s.shotIndex >= 0);
  const dist = all.filter((s) => s.traveled != null && !s.penalty && s.lie !== 'recovery' && s.traveled! > 0.6 * Math.min(s.start, 400) && s.traveled! > 20);
  const d = dist.map((s) => s.traveled!);
  const byLie: ClubStats['byLie'] = {};
  for (const s of dist) { const b = (byLie[s.lie] ??= { avg: 0, n: 0 }); b.avg = (b.avg * b.n + s.traveled!) / (b.n + 1); b.n++; }
  const lat = all.filter((s) => s.lateral != null && !s.penalty).map((s) => s.lateral!);
  const alongs = all.filter((s) => s.along != null && !s.penalty).map((s) => s.along!);
  return {
    club, n: dist.length, smart: q(d, 0.5), lo: q(d, 0.25), hi: q(d, 0.75), longest: d.length ? Math.max(...d) : 0, byLie,
    sgPerShot: all.length ? all.reduce((a, s) => a + s.sg, 0) / all.length : 0, sgN: all.length, sgTotal: all.reduce((a, s) => a + s.sg, 0),
    latMean: lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length : 0, latSpread: sd(lat), depthSpread: sd(alongs),
    leftPct: lat.length ? lat.filter((x) => x < -3).length / lat.length : 0, rightPct: lat.length ? lat.filter((x) => x > 3).length / lat.length : 0,
    pts: all.filter((s) => s.along != null && s.lateral != null).map((s) => ({ along: s.along!, lateral: s.lateral!, sg: s.sg, label: `#${s.hole} ${s.courseName}` })),
    recent: [...all].sort((a, b) => b.date.localeCompare(a.date) || b.hole - a.hole).slice(0, 20),
  };
}

// ---------------------------------------------------------------- category drill-down

export function catDetail(shots: ShotRec[], cat: SGCat, nRounds: number) {
  const list = shots.filter((s) => s.cat === cat);
  const per = (xs: ShotRec[]) => (nRounds ? xs.reduce((a, s) => a + s.sg, 0) / nRounds : 0);
  const byLie = (['tee', 'fairway', 'rough', 'sand', 'recovery', 'green'] as Lie[])
    .map((lie) => { const xs = list.filter((s) => s.lie === lie); return { lie, n: xs.length, sgRnd: per(xs) }; }).filter((x) => x.n);
  const buckets = cat === 'PUTT' ? PUTT_B : cat === 'APP' ? APP_B : cat === 'ARG' ? ARG_B : [[0, 200], [200, 240], [240, 280], [280, 999]] as [number, number][];
  const unit = cat === 'PUTT' ? 'ft' : ' yds';
  const byDist = buckets.map(([a, b]) => { const xs = list.filter((s) => (cat === 'OTT' ? (s.traveled ?? 0) : s.start) >= a && (cat === 'OTT' ? (s.traveled ?? 0) : s.start) < b); return { label: rng(a, b, unit), n: xs.length, sgRnd: per(xs), sgShot: xs.length ? per(xs) * nRounds / xs.length : 0 }; });
  const clubs = [...new Set(list.map((s) => s.club))].map((club) => { const xs = list.filter((s) => s.club === club); return { club, n: xs.length, sgShot: xs.reduce((a, s) => a + s.sg, 0) / xs.length }; }).sort((a, b) => b.sgShot - a.sgShot);
  // approach result vs green: GIR-type outcome and miss direction (needs a finish position)
  let gir = 0, long = 0, short = 0, left = 0, right = 0, n = 0;
  if (cat === 'APP') for (const s of list) {
    if (s.start > 220) continue;
    if (s.endLie == null || s.along == null || s.lateral == null) continue;
    n++;
    if (s.endLie === 'green' || s.endLie === 'holed') { gir++; continue; }
    const over = s.along - s.start; // + = past the pin
    if (Math.abs(over) >= Math.abs(s.lateral)) { if (over > 0) long++; else short++; } else if (s.lateral > 0) right++; else left++;
  }
  // tee: fairway / miss left / miss right
  let fw = 0, ml = 0, mr = 0, pen = 0;
  if (cat === 'OTT') for (const s of list) {
    if (s.penalty) { pen++; continue; }
    if (s.endLie === 'fairway' || s.endLie === 'green') fw++; else if ((s.lateral ?? 0) < 0) ml++; else mr++;
  }
  const lat = list.filter((s) => s.lateral != null && !s.penalty).map((s) => s.lateral!);
  return {
    n: list.length, sgRnd: per(list), sgShot: list.length ? list.reduce((a, s) => a + s.sg, 0) / list.length : 0,
    byLie, byDist, clubs, approach: { n, gir, long, short, left, right }, tee: { fw, ml, mr, pen },
    latSpread: sd(lat),
    pts: list.filter((s) => s.along != null && s.lateral != null && (cat !== 'APP' || s.start <= 220)).map((s) => ({ along: cat === 'APP' ? s.along! - s.start : s.along!, lateral: s.lateral!, sg: s.sg, label: `#${s.hole} ${s.club}` })),
  };
}

// ---------------------------------------------------------------- passport

export function passport(courses: Course[], sc: Scoped[]) {
  const byCourse = courses.map((c) => {
    const rs = sc.filter((x) => x.course.id === c.id);
    const full = rs.filter((x) => x.s.holesPlayed === c.holes.length);
    return {
      course: c, rounds: rs.length,
      avg: full.length ? full.reduce((a, x) => a + x.s.score, 0) / full.length : null,
      best: full.length ? full.reduce((b, x) => (x.s.score < b.s.score ? x : b)) : null,
      trend: full.map((x) => x.s.score),
    };
  }).filter((x) => x.rounds).sort((a, b) => b.rounds - a.rounds);
  return {
    courses: byCourse.length, rounds: sc.length,
    holes: sc.reduce((a, x) => a + x.s.holesPlayed, 0),
    shots: sc.reduce((a, x) => a + x.s.score, 0),
    byCourse,
  };
}

// ---------------------------------------------------------------- round story

export function roundStory(course: Course, round: Round, s: RoundStats, goal: number) {
  const shots = shotTable([course], [round]);
  const per18 = s.trackedHoles ? 18 / s.trackedHoles : 0;
  const gradeCat = SG_CATS.map((c) => ({ c, sg: s.sg[c], hcp: hcpFromSG(s.sg[c] * per18, c) }));
  const best = [...gradeCat].sort((a, b) => b.sg - a.sg)[0], worst = [...gradeCat].sort((a, b) => a.sg - b.sg)[0];
  const front = s.perHole.slice(0, 9).reduce((a, h) => a + (h.score ?? 0), 0), back = s.perHole.slice(9).reduce((a, h) => a + (h.score ?? 0), 0);
  // cumulative SG by hole, best/worst 3-hole stretch
  let run = 0; const arc = s.perHole.map((h) => (run += h.tracked ? h.sgTotal : 0));
  let bestW = { i: -1, v: -Infinity }, worstW = { i: -1, v: Infinity };
  for (let i = 0; i + 3 <= s.perHole.length; i++) {
    const v = s.perHole.slice(i, i + 3).reduce((a, h) => a + (h.tracked ? h.sgTotal : 0), 0);
    if (v > bestW.v) bestW = { i, v }; if (v < worstW.v) worstW = { i, v };
  }
  const clubs = [...new Set(shots.filter((x) => x.shotIndex >= 0).map((x) => x.club))]
    .map((club) => { const xs = shots.filter((x) => x.club === club && x.shotIndex >= 0); return { club, n: xs.length, sg: xs.reduce((a, x) => a + x.sg, 0) }; })
    .filter((x) => x.n >= 2).sort((a, b) => b.sg - a.sg);
  const drives = shots.filter((x) => x.teeShot && x.par >= 4 && x.traveled).map((x) => x.traveled!);
  const tee = catDetail(shots, 'OTT', 1).tee;
  const vsGoal = s.trackedHoles ? s.sgTotal - goalSG(goal) * (s.trackedHoles / 18) : null;
  const persona = s.penalties >= 3 ? 'The adventurer' : s.dist.birdie + s.dist.eagle >= 3 ? 'The shot-maker' : s.dist.double >= 4 ? 'The grinder' : 'The steady player';
  const summary = s.trackedHoles
    ? `${labelOf(best.c)} ${best.sg >= 0 ? 'was the strength today' : 'held up best'} (${sgs(best.sg)} vs Tour), while ${labelOf(worst.c).toLowerCase()} cost the most (${sgs(worst.sg)}). ` +
      `${s.dist.par + s.dist.birdie + s.dist.eagle} pars or better kept the card together.` + (s.holesPlayed === 18 ? ` Front nine ${front}, back nine ${back}.` : '')
    : `Scored ${s.score} (${s.toPar >= 0 ? '+' : ''}${s.toPar}). Track shots to unlock the full round story.`;
  const distancePlayed = course.holes.reduce((a, h, i) => a + (round.holes[i] && (round.holes[i].holed || round.holes[i].manualScore != null) ? distYd(h.tee, h.green) : 0), 0);
  return { persona, summary, gradeCat, arc, bestW, worstW, mvp: clubs[0], clubs: clubs.slice(0, 3), drives, tee, vsGoal, distancePlayed, front, back };
}

const labelOf = (c: SGCat) => ({ OTT: 'Driving', APP: 'Approach', ARG: 'Short game', PUTT: 'Putting' })[c];
const sgs = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);

/** Up-and-down: a hole whose last full shot was from inside 30 yds (off the green), then ≤1 putt. */
export function upAndDown(course: Course, round: Round) {
  let ch = 0, ok = 0;
  course.holes.forEach((h, i) => {
    const hs = round.holes[i]; if (!hs || !(hs.holed || hs.putts != null) || !hs.shots.length) return;
    const last = hs.shots[hs.shots.length - 1];
    if (last.lie === 'green' || distYd(last.pos, pinOf(h, hs)) > 30) return;
    ch++; if ((hs.putts ?? 0) <= 1) ok++;
  });
  return { ch, ok };
}
