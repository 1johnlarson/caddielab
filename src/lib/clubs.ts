import type { Club, Course, Round } from './types';
import { CLUBS, DEFAULT_BAG, DEFAULT_CLUB_YDS } from './types';
import { holeSG } from './sg';

export interface ClubDist { club: Club; avg: number; max: number; n: number; source: 'you' | 'default' }

/** Average distance by club from tracked shots (penalty and stroke-and-distance shots excluded). */
export function clubDistances(courses: Course[], rounds: Round[], mine: Partial<Record<Club, number>> = {}): Record<Club, ClubDist> {
  const acc: Record<string, number[]> = {};
  for (const r of rounds) {
    const c = courses.find((x) => x.id === r.courseId); if (!c) continue;
    c.holes.forEach((h, i) => {
      const hs = r.holes[i]; if (!hs) return;
      holeSG(h, hs).forEach((x) => {
        if (x.shotIndex < 0 || x.traveledYd == null) return;
        const s = hs.shots[x.shotIndex];
        if (s.penalty || s.lie === 'recovery' || x.traveledYd < 20) return;
        (acc[s.club] ??= []).push(x.traveledYd);
      });
    });
  }
  const out = {} as Record<Club, ClubDist>;
  for (const club of CLUBS) {
    const v = acc[club] ?? [];
    out[club] = v.length >= 3
      ? { club, avg: v.reduce((a, b) => a + b, 0) / v.length, max: Math.max(...v), n: v.length, source: 'you' }
      : { club, avg: mine[club] ?? DEFAULT_CLUB_YDS[club], max: mine[club] ?? DEFAULT_CLUB_YDS[club], n: v.length, source: 'default' };
  }
  return out;
}

export function suggestClub(yd: number, d: Record<Club, ClubDist>, bag: Club[] = DEFAULT_BAG): Club {
  let best: Club = bag[bag.length - 1] ?? 'LW', bestErr = Infinity;
  for (const c of bag) { const e = Math.abs(d[c].avg - yd); if (e < bestErr) { bestErr = e; best = c; } }
  return best;
}
