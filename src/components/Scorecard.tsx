import type { Course, Round } from '../lib/types';
import { holeStats } from '../lib/sg';

export function scoreCls(toPar: number | null) {
  if (toPar == null) return '';
  return toPar <= -2 ? 'sc-eagle' : toPar === -1 ? 'sc-birdie' : toPar === 0 ? 'sc-par' : toPar === 1 ? 'sc-bogey' : 'sc-double';
}

export default function Scorecard({ course, round, current, onPick }: { course: Course; round: Round; current?: number; onPick?: (i: number) => void }) {
  const stats = course.holes.map((h, i) => holeStats(h, round.holes[i]));
  const nines = [[0, Math.min(9, course.holes.length)], [9, course.holes.length]].filter(([a, b]) => b > a);
  const sum = (a: number, b: number, f: (i: number) => number | null) => {
    let s = 0, any = false; for (let i = a; i < b; i++) { const v = f(i); if (v != null) { s += v; any = true; } } return any ? s : '';
  };
  const mark = (v: boolean | null) => (v == null ? '' : v ? '●' : '○');
  return (
    <div className="scorecard">
      {nines.map(([a, b], n) => (
        <table key={n}>
          <tbody>
            <tr className="sc-head"><th>Hole</th>{course.holes.slice(a, b).map((h, k) => (
              <th key={k} className={current === a + k ? 'cur' : ''} onClick={() => onPick?.(a + k)}>{h.number}</th>))}<th>{n ? 'In' : 'Out'}</th></tr>
            <tr><th>Par</th>{course.holes.slice(a, b).map((h, k) => <td key={k}>{h.par}</td>)}<td>{sum(a, b, (i) => course.holes[i].par)}</td></tr>
            <tr className="sc-score"><th>Score</th>{stats.slice(a, b).map((s, k) => (
              <td key={k}><span className={scoreCls(s.toPar)}>{s.score ?? ''}</span></td>))}<td><b>{sum(a, b, (i) => stats[i].score)}</b></td></tr>
            <tr><th>Putts</th>{stats.slice(a, b).map((s, k) => <td key={k}>{s.putts ?? ''}</td>)}<td>{sum(a, b, (i) => stats[i].putts)}</td></tr>
            <tr><th>FIR</th>{stats.slice(a, b).map((s, k) => <td key={k} className="mute">{mark(s.fir)}</td>)}<td /></tr>
            <tr><th>GIR</th>{stats.slice(a, b).map((s, k) => <td key={k} className="mute">{mark(s.gir)}</td>)}<td /></tr>
            <tr><th>Pen</th>{stats.slice(a, b).map((s, k) => <td key={k} className="mute">{s.penalties || ''}</td>)}<td>{sum(a, b, (i) => stats[i].penalties)}</td></tr>
          </tbody>
        </table>
      ))}
    </div>
  );
}
