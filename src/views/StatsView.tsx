import { useState } from 'react';
import type { Club, Course, Round, Settings } from '../lib/types';
import { CLUBS } from '../lib/types';
import { M_TO_YD as M_TO_YD_FACTOR } from '../lib/geo';
import { roundStats, SG_CATS, SG_LABEL } from '../lib/sg';
import type { ClubDist } from '../lib/clubs';
import { HBars, LineChart, Tile } from '../components/Charts';

const f2 = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
const BUCKETS: [number, number, string][] = [[0, 5, '0–5 ft'], [5, 10, '5–10 ft'], [10, 20, '10–20 ft'], [20, 40, '20–40 ft'], [40, 999, '40+ ft']];

export default function StatsView({ courses, rounds, clubDist, settings }: {
  courses: Course[]; rounds: Round[]; clubDist: Record<Club, ClubDist>; settings: Settings;
}) {
  const [last, setLast] = useState<5 | 10 | 0>(10);
  const sorted = rounds.filter((r) => courses.some((c) => c.id === r.courseId)).sort((a, b) => a.date.localeCompare(b.date));
  const shown = last ? sorted.slice(-last) : sorted;
  const data = shown.map((r) => ({ r, c: courses.find((c) => c.id === r.courseId)!, s: roundStats(courses.find((c) => c.id === r.courseId)!, r) }))
    .filter((x) => x.s.holesPlayed > 0);
  const u = settings.units;

  if (!data.length) return <div className="page"><h1>Stats</h1><p className="mute">Play a round to see trends.</p></div>;

  const tot = data.reduce((a, { s }) => ({
    holes: a.holes + s.holesPlayed, toPar: a.toPar + s.toPar, putts: a.putts + s.putts, ph: a.ph + s.puttHoles,
    fir: a.fir + s.firHit, firC: a.firC + s.firChances, gir: a.gir + s.girHit, girC: a.girC + s.girChances,
    pen: a.pen + s.penalties, tracked: a.tracked + s.trackedHoles,
    sg: SG_CATS.map((c, i) => a.sg[i] + s.sg[c]),
  }), { holes: 0, toPar: 0, putts: 0, ph: 0, fir: 0, firC: 0, gir: 0, girC: 0, pen: 0, tracked: 0, sg: [0, 0, 0, 0] });
  const per18 = (v: number, n: number) => (n ? (v * 18) / n : 0);

  // putting by first-putt distance
  const putting = BUCKETS.map(([lo, hi, label]) => {
    let n = 0, one = 0, three = 0, sum = 0;
    data.forEach(({ r }) => r.holes.forEach((h) => {
      if (!h.putts || h.firstPuttFt == null || h.firstPuttFt < lo || h.firstPuttFt >= hi) return;
      n++; sum += h.putts; if (h.putts === 1) one++; if (h.putts >= 3) three++;
    }));
    return { label, n, one, three, avg: n ? sum / n : 0 };
  });

  const toUnits = (yd: number) => (u === 'm' ? yd / M_TO_YD_FACTOR : yd);
  const xs = data.map(({ r }) => new Date(r.date).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }));

  return (
    <div className="page">
      <div className="card-h"><h1>Stats</h1>
        <div className="seg">{([5, 10, 0] as const).map((n) => <button key={n} className={last === n ? 'on' : ''} onClick={() => setLast(n)}>{n ? `Last ${n}` : 'All'}</button>)}</div>
      </div>
      <div className="tiles">
        <Tile label="Avg to par / 18" value={(per18(tot.toPar, tot.holes) >= 0 ? '+' : '−') + Math.abs(per18(tot.toPar, tot.holes)).toFixed(1)} sub={`${data.length} rounds`} />
        <Tile label="SG total / 18" value={tot.tracked ? f2(per18(tot.sg.reduce((a, b) => a + b, 0), tot.tracked)) : '–'} sub="vs Tour" />
        <Tile label="Putts / 18" value={tot.ph ? per18(tot.putts, tot.ph).toFixed(1) : '–'} />
        <Tile label="Fairways" value={tot.firC ? `${Math.round((100 * tot.fir) / tot.firC)}%` : '–'} />
        <Tile label="GIR" value={tot.girC ? `${Math.round((100 * tot.gir) / tot.girC)}%` : '–'} />
        <Tile label="Penalties / 18" value={per18(tot.pen, tot.holes).toFixed(1)} />
      </div>

      <section className="card">
        <h2>Strokes gained per 18, by category</h2>
        {tot.tracked ? (
          <>
            <div className="sg-strip">{SG_CATS.map((c, i) => <div key={c}><span>{SG_LABEL[c]}</span><b className={tot.sg[i] >= 0 ? 'pos' : 'neg'}>{f2(per18(tot.sg[i], tot.tracked))}</b></div>)}</div>
            <LineChart xs={xs} series={SG_CATS.map((c) => ({ name: SG_LABEL[c], values: data.map(({ s }) => (s.trackedHoles ? per18(s.sg[c], s.trackedHoles) : null)) }))} yFmt={(v) => v.toFixed(1)} />
            <p className="fine">Your weakest category is <b>{SG_LABEL[SG_CATS[tot.sg.indexOf(Math.min(...tot.sg))]]}</b>: that's where practice buys the most strokes.</p>
          </>
        ) : <p className="mute">No shot-tracked holes yet.</p>}
      </section>

      <section className="card">
        <h2>Score to par</h2>
        <LineChart xs={xs} series={[{ name: 'To par', values: data.map(({ s }) => s.toPar) }]} yFmt={(v) => v.toFixed(0)} />
      </section>

      <section className="card">
        <h2>Club distances ({u})</h2>
        <HBars unit={u} rows={CLUBS.map((c) => ({
          label: c, value: toUnits(clubDist[c].avg), faded: clubDist[c].source === 'default',
          sub: clubDist[c].source === 'you' ? `${clubDist[c].n} shots · max ${Math.round(toUnits(clubDist[c].max))}` : `default (only ${clubDist[c].n} tracked shots, need 3)`,
        }))} />
        <p className="fine">Faded bars are default distances until you have 3+ tracked shots with that club. Distance = start to next ball position (carry + roll).</p>
      </section>

      <section className="card">
        <h2>Putting by first-putt distance</h2>
        <table className="data">
          <thead><tr><th>Distance</th><th>Holes</th><th>1-putt</th><th>3-putt+</th><th>Avg putts</th></tr></thead>
          <tbody>{putting.map((p) => (
            <tr key={p.label}><td>{p.label}</td><td>{p.n}</td><td>{p.n ? `${Math.round((100 * p.one) / p.n)}%` : '–'}</td><td>{p.n ? `${Math.round((100 * p.three) / p.n)}%` : '–'}</td><td>{p.n ? p.avg.toFixed(2) : '–'}</td></tr>
          ))}</tbody>
        </table>
      </section>
    </div>
  );
}
