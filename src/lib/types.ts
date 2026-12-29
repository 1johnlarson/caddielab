import type { ImagerySpec } from './imagery';
export type LL = { lat: number; lng: number };

export type Lie = 'tee' | 'fairway' | 'rough' | 'sand' | 'recovery' | 'green';
export type Penalty = 'OB' | 'water' | 'unplayable' | 'lost';

export const PENALTY_INFO: Record<Penalty, { label: string; strokeAndDistance: boolean }> = {
  OB: { label: 'Out of bounds', strokeAndDistance: true },
  lost: { label: 'Lost ball', strokeAndDistance: true },
  water: { label: 'Penalty area', strokeAndDistance: false },
  unplayable: { label: 'Unplayable', strokeAndDistance: false },
};

/** Every club the app knows, longest first. Your bag (Settings.bag) is a subset. */
export const CLUBS = ['Dr', '3W', '4W', '5W', '7W', '2H', '3H', 'Hy', '4H', '5H', '2i', '3i', '4i', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW'] as const;
export type Club = (typeof CLUBS)[number];
export const DEFAULT_BAG: Club[] = ['Dr', '3W', '5W', 'Hy', '4i', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW'];
export const CLUB_NAME: Partial<Record<Club, string>> = { Dr: 'Driver', Hy: 'Hybrid', PW: 'Pitching wedge', GW: 'Gap wedge', SW: 'Sand wedge', LW: 'Lob wedge' };

/** Rough default carry+roll in yards, used until the player has their own history. */
export const DEFAULT_CLUB_YDS: Record<Club, number> = {
  Dr: 235, '3W': 215, '4W': 208, '5W': 200, '7W': 190, '2H': 205, '3H': 195, Hy: 190, '4H': 185, '5H': 175,
  '2i': 195, '3i': 188, '4i': 180, '5i': 170, '6i': 160, '7i': 150,
  '8i': 140, '9i': 130, PW: 118, GW: 105, SW: 90, LW: 70,
};

export type Poly = LL[];

export interface Hole {
  number: number;
  par: number;
  handicap?: number;
  tee: LL;
  green: LL; // green center / default pin
  path?: LL[]; // OSM hole centerline (tee -> green), optional
  greenPoly?: Poly;
}

export interface CourseFeatures {
  fairways: Poly[];
  bunkers: Poly[];
  water: Poly[];
  greens: Poly[];
}

export interface Course {
  id: string;
  name: string;
  source: 'osm' | 'manual' | 'demo';
  center: LL;
  holes: Hole[];
  features?: CourseFeatures;
}

/** A full (non-putt) stroke, recorded where the ball was struck. */
export interface Shot {
  id: string;
  pos: LL;
  club: Club;
  lie: Lie;
  penalty?: Penalty;
}

export interface HoleScore {
  shots: Shot[];
  putts: number | null; // null = not entered yet
  firstPuttFt: number | null;
  pin?: LL; // today's pin (defaults to green center)
  greenPos?: LL; // where the approach finished when 'On green' was tapped
  holed: boolean; // true when hole is complete
  manualScore?: number; // quick-score override when no shots tracked
  /** Putt-by-putt record. When present, `putts` and `firstPuttFt` are kept in step with it. */
  puttLog?: PuttRec[];
}

export type Break = 'L' | 'R' | 'S'; // breaks left, right, straight
export type Slope = 'up' | 'down' | 'flat';
export interface PuttRec {
  ft: number; // start distance
  leaveFt: number; // 0 = holed
  long?: 'short' | 'long'; // a miss's depth
  side?: 'left' | 'right'; // a miss's line
  brk?: Break;
  slope?: Slope;
}

export interface Round {
  id: string;
  courseId: string;
  courseName: string;
  date: string; // ISO
  holes: HoleScore[]; // index = hole index in course
  finished: boolean;
  weather?: WeatherNow;
}

export interface WeatherNow {
  tempF: number;
  windMph: number;
  gustMph: number;
  windFromDeg: number;
  humidity: number;
  code: number;
  fetchedAt: string;
}

export interface Settings {
  units: 'yd' | 'm';
  elevation: boolean;
  weatherAdj: boolean;
  showHazards: boolean;
  goalHcp?: number; // target handicap for benchmarks (default 10)
  window?: number; // rounds to analyse; 0 = all (default 10)
  imagery?: Record<string, ImagerySpec>; // per course id
  bag?: Club[]; // clubs you carry (default DEFAULT_BAG)
  clubYds?: Partial<Record<Club, number>>; // your typical distance, used until enough shots are tracked
}

/** Clubs in the bag, longest first. */
export const bagOf = (s: Settings): Club[] => { const b = new Set(s.bag?.length ? s.bag : DEFAULT_BAG); return CLUBS.filter((c) => b.has(c)); };
