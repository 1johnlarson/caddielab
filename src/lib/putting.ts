import type { Break, Course, HoleScore, PuttRec, Round, Slope } from './types';
import { expected } from './sg';

/**
 * Putting: intake helpers and the putting profile.
 *
 * Tour make % comes from the same expected-strokes table as strokes gained:
 *   E(d) = p·1 + (1 − p)·(1 + E_leave)  ⇒  p = 1 − (E(d) − 1) / E_leave,
 * with E_leave ≈ 1.0–1.1 (longer putts leave longer second putts). Approximate, but consistent with SG.
 */
export function tourMakePct(ft: number): number {
  const e = expected('green', Math.max(1, ft));
  const eLeave = 1 + Math.min(0.12, 0.003 * ft);
  return Math.max(0, Math.min(1, 1 - (e - 1) / eLeave));
}

/** Strokes gained for one putt vs Tour. */
export const puttSG = (p: PuttRec) => expected('green', Math.max(1, p.ft)) - (p.leaveFt > 0 ? expected('green', Math.max(1, p.leaveFt)) : 0) - 1;

/** Keep the summary fields in step with the log. */
export function withLog(log: PuttRec[]): Pick<HoleScore, 'puttLog' | 'putts' | 'firstPuttFt'> {
  return { puttLog: log, putts: log.length, firstPuttFt: log[0]?.ft ?? null };
}

/** Wilson 95% interval for k successes in n. */
export function wilson(k: number, n: number): [number, number] {
  if (!n) return [0, 1];
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

export interface PuttFact {
  roundId: string; date: string; hole: number; idx: number; // putt number on the hole (0 = first)
  ft: number; made: boolean; leaveFt?: number; // leave unknown for count-only holes
  long?: 'short' | 'long'; side?: 'left' | 'right'; brk?: Break; slope?: Slope;
  detailed: boolean;
}

/** Every putt we know about. Count-only holes contribute their first putt (made if 1 putt). */
export function puttFacts(courses: Course[], rounds: Round[]): { facts: PuttFact[]; holes: { putts: number; firstFt: number | null; roundId: string }[] } {
  const facts: PuttFact[] = [], holes: { putts: number; firstFt: number | null; roundId: string }[] = [];
  for (const r of rounds) {
    const c = courses.find((x) => x.id === r.courseId); if (!c) continue;
    c.holes.forEach((h, i) => {
      const hs = r.holes[i]; if (!hs || !hs.holed || !hs.putts) return;
      holes.push({ putts: hs.putts, firstFt: hs.firstPuttFt, roundId: r.id });
      if (hs.puttLog?.length) hs.puttLog.forEach((p, k) => facts.push({ roundId: r.id, date: r.date, hole: h.number, idx: k, ft: p.ft, made: p.leaveFt === 0, leaveFt: p.leaveFt, long: p.long, side: p.side, brk: p.brk, slope: p.slope, detailed: true }));
      else if (hs.firstPuttFt) facts.push({ roundId: r.id, date: r.date, hole: h.number, idx: 0, ft: hs.firstPuttFt, made: hs.putts === 1, detailed: false });
    });
  }
  return { facts, holes };
}

export const PUTT_BANDS: [number, number, string][] = [[0, 3, '0–3 ft'], [3, 6, '3–6 ft'], [6, 10, '6–10 ft'], [10, 15, '10–15 ft'], [15, 20, '15–20 ft'], [20, 30, '20–30 ft'], [30, 999, '30+ ft']];

export function puttingProfile(facts: PuttFact[], holes: { putts: number; firstFt: number | null }[], nRounds: number) {
  const bands = PUTT_BANDS.map(([lo, hi, label]) => {
    const xs = facts.filter((f) => f.ft > lo && f.ft <= hi);
    const k = xs.filter((f) => f.made).length;
    const tour = xs.length ? xs.reduce((a, f) => a + tourMakePct(f.ft), 0) / xs.length : tourMakePct((lo + Math.min(hi, 45)) / 2);
    return { label, n: xs.length, made: k, pct: xs.length ? k / xs.length : 0, ci: wilson(k, xs.length), tour };
  });
  const nh = holes.length;
  const one = holes.filter((h) => h.putts === 1).length, three = holes.filter((h) => h.putts >= 3).length;
  const lagAll = facts.filter((f) => f.detailed && f.ft >= 20);
  const lagMiss = lagAll.filter((f) => !f.made);
  const avgLeave = lagMiss.length ? lagMiss.reduce((a, f) => a + (f.leaveFt ?? 0), 0) / lagMiss.length : 0;
  const inside3 = lagAll.filter((f) => f.made || (f.leaveFt ?? 99) <= 3).length;
  const misses = facts.filter((f) => f.detailed && !f.made);
  const dirN = (k: keyof PuttFact, v: string) => misses.filter((f) => f[k] === v).length;
  const withDepth = misses.filter((f) => f.long).length, withSide = misses.filter((f) => f.side).length;
  const mid = facts.filter((f) => f.ft > 4 && f.ft <= 20);
  const by = <T extends string>(k: 'brk' | 'slope', vals: T[]) => vals.map((v) => { const xs = mid.filter((f) => f[k] === v); const m = xs.filter((f) => f.made).length; return { v, n: xs.length, pct: xs.length ? m / xs.length : 0, exp: xs.length ? xs.reduce((a, f) => a + tourMakePct(f.ft), 0) / xs.length : 0 }; });
  const sgFacts = facts.filter((f) => f.detailed);
  const holedFt = facts.filter((f) => f.made).reduce((a, f) => a + f.ft, 0);
  return {
    nPutts: facts.length, nDetailed: sgFacts.length, nHoles: nh, bands,
    perRound: nh ? (holes.reduce((a, h) => a + h.putts, 0) / nh) * 18 : 0,
    onePct: nh ? one / nh : 0, oneCI: wilson(one, nh), threePct: nh ? three / nh : 0, threeCI: wilson(three, nh), threePerRound: nRounds ? three / nRounds : 0,
    avgFirstFt: holes.filter((h) => h.firstFt).length ? holes.reduce((a, h) => a + (h.firstFt ?? 0), 0) / holes.filter((h) => h.firstFt).length : 0,
    lag: { n: lagAll.length, avgLeave, inside3: lagAll.length ? inside3 / lagAll.length : 0 },
    miss: { n: misses.length, short: withDepth ? dirN('long', 'short') / withDepth : 0, long: withDepth ? dirN('long', 'long') / withDepth : 0, left: withSide ? dirN('side', 'left') / withSide : 0, right: withSide ? dirN('side', 'right') / withSide : 0, withDepth, withSide },
    byBreak: by<Break>('brk', ['L', 'R', 'S']), bySlope: by<Slope>('slope', ['up', 'down', 'flat']),
    holedFtPerRound: nRounds ? holedFt / nRounds : 0,
    longestMade: Math.max(0, ...facts.filter((f) => f.made).map((f) => f.ft)),
  };
}
export type PuttingProfile = ReturnType<typeof puttingProfile>;
