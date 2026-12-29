import type { Club, LL } from './types';
import { CLUBS } from './types';
import { bearing, destination } from './geo';
import { suggestClub, type ClubDist } from './clubs';
import type { ShotRec } from './insights';

/**
 * Personal miss pattern per club, as fractions of the shot's distance so it scales with carry:
 *   side / depth  = 1 standard deviation sideways / long-short
 *   biasSide      = average miss (+ = right), biasDepth (+ = long)
 *
 * Estimated from tracked shots, then shrunk toward a prior with weight n / (n + K):
 *   generic mid-handicap pattern → your all-clubs pattern → this club.
 * Limits: the aim is assumed (the pin, or the dogleg corner off the tee), so a shot you meant to
 * play away from the pin counts as a miss; depth error only comes from approaches at the pin.
 */
export interface Ratios { side: number; depth: number; biasSide: number; biasDepth: number; nSide: number; nDepth: number }
export interface Pattern { side: number; depth: number; biasSide: number; biasDepth: number; club: Club; n: number; source: 'club' | 'all' | 'generic' }

export const GENERIC: Ratios = { side: 0.075, depth: 0.06, biasSide: 0, biasDepth: 0, nSide: 0, nDepth: 0 };
const K = 8; // shots needed to give your own data half the weight

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const variance = (xs: number[]) => { if (xs.length < 2) return 0; const m = mean(xs); return xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1); };

function estimate(shots: ShotRec[], prior: Ratios, reach: Partial<Record<string, number>>): Ratios {
  // sideways: any full shot with a finish spot, as a fraction of how far it went
  const side = shots.filter((s) => s.lateral != null && (s.traveled ?? 0) > 25).map((s) => s.lateral! / s.traveled!);
  // long/short: approaches at the pin that the club could reach (a lay-up isn't a short miss)
  const depth = shots.filter((s) => s.along != null && !s.teeShot && s.cat === 'APP' && s.start <= (reach[s.club] ?? 0) * 1.1 + 5)
    .map((s) => (s.along! - s.start) / s.start);
  const ws = side.length / (side.length + K), wd = depth.length / (depth.length + K);
  const blendSD = (own: number[], p: number, w: number) => Math.sqrt(w * (own.length >= 2 ? variance(own) : p * p) + (1 - w) * p * p);
  return {
    side: blendSD(side, prior.side, ws), depth: blendSD(depth, prior.depth, wd),
    biasSide: ws * (side.length ? mean(side) : 0) + (1 - ws) * prior.biasSide,
    biasDepth: wd * (depth.length ? mean(depth) : 0) + (1 - wd) * prior.biasDepth,
    nSide: side.length, nDepth: depth.length,
  };
}

/** Usable full swings: no penalties, not from trouble, not chips or putts. */
const fullSwings = (shots: ShotRec[]) => shots.filter((s) => s.shotIndex >= 0 && !s.penalty && s.lie !== 'recovery' && s.lie !== 'green' && s.cat !== 'ARG' && (s.traveled ?? 0) > 0.6 * Math.min(s.start, 400));

export function missPatterns(shots: ShotRec[]): Record<Club, Ratios> & { all: Ratios } {
  const full = fullSwings(shots);
  // each club's typical full distance (median), to tell real approaches from lay-ups
  const reach: Partial<Record<string, number>> = {};
  for (const c of CLUBS) {
    const d = full.filter((s) => s.club === c && s.traveled != null).map((s) => s.traveled!).sort((a, b) => a - b);
    if (d.length >= 3) reach[c] = d[Math.floor(d.length / 2)];
  }
  const all = estimate(full, GENERIC, reach);
  const out = { all } as Record<Club, Ratios> & { all: Ratios };
  for (const c of CLUBS) out[c] = estimate(full.filter((s) => s.club === c), all, reach);
  return out;
}

/** The pattern for a shot of `carry` yards, using the club you'd hit that far. */
export function patternFor(carry: number, pats: (Record<Club, Ratios> & { all?: Ratios }) | null, clubDist: Record<Club, ClubDist>, bag?: Club[]): Pattern {
  const club = suggestClub(carry, clubDist, bag);
  const r = pats?.[club] ?? GENERIC;
  const n = r.nSide;
  return {
    side: Math.max(3, r.side * carry), depth: Math.max(3, r.depth * carry),
    biasSide: r.biasSide * carry, biasDepth: r.biasDepth * carry, club, n,
    source: n > 0 ? 'club' : pats?.all && pats.all.nSide > 0 ? 'all' : 'generic',
  };
}

/** k-SD ellipse of the pattern round an aim point (k=1 holds ~39% of shots, k=2 ~86%: 1 − e^(−k²/2)). */
export function patternEllipse(from: LL, aim: LL, p: Pattern, carry: number, k = 1): LL[] {
  const b = bearing(from, aim);
  return Array.from({ length: 28 }, (_, i) => {
    const t = (i / 28) * 2 * Math.PI;
    const along = carry + p.biasDepth + k * p.depth * Math.cos(t), side = p.biasSide + k * p.side * Math.sin(t);
    return destination(destination(from, b, Math.max(1, along) / 1.0936), b + 90, side / 1.0936);
  });
}
