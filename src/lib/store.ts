import { useEffect, useState } from 'react';
import type { Course, HoleScore, Round, Settings } from './types';
import { uid } from './geo';

export interface AppData { courses: Course[]; rounds: Round[]; settings: Settings; activeRoundId: string | null; }

const KEY = 'caddielab.v1';
const DEFAULTS: AppData = {
  courses: [], rounds: [], activeRoundId: null,
  settings: { units: 'yd', elevation: true, weatherAdj: true, showHazards: true },
};

function load(): AppData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const d = JSON.parse(raw); return { ...DEFAULTS, ...d, settings: { ...DEFAULTS.settings, ...d.settings } }; }
  } catch { /* corrupted storage: fall through */ }
  return DEFAULTS;
}

export function useAppData() {
  const [data, setData] = useState<AppData>(load);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(data)); }, [data]);
  return [data, setData] as const;
}

export const emptyHole = (): HoleScore => ({ shots: [], putts: null, firstPuttFt: null, holed: false });

export function newRound(c: Course): Round {
  return { id: uid(), courseId: c.id, courseName: c.name, date: new Date().toISOString(), holes: c.holes.map(emptyHole), finished: false };
}
