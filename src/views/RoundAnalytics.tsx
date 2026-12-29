import { useState } from 'react';
import type { Course, Round, Settings } from '../lib/types';
import { PENALTY_INFO } from '../lib/types';
import { holeSG, roundStats, SG_CATS, SG_LABEL } from '../lib/sg';
import { fmtDist } from '../lib/geo';
import { DivergingBars, DivergingColumns, LineChart, Tile } from '../components/Charts';
import { fmtHcp, roundStory, upAndDown } from '../lib/insights';
import { weatherLabel } from '../lib/weather';
import Scorecard from '../components/Scorecard';
import { roundSummary, type CompareRow } from '../lib/summary';

const f2 = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '–');
const toPar = (v: number) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`);

export default function RoundAnalytics({ course, round, courses, rounds, settings, onBack, onResume, onReplay, onDelete }: {
  course: Course; round: Round; courses: Course[]; rounds: Round[]; settings: Settings; onBack: () => void; onResume: () => void; onReplay: () => void; onDelete: () => void;
}) {
  const rs = roundStats(course, round);
  const sum = roundSummary(course, round, courses, rounds, settings.goalHcp ?? 10);
  const [table, setTable] = useState(false);
  const u = settings.units;

  const shots = course.holes.flatMap((h, i) => holeSG(h, round.holes[i]).map((x) => ({
    ...x, hole: h.number, club: x.shotIndex >= 0 ? round.holes[i].shots[x.shotIndex].club : 'Putter',
    penalty: x.shotIndex >= 0 ? round.holes[i].shots[x.shotIndex].penalty : undefined,
  })));
  const worst = [...shots].sort((a, b) => a.sg - b.sg).slice(0, 3);
  const best = [...shots].sort((a, b) => b.sg - a.sg).slice(0, 3);
  const story = roundStory(course, round, rs, settings.goalHcp ?? 10);
  const ud = upAndDown(course, round);
  const CATN = { OTT: 'Driving', APP: 'Approach', ARG: 'Short game', PUTT: 'Putting' } as const;
  const med = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };
  const scrambleChances = rs.perHole.filter((h) => h.gir === false).length;
  const scrambles = rs.perHole.filter((h) => h.gir === false && h.toPar != null && h.toPar <= 0).length;

  return (
    <div className="page">
      <header className="page-top">
        <button className="icon-btn" onClick={onBack}>‹</button>
        <div><h1>{round.courseName}</h1><div className="mute">{new Date(round.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}{round.finished ? '' : ' · in progress'}</div></div>
      </header>

      {sum && (
        <section className="card summary">
          <div className="mute small">Round summary</div>
          <div className="sum-head">
            <div><b className="sum-score">{rs.score}</b><span className="mute"> {toPar(rs.toPar)} · {rs.holesPlayed} holes</span></div>
            {rs.trackedHoles > 0 && <div className="sum-sg"><b className={rs.sgTotal >= 0 ? 'pos' : 'neg'}>{f2(rs.sgTotal)}</b><span className="mute small">SG vs Tour</span></div>}
          </div>
          <ol className="takeaways">{sum.takeaways.map((t, i) => <li key={i} className={t.tone}><b>{t.title}</b><span>{t.detail}</span></li>)}</ol>
          {sum.putting && (
            <div className="sum-putt">
              <h3 className="sub-h">Putting</h3>
              <p>Inside 6 ft <b>{sum.putting.in6.made}/{sum.putting.in6.n}</b> · 6–15 ft <b>{sum.putting.mid.made}/{sum.putting.mid.n}</b> · 15+ ft <b>{sum.putting.long.made}/{sum.putting.long.n}</b>
                {sum.putting.longestMade > 0 && <> · longest holed <b>{Math.round(sum.putting.longestMade)} ft</b></>}
                {sum.putting.lagLeave != null && <> · lags left <b>{sum.putting.lagLeave.toFixed(1)} ft</b> on average</>}
                {sum.putting.short + sum.putting.longMiss > 0 && <> · misses: {sum.putting.short} short, {sum.putting.longMiss} long</>}
                {sum.putting.left + sum.putting.right > 0 && <>, {sum.putting.left} left, {sum.putting.right} right</>}.</p>
            </div>
          )}
          <h3 className="sub-h">{sum.vsUsual ? `Today vs your last ${sum.nHist} rounds` : 'Today'}</h3>
          <table className="data cmp"><thead><tr><th></th><th>Today</th>{sum.vsUsual && <><th>Usual</th><th></th></>}</tr></thead>
            <tbody>{sum.compare.filter((r) => r.today != null).map((r) => <CmpRow key={r.label} r={r} showAvg={sum.vsUsual} />)}</tbody></table>
          {!sum.vsUsual && <p className="mute small">Comparison with your usual game appears once you've finished 2 earlier rounds.</p>}
        </section>
      )}

      {rs.holesPlayed > 0 && (
        <section className="card story">
          <div className="mute small">Round story</div>
          <div className="story-h"><b className="story-score">{rs.score}</b><span className="mute">{toPar(rs.toPar)}</span><h2>{story.persona}</h2></div>
          <p className="mute small">
            {round.weather ? `${Math.round(round.weather.tempF)}° · ${Math.round(round.weather.windMph)} mph wind · ${weatherLabel(round.weather.code)} · ` : ''}
            Distance played: {Math.round(story.distancePlayed).toLocaleString()} yd
            {story.vsGoal != null && <> · <b className={story.vsGoal >= 0 ? 'pos' : 'neg'}>{story.vsGoal >= 0 ? '+' : '−'}{Math.abs(story.vsGoal).toFixed(1)}</b> strokes vs goal</>}
          </p>
          <p>{story.summary}</p>
          <div className="tiles">
            <Tile label="UP/DN" value={pct(ud.ok, ud.ch)} sub={`${ud.ok}/${ud.ch}`} />
          </div>
        </section>
      )}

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

      {story.mvp && (
        <section className="card">
          <h2>Club performance</h2>
          <p>{story.mvp.sg >= 0 ? <>Your <b>{story.mvp.club}</b> was MVP today</> : <>Your best club today was the <b>{story.mvp.club}</b></>} ({story.mvp.n} shots, <b className={story.mvp.sg >= 0 ? 'pos' : 'neg'}>{f2(story.mvp.sg)}</b>).</p>
          {story.clubs.slice(1).map((c) => <div key={c.club} className="shot-row"><span>{c.club} <span className="mute small">{c.n} shots</span></span><b className={c.sg >= 0 ? 'pos' : 'neg'}>{f2(c.sg)}</b></div>)}
        </section>
      )}

      {rs.trackedHoles > 0 && (
        <section className="card">
          <h2>Round arc · cumulative strokes gained</h2>
          <LineChart xs={course.holes.map((h) => String(h.number))} series={[{ name: 'Cumulative SG', values: story.arc }]} yFmt={(v) => v.toFixed(1)} />
          <div className="two-col">
            {story.bestW.i >= 0 && <div><span className="mute small">Best stretch</span><br /><b>Holes {course.holes[story.bestW.i].number}–{course.holes[story.bestW.i + 2].number}</b> <span className={story.bestW.v >= 0 ? 'pos' : 'neg'}>{f2(story.bestW.v)}</span></div>}
            {story.worstW.i >= 0 && <div><span className="mute small">Rough patch</span><br /><b>Holes {course.holes[story.worstW.i].number}–{course.holes[story.worstW.i + 2].number}</b> <span className={story.worstW.v >= 0 ? 'pos' : 'neg'}>{f2(story.worstW.v)}</span></div>}
          </div>
        </section>
      )}

      {rs.trackedHoles > 0 && (
        <section className="card">
          <h2>How each part of your game graded</h2>
          {story.gradeCat.map((g) => (
            <div key={g.c} className="shot-row"><span><b>{CATN[g.c]}</b><br /><span className="mute small">played like a {fmtHcp(g.hcp)} handicap</span></span><b className={g.sg >= 0 ? 'pos' : 'neg'}>{f2(g.sg)}</b></div>
          ))}
          <p className="fine">Handicap grades use an approximate model (±3 hcp).</p>
        </section>
      )}

      {story.drives.length > 0 && (
        <section className="card">
          <h2>Driving</h2>
          <div className="tiles">
            <Tile label="Miss left" value={story.tee.ml} /><Tile label="Fairway" value={story.tee.fw} /><Tile label="Miss right" value={story.tee.mr} />
            <Tile label="Median drive" value={Math.round(med(story.drives))} sub="yd" /><Tile label="Longest" value={Math.round(Math.max(...story.drives))} sub="yd" />
          </div>
          {story.tee.mr > story.tee.ml + 1 && <p className="small">Your miss is right: aim down the left edge and let it work back.</p>}
          {story.tee.ml > story.tee.mr + 1 && <p className="small">Your miss is left: aim down the right edge.</p>}
        </section>
      )}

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
                <tr key={i}><td>{s.hole}</td><td>{s.club}{s.shotIndex < 0 && s.strokes > 1 ? ` ×${s.strokes}` : ''}</td>
                  <td>{s.startLie} {s.startLie === 'green' ? `${Math.round(s.startDist)}ft` : `${fmtDist(s.startDist, u)}${u}`}</td>
                  <td>{s.penalty ? `${PENALTY_INFO[s.penalty].label} → ` : ''}{s.endDesc}</td><td>{s.cat}</td>
                  <td className={s.sg >= 0 ? 'pos' : 'neg'}>{f2(s.sg)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}

      <div className="act-row">
        <button className="btn primary" onClick={onReplay}>Replay / edit round</button>
        {!round.finished && <button className="btn" onClick={onResume}>Resume round</button>}
        <button className="btn danger" onClick={() => { if (confirm('Delete this round?')) onDelete(); }}>Delete</button>
      </div>
    </div>
  );
}

function CmpRow({ r, showAvg }: { r: CompareRow; showAvg: boolean }) {
  const f = (v: number | null) => (v == null ? '–' : r.fmt === 'pct' ? `${Math.round(v * 100)}%` : r.fmt === 'sg' ? f2(v) : v.toFixed(1));
  const d = r.today != null && r.avg != null ? r.today - r.avg : null;
  const good = d != null && (r.higherBetter ? d > 0 : d < 0);
  const tiny = d == null || Math.abs(d) < (r.fmt === 'pct' ? 0.03 : 0.2);
  return (
    <tr><td>{r.label}</td><td><b>{f(r.today)}</b></td>
      {showAvg && <><td className="mute">{f(r.avg)}</td><td className={tiny ? 'mute' : good ? 'pos' : 'neg'}>{d == null ? '' : tiny ? 'same' : `${good ? '▲' : '▼'} ${r.fmt === 'pct' ? `${Math.abs(Math.round(d * 100))} pts` : Math.abs(d).toFixed(1)}`}</td></>}
    </tr>
  );
}
