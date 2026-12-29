import type { Course, Lie, Penalty, Round } from './types';
import { PENALTY_INFO } from './types';
import { SG_CATS, type SGCat } from './sg';
import { distYd } from './geo';
import { catDetail, hcpFromSG, mentalGame, scopedRounds, shotTable, type Scoped } from './insights';
import { pinOf } from './sg';
import { puttFacts, puttingProfile, wilson } from './putting';

/** A rate with its sample: k of n, with a 95% interval. Shown only once n reaches `min`. */
export interface Rate { k: number; n: number; p: number; ci: [number, number] }
const rate = (k: number, n: number): Rate => ({ k, n, p: n ? k / n : 0, ci: wilson(k, n) });
/** Mean with a 95% interval (t≈2 for small samples). */
export interface Mean { v: number; n: number; ci: [number, number] }
const mean = (xs: number[]): Mean => {
  const n = xs.length; if (!n) return { v: 0, n: 0, ci: [0, 0] };
  const v = xs.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { v, n, ci: [v, v] };
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - v) ** 2, 0) / (n - 1)), t = n < 10 ? 2.3 : 2.0, h = (t * sd) / Math.sqrt(n);
  return { v, n, ci: [v - h, v + h] };
};

export const PROFILE_MIN_ROUNDS = 3;

/** Where the approach that reached the green started (yd), and how close it finished (ft). */
function approaches(sc: Scoped[]) {
  const out: { startYd: number; lie: Lie; gir: boolean; proxFt?: number }[] = [];
  const shortGame: { sand: boolean; ok: boolean; proxFt?: number }[] = [];
  for (const { course, round } of sc) course.holes.forEach((h, i) => {
    const hs = round.holes[i]; if (!hs || !hs.holed || !hs.shots.length) return;
    const pin = pinOf(h, hs);
    const onIdx = hs.shots.length - 1; // last full shot: reached the green (or holed)
    const last = hs.shots[onIdx];
    const strokesToGreen = hs.shots.length + hs.shots.filter((s) => s.penalty).length;
    const proxFt = hs.puttLog?.[0]?.ft ?? hs.firstPuttFt ?? undefined;
    const d = distYd(last.pos, pin);
    if (last.lie !== 'green' && d > 30 && d <= 250) out.push({ startYd: d, lie: onIdx === 0 ? 'tee' as Lie : last.lie, gir: strokesToGreen <= h.par - 2, proxFt: hs.putts ? proxFt : 0 });
    if (last.lie !== 'green' && d <= 30) shortGame.push({ sand: last.lie === 'sand', ok: (hs.putts ?? 0) <= 1, proxFt: hs.putts ? proxFt : 0 });
  });
  return { out, shortGame };
}

/** Every full shot with where it finished: distance left (ft) and lie, or holed. */
function outcomes(sc: Scoped[]) {
  const out: { lie: Lie; startYd: number; endFt: number | null; endLie: Lie | 'holed' | null; penalty?: Penalty; teeShot: boolean; par: number }[] = [];
  for (const { course, round } of sc) course.holes.forEach((h, i) => {
    const hs = round.holes[i]; if (!hs || !hs.holed) return;
    const pin = pinOf(h, hs);
    hs.shots.forEach((sh, k) => {
      const next = hs.shots[k + 1];
      const first = hs.puttLog?.[0]?.ft ?? hs.firstPuttFt;
      const end = next ? { endFt: distYd(next.pos, pin) * 3, endLie: next.lie }
        : hs.putts ? { endFt: first ?? null, endLie: 'green' as Lie } : { endFt: 0, endLie: 'holed' as const };
      out.push({ lie: sh.lie, startYd: distYd(sh.pos, pin), ...end, penalty: sh.penalty, teeShot: k === 0, par: h.par });
    });
  });
  return out;
}
const avgFt = (xs: (number | null)[]) => mean(xs.filter((v): v is number => v != null && v > 0));

export const APP_BANDS: [number, number, string][] = [[30, 75, '30–75'], [75, 125, '75–125'], [125, 175, '125–175'], [175, 250, '175–250']];

export function playerProfile(courses: Course[], rounds: Round[], window: number) {
  const sc = scopedRounds(courses, rounds.filter((r) => r.finished), window);
  if (!sc.length) return null;
  const shots = shotTable(courses, sc.map((x) => x.round));
  const per18 = sc.filter((x) => x.s.holesPlayed >= 9).map((x) => (x.s.toPar * 18) / x.s.holesPlayed);
  const tracked = sc.filter((x) => x.s.trackedHoles >= 9);
  const sg18 = (c?: SGCat) => mean(tracked.map((x) => ((c ? x.s.sg[c] : x.s.sgTotal) * 18) / x.s.trackedHoles));
  const holes = sc.flatMap((x) => x.s.perHole.filter((h) => h.score != null));
  const parType = [3, 4, 5].map((p) => ({ par: p, ...mean(holes.filter((h) => h.par === p).map((h) => h.toPar!)) }));
  const nh = holes.length;
  const dist = {
    birdie: rate(holes.filter((h) => h.toPar! <= -1).length, nh), par: rate(holes.filter((h) => h.toPar === 0).length, nh),
    bogey: rate(holes.filter((h) => h.toPar === 1).length, nh), double: rate(holes.filter((h) => h.toPar! >= 2).length, nh),
  };
  const fir = rate(sc.reduce((a, x) => a + x.s.firHit, 0), sc.reduce((a, x) => a + x.s.firChances, 0));
  const gir = rate(sc.reduce((a, x) => a + x.s.girHit, 0), sc.reduce((a, x) => a + x.s.girChances, 0));
  const tee = catDetail(shots, 'OTT', sc.length);
  const teeN = tee.tee.fw + tee.tee.ml + tee.tee.mr + tee.tee.pen;
  const drives = shots.filter((s) => s.teeShot && s.club === 'Dr' && s.traveled && !s.penalty).map((s) => s.traveled!).sort((a, b) => a - b);
  const { shortGame } = approaches(sc);
  const oc = outcomes(sc);
  // approaches: every shot from 30–250 yd (par-3 tee shots included, other tee shots not); "on green" = this shot found it
  const apps = oc.filter((x) => x.startYd > 30 && x.startYd <= 250 && (x.par === 3 || !x.teeShot)).map((x) => ({
    startYd: x.startYd, lie: (x.teeShot ? 'tee' : x.lie) as Lie, gir: x.endLie === 'green' || x.endLie === 'holed', proxFt: x.endLie === 'green' ? x.endFt ?? undefined : undefined,
  }));
  const appBands = APP_BANDS.map(([lo, hi, label]) => {
    const xs = apps.filter((a) => a.startYd > lo && a.startYd <= hi);
    const prox = xs.filter((a) => a.proxFt != null && a.proxFt > 0).map((a) => a.proxFt!);
    return { label, gir: rate(xs.filter((a) => a.gir).length, xs.length), prox: mean(prox), sg: catDetail(shots.filter((s) => s.start > lo && s.start <= hi), 'APP', sc.length).sgShot };
  });
  const ud = rate(shortGame.filter((x) => x.ok).length, shortGame.length);
  const sand = rate(shortGame.filter((x) => x.sand && x.ok).length, shortGame.filter((x) => x.sand).length);
  const chipProx = mean(shortGame.filter((x) => !x.sand && x.proxFt).map((x) => x.proxFt!));
  const pf = puttFacts(courses, sc.map((x) => x.round));
  const putting = puttingProfile(pf.facts, pf.holes, sc.length);
  const penalties = mean(sc.filter((x) => x.s.holesPlayed >= 9).map((x) => (x.s.penalties * 18) / x.s.holesPlayed));
  const sgTot = sg18();
  const holes18 = sc.reduce((a, x) => a + x.s.holesPlayed, 0) / 18 || 1;

  // 1. penalties by type: how often, and the strokes lost on the shots that drew them (SG of those shots, penalty included)
  const penByType = (Object.keys(PENALTY_INFO) as Penalty[]).map((t) => {
    const xs = shots.filter((x) => x.penalty === t);
    return { type: t, label: PENALTY_INFO[t].label, n: xs.length, per18: xs.length / holes18, lost18: xs.reduce((a, x) => a + x.sg, 0) / holes18, tee: xs.filter((x) => x.teeShot).length };
  }).filter((x) => x.n);

  // 2. bunkers: greenside (within 30 yd) vs fairway bunkers
  const gsb = oc.filter((x) => x.lie === 'sand' && x.startYd <= 30), fwb = oc.filter((x) => x.lie === 'sand' && x.startYd > 30);
  const fwbSG = shots.filter((x) => x.lie === 'sand' && x.start > 30);
  const bunkers = {
    greenside: { n: gsb.length, out1: rate(gsb.filter((x) => x.endLie !== 'sand').length, gsb.length), onGreen: rate(gsb.filter((x) => x.endLie === 'green' || x.endLie === 'holed').length, gsb.length), prox: avgFt(gsb.filter((x) => x.endLie === 'green').map((x) => x.endFt)), save: sand },
    fairway: { n: fwb.length, onGreen: rate(fwb.filter((x) => x.endLie === 'green' || x.endLie === 'holed').length, fwb.length), avgStart: mean(fwb.map((x) => x.startYd)), sgShot: fwbSG.length ? fwbSG.reduce((a, x) => a + x.sg, 0) / fwbSG.length : 0 },
  };

  // 3. chipping by distance and lie (shots within 30 yd off the green, not from sand)
  const chips = oc.filter((x) => x.startYd <= 30 && x.lie !== 'sand' && x.lie !== 'green' && !x.teeShot);
  const CHIP_BANDS: [number, number, string][] = [[0, 10, '0–10'], [10, 20, '10–20'], [20, 30, '20–30']];
  const chipCell = (xs: typeof chips) => ({ n: xs.length, prox: avgFt(xs.filter((x) => x.endLie === 'green').map((x) => x.endFt)), onGreen: rate(xs.filter((x) => x.endLie === 'green' || x.endLie === 'holed').length, xs.length) });
  const chipping = {
    rows: CHIP_BANDS.map(([lo, hi, label]) => { const xs = chips.filter((x) => x.startYd > lo && x.startYd <= hi); return { label, all: chipCell(xs), fairway: chipCell(xs.filter((x) => x.lie === 'fairway')), rough: chipCell(xs.filter((x) => x.lie === 'rough' || x.lie === 'recovery')) }; }),
    chipIn: rate(chips.filter((x) => x.endLie === 'holed').length, chips.length), n: chips.length,
  };

  // 4. approach by lie
  const appByLie = (['tee', 'fairway', 'rough', 'sand', 'recovery'] as Lie[]).map((lie) => {
    const xs = apps.filter((a) => a.lie === lie);
    return { lie, gir: rate(xs.filter((a) => a.gir).length, xs.length), prox: mean(xs.filter((a) => a.proxFt).map((a) => a.proxFt!)), dist: mean(xs.map((a) => a.startYd)) };
  }).filter((x) => x.gir.n);

  // 5. front vs back nine, and scoring by hole difficulty (stroke index)
  const nine = (back: boolean) => mean(sc.filter((x) => x.course.holes.length === 18).map((x) => x.s.perHole.slice(back ? 9 : 0, back ? 18 : 9)).filter((hs) => hs.every((h) => h.score != null)).map((hs) => hs.reduce((a, h) => a + h.toPar!, 0)));
  const byHcp = [[1, 6, 'Hardest (index 1–6)'], [7, 12, 'Middle (7–12)'], [13, 18, 'Easiest (13–18)']].map(([lo, hi, label]) => ({
    label: label as string,
    ...mean(sc.flatMap((x) => x.course.holes.map((h, i) => ({ h, st: x.s.perHole[i] }))).filter(({ h, st }) => h.handicap != null && h.handicap >= (lo as number) && h.handicap <= (hi as number) && st.toPar != null).map(({ st }) => st.toPar!)),
  }));
  return {
    nRounds: sc.length, nHoles: nh, nTracked: tracked.length,
    level: sc.length >= 10 ? 'solid' : sc.length >= 5 ? 'established' : sc.length >= PROFILE_MIN_ROUNDS ? 'provisional' : 'too few',
    toPar18: mean(per18), sgTotal: sgTot, hcp: tracked.length ? hcpFromSG(sgTot.v) : null,
    sgCats: SG_CATS.map((c) => ({ cat: c, ...sg18(c), hcp: hcpFromSG(sg18(c).v, c) })),
    parType, dist, mental: mentalGame(sc), penalties,
    tee: { fir, missL: rate(tee.tee.ml, teeN), missR: rate(tee.tee.mr, teeN), pen: rate(tee.tee.pen, teeN), driveMed: drives.length ? drives[Math.floor(drives.length / 2)] : 0, drives: drives.length, latSpread: tee.latSpread },
    approach: { gir, bands: appBands, n: apps.length },
    short: { ud, sand, chipProx, n: shortGame.length },
    putting,
    penByType, bunkers, chipping, appByLie, nines: { front: nine(false), back: nine(true) }, byHcp,
  };
}
export type PlayerProfile = NonNullable<ReturnType<typeof playerProfile>>;
