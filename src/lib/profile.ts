import type { Course, Round } from './types';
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
  const out: { startYd: number; gir: boolean; proxFt?: number }[] = [];
  const shortGame: { sand: boolean; ok: boolean; proxFt?: number }[] = [];
  for (const { course, round } of sc) course.holes.forEach((h, i) => {
    const hs = round.holes[i]; if (!hs || !hs.holed || !hs.shots.length) return;
    const pin = pinOf(h, hs);
    const onIdx = hs.shots.length - 1; // last full shot: reached the green (or holed)
    const last = hs.shots[onIdx];
    const strokesToGreen = hs.shots.length + hs.shots.filter((s) => s.penalty).length;
    const proxFt = hs.puttLog?.[0]?.ft ?? hs.firstPuttFt ?? undefined;
    const d = distYd(last.pos, pin);
    if (last.lie !== 'green' && d > 30 && d <= 250) out.push({ startYd: d, gir: strokesToGreen <= h.par - 2, proxFt: hs.putts ? proxFt : 0 });
    if (last.lie !== 'green' && d <= 30) shortGame.push({ sand: last.lie === 'sand', ok: (hs.putts ?? 0) <= 1, proxFt: hs.putts ? proxFt : 0 });
  });
  return { out, shortGame };
}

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
  const { out: apps, shortGame } = approaches(sc);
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
  };
}
export type PlayerProfile = NonNullable<ReturnType<typeof playerProfile>>;
