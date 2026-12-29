import { useState } from 'react';
import type { Course, Round, Settings } from '../lib/types';
import { PENALTY_INFO } from '../lib/types';
import { holeSG, roundStats, SG_CATS, SG_LABEL } from '../lib/sg';
import { fmtDist } from '../lib/geo';
import { DivergingBars, DivergingColumns, Tile } from '../components/Charts';
import Scorecard from '../components/Scorecard';

const f2 = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '–');
const toPar = (v: number) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`);

export default function RoundAnalytics({ course, round, settings, onBack, onResume, onDelete }: {
  course: Course; round: Round; settings: Settings; onBack: () => void; onResume: () => void; onDelete: () => void;
}) {
  const rs = roundStats(course, round);
  const [table, setTable] = useState(false);
  const u = settings.units;

  const shots = course.holes.flatMap((h, i) => holeSG(h, round.holes[i]).map((x) => ({
    ...x, hole: h.number, club: x.shotIndex >= 0 ? round.holes[i].shots[x.shotIndex].club : 'Putter',
    penalty: x.shotIndex >= 0 ? round.holes[i].shots[x.shotIndex].penalty : undefined,
  })));
  const worst = [...shots].sort((a, b) => a.sg - b.sg).slice(0, 3);
  const best = [...shots].sort((a, b) => b.sg - a.sg).slice(0, 3);
  const scrambleChances = rs.perHole.filter((h) => h.gir === false).length;
  const scrambles = rs.perHole.filter((h) => h.gir === false && h.toPar != null && h.toPar <= 0).length;

  return (
    <div className="page">
      <header className="page-top">
        <button className="icon-btn" onClick={onBack}>‹</button>
        <div><h1>{round.courseName}</h1><div className="mute">{new Date(round.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}{round.finished ? '' : ' · in progress'}</div></div>
      </header>

      <div className="tiles">
        <Tile label="Score" value={rs.holesPlayed ? rs.score : '–'} sub={rs.holesPlayed ? `${toPar(rs.toPar)} · ${rs.holesPlayed} holes` : 'no holes'} />
        <Tile label="SG total" value={rs.trackedHoles ? f2(rs.sgTotal) : '–'} sub={`vs Tour · ${rs.trackedHoles} tracked`} />
        <Tile label="Putts" value={rs.puttHoles ? rs.putts : '–'} sub={rs.puttHoles ? `${(rs.putts / rs.puttHoles).toFixed(2)} / hole` : ''} />
        <Tile label="Fairways" value={pct(rs.firHit, rs.firChances)} sub={`${rs.firHit}/${rs.firChances}`} />
        <Tile label="GIR" value={pct(rs.girHit, rs.girChances)} sub={`${rs.girHit}/${rs.girChances}`} />
        <Tile label="Scrambling" value={pct(scrambles, scrambleChances)} sub={`${scrambles}/${scrambleChances}`} />
        <Tile label="Penalties" value={rs.penalties} />
        <Tile label="Birdies+" value={rs.dist.birdie + rs.dist.eagle} sub={`${rs.dist.par} par · ${rs.dist.bogey} bog · ${rs.dist.double} dbl+`} />
      </div>

      <section className="card">
        <div className="card-h"><h2>Strokes gained by category</h2><button className="link" onClick={() => setTable(!table)}>{table ? 'Chart' : 'Table'}</button></div>
        {rs.trackedHoles === 0 ? <p className="mute">Track shots during the round to see strokes gained.</p> : table ? (
          <table className="data"><thead><tr><th>Category</th><th>SG</th><th>Per 18</th></tr></thead>
            <tbody>{SG_CATS.map((c) => <tr key={c}><td>{SG_LABEL[c]}</td><td>{f2(rs.sg[c])}</td><td>{f2((rs.sg[c] * 18) / rs.trackedHoles)}</td></tr>)}
              <tr><td><b>Total</b></td><td><b>{f2(rs.sgTotal)}</b></td><td>{f2((rs.sgTotal * 18) / rs.trackedHoles)}</td></tr></tbody></table>
        ) : (
          <DivergingBars rows={SG_CATS.map((c) => ({ label: SG_LABEL[c], value: rs.sg[c], sub: `${f2((rs.sg[c] * 18) / rs.trackedHoles)} per 18` }))} />
        )}
        <p className="fine">Baseline: approximate PGA Tour expected strokes (after Broadie). Negative = lost strokes vs a Tour player from the same spots.</p>
      </section>

      <section className="card">
        <h2>Strokes gained by hole</h2>
        <DivergingColumns cols={course.holes.map((h, i) => ({
          label: String(h.number), value: rs.perHole[i].tracked ? rs.perHole[i].sgTotal : null,
          sub: rs.perHole[i].score != null ? `Par ${h.par} · scored ${rs.perHole[i].score}` : undefined,
        }))} />
      </section>

      <section className="card"><h2>Scorecard</h2><Scorecard course={course} round={round} /></section>

      {shots.length > 0 && (
        <section className="card two">
          <div><h2>Best shots</h2>{best.map((s, i) => <div key={i} className="shot-row"><span>#{s.hole} · {s.club} from {s.startLie} {s.startLie === 'green' ? `${Math.round(s.startDist)} ft` : `${fmtDist(s.startDist, u)} ${u}`}</span><b className="pos">{f2(s.sg)}</b></div>)}</div>
          <div><h2>Costliest shots</h2>{worst.map((s, i) => <div key={i} className="shot-row"><span>#{s.hole} · {s.club} from {s.startLie} {s.startLie === 'green' ? `${Math.round(s.startDist)} ft` : `${fmtDist(s.startDist, u)} ${u}`}{s.penalty ? ` · ${PENALTY_INFO[s.penalty].label}` : ''}</span><b className="neg">{f2(s.sg)}</b></div>)}</div>
        </section>
      )}

      {shots.length > 0 && (
        <section className="card">
          <h2>Every shot</h2>
          <div className="scroll-x">
            <table className="data">
              <thead><tr><th>Hole</th><th>Club</th><th>From</th><th>To</th><th>Cat</th><th>SG</th></tr></thead>
              <tbody>{shots.map((s, i) => (
                <tr key={i}><td>{s.hole}</td><td>{s.club}{s.shotIndex < 0 ? ` ×${s.strokes}` : ''}</td>
                  <td>{s.startLie} {s.startLie === 'green' ? `${Math.round(s.startDist)}ft` : `${fmtDist(s.startDist, u)}${u}`}</td>
                  <td>{s.penalty ? `${PENALTY_INFO[s.penalty].label} → ` : ''}{s.endDesc}</td><td>{s.cat}</td>
                  <td className={s.sg >= 0 ? 'pos' : 'neg'}>{f2(s.sg)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}

      <div className="act-row">
        <button className="btn" onClick={onResume}>{round.finished ? 'Edit round' : 'Resume round'}</button>
        <button className="btn danger" onClick={() => { if (confirm('Delete this round?')) onDelete(); }}>Delete</button>
      </div>
    </div>
  );
}
