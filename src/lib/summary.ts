import type { Course, Round } from './types';
import { holeSG, roundStats, SG_CATS, type RoundStats, type SGCat } from './sg';
import { goalSG, scopedRounds, upAndDown } from './insights';
import { puttFacts } from './putting';

const CAT = { OTT: 'Driving', APP: 'Approach', ARG: 'Short game', PUTT: 'Putting' } as const;

/** One round's headline numbers, scaled to 18 holes where it makes sense. */
function metrics(course: Course, round: Round, s: RoundStats) {
  const k = s.holesPlayed ? 18 / s.holesPlayed : 0, kt = s.trackedHoles ? 18 / s.trackedHoles : 0;
  const three = s.perHole.filter((h) => (h.putts ?? 0) >= 3).length;
  const ud = upAndDown(course, round);
  return {
    toPar: s.toPar * k, fir: s.firChances ? s.firHit / s.firChances : null, gir: s.girChances ? s.girHit / s.girChances : null,
    putts: s.puttHoles ? (s.putts / s.puttHoles) * 18 : null, three: s.puttHoles ? (three / s.puttHoles) * 18 : null,
    ud: ud.ch ? ud.ok / ud.ch : null, pen: s.penalties * k,
    sg: Object.fromEntries(SG_CATS.map((c) => [c, s.trackedHoles ? s.sg[c] * kt : null])) as Record<SGCat, number | null>,
  };
}
type M = ReturnType<typeof metrics>;
const avgOf = (ms: M[], f: (m: M) => number | null) => { const xs = ms.map(f).filter((v): v is number => v != null); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };

export interface CompareRow { label: string; today: number | null; avg: number | null; fmt: 'pct' | 'n1' | 'sg'; higherBetter: boolean }
export interface Takeaway { tone: 'pos' | 'neg' | 'neutral'; title: string; detail: string }

export function roundSummary(course: Course, round: Round, courses: Course[], rounds: Round[], goal: number) {
  const s = roundStats(course, round);
  if (!s.holesPlayed) return null;
  const today = metrics(course, round, s);
  const hist = scopedRounds(courses, rounds.filter((r) => r.finished && r.id !== round.id && r.date <= round.date), 10);
  const hm = hist.map((x) => metrics(x.course, x.round, x.s));
  const row = (label: string, f: (m: M) => number | null, fmt: CompareRow['fmt'], higherBetter: boolean): CompareRow => ({ label, today: f(today), avg: avgOf(hm, f), fmt, higherBetter });
  const compare: CompareRow[] = [
    row('Score vs par / 18', (m) => m.toPar, 'n1', false),
    row('Fairways', (m) => m.fir, 'pct', true), row('Greens in reg.', (m) => m.gir, 'pct', true),
    row('Up and down', (m) => m.ud, 'pct', true), row('Putts / 18', (m) => m.putts, 'n1', false),
    row('3-putts / 18', (m) => m.three, 'n1', false), row('Penalties / 18', (m) => m.pen, 'n1', false),
    ...SG_CATS.map((c) => row(`SG ${CAT[c].toLowerCase()} / 18`, (m) => m.sg[c], 'sg', true)),
  ];

  // takeaways: categories ranked by today vs your usual (or vs your goal when there is no history yet)
  const vsUsual = hm.length >= 2;
  const ranked = SG_CATS.filter((c) => today.sg[c] != null).map((c) => {
    const base = vsUsual ? avgOf(hm, (m) => m.sg[c]) ?? goalSG(goal, c) : goalSG(goal, c);
    return { c, d: today.sg[c]! - base, base };
  }).sort((a, b) => b.d - a.d);
  const evidence = (c: SGCat): string => {
    const holes = course.holes.map((h, i) => ({ h, hs: round.holes[i] })).filter((x) => x.hs?.holed);
    if (c === 'PUTT') {
      const f = puttFacts([course], [round]).facts, short = f.filter((x) => x.ft <= 6);
      const three = s.perHole.filter((h) => (h.putts ?? 0) >= 3).length;
      return [`${s.putts} putts`, three ? `${three} three-putt${three > 1 ? 's' : ''}` : 'no three-putts', short.length ? `${short.filter((x) => x.made).length}/${short.length} made inside 6 ft` : ''].filter(Boolean).join(', ');
    }
    if (c === 'OTT') return `${s.firHit}/${s.firChances} fairways${holes.some((x) => x.hs.shots[0]?.penalty) ? `, ${holes.filter((x) => x.hs.shots[0]?.penalty).length} tee-shot penalt${holes.filter((x) => x.hs.shots[0]?.penalty).length > 1 ? 'ies' : 'y'}` : ''}`;
    if (c === 'APP') return `${s.girHit}/${s.girChances} greens in regulation`;
    const ud = upAndDown(course, round); return ud.ch ? `${ud.ok}/${ud.ch} up and downs` : 'few short-game shots';
  };
  const per = vsUsual ? 'your usual' : `a ${goal} handicap`;
  const takeaways: Takeaway[] = [];
  const best = ranked[0], worst = ranked[ranked.length - 1];
  if (best && best.d > 0.3) takeaways.push({ tone: 'pos', title: `${CAT[best.c]} was the strength`, detail: `${best.d.toFixed(1)} strokes better than ${per} (per 18): ${evidence(best.c)}.` });
  if (worst && worst !== best && worst.d < -0.3) takeaways.push({ tone: 'neg', title: `${CAT[worst.c]} cost the most`, detail: `${(-worst.d).toFixed(1)} strokes worse than ${per} (per 18): ${evidence(worst.c)}.` });
  // costliest hole and its worst shot
  const holeSgs = course.holes.map((h, i) => ({ h, i, sg: round.holes[i] ? holeSG(h, round.holes[i]) : [] })).filter((x) => x.sg.length);
  const costly = holeSgs.map((x) => ({ ...x, tot: x.sg.reduce((a, y) => a + y.sg, 0) })).sort((a, b) => a.tot - b.tot)[0];
  if (costly && costly.tot < -0.8) {
    const w = [...costly.sg].sort((a, b) => a.sg - b.sg)[0];
    const hs = round.holes[costly.i];
    const what = w.shotIndex >= 0 ? `${hs.shots[w.shotIndex].club} from the ${w.startLie}${hs.shots[w.shotIndex].penalty ? ' (penalty)' : ''} → ${w.endDesc}` : `putting from ${Math.round(w.startDist)} ft`;
    takeaways.push({ tone: 'neg', title: `Hole ${costly.h.number} was the costliest`, detail: `${(-costly.tot).toFixed(1)} strokes lost vs Tour. Biggest single loss: ${what} (${w.sg.toFixed(2)}).` });
  }
  if (!takeaways.length) takeaways.push({ tone: 'neutral', title: 'An even round', detail: `No category was more than 0.3 strokes per 18 away from ${per}.` });

  // putting detail, when entered putt by putt
  const f = puttFacts([course], [round]).facts.filter((x) => x.detailed);
  const band = (lo: number, hi: number) => { const xs = f.filter((x) => x.ft > lo && x.ft <= hi); return { made: xs.filter((x) => x.made).length, n: xs.length }; };
  const lags = f.filter((x) => x.ft >= 20 && !x.made);
  const misses = f.filter((x) => !x.made);
  const putting = f.length ? {
    n: f.length, in6: band(0, 6), mid: band(6, 15), long: band(15, 999),
    longestMade: Math.max(0, ...f.filter((x) => x.made).map((x) => x.ft)),
    lagLeave: lags.length ? lags.reduce((a, x) => a + (x.leaveFt ?? 0), 0) / lags.length : null, lagN: lags.length,
    short: misses.filter((x) => x.long === 'short').length, longMiss: misses.filter((x) => x.long === 'long').length,
    left: misses.filter((x) => x.side === 'left').length, right: misses.filter((x) => x.side === 'right').length,
  } : null;
  return { s, compare, takeaways: takeaways.slice(0, 3), vsUsual, nHist: hm.length, putting };
}
