import { useState } from 'react';
import type { Course, Round, Settings } from '../lib/types';
import { SG_CATS, SG_LABEL, type SGCat } from '../lib/sg';
import { catDetail, fmtHcp, focusCards, goalSG, highlights, mentalGame, playerSummary, scopedRounds, shotTable } from '../lib/insights';
import { DivergingColumns, LineChart, Scatter, Tile } from '../components/Charts';

const f1 = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
const SHORT: Record<SGCat, string> = { OTT: 'Driving', APP: 'Approach', ARG: 'Short game', PUTT: 'Putting' };

export function GoalBar({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const goal = settings.goalHcp ?? 10, win = settings.window ?? 10;
  return (
    <div className="goal-bar">
      <label className="chip-sel">Goal
        <select value={goal} onChange={(e) => onSettings({ ...settings, goalHcp: +e.target.value })}>
          {[-2, 0, 2, 5, 8, 10, 12, 15, 18, 20, 25, 30].map((h) => <option key={h} value={h}>{h < 0 ? `+${-h}` : h} hcp</option>)}
        </select></label>
      <label className="chip-sel">
        <select value={win} onChange={(e) => onSettings({ ...settings, window: +e.target.value })}>
          {[5, 10, 20, 0].map((n) => <option key={n} value={n}>{n ? `Last ${n} rounds` : 'All rounds'}</option>)}
        </select></label>
    </div>
  );
}

export default function PlayerView({ courses, rounds, settings, onSettings, onCat, onProfile, header }: {
  courses: Course[]; rounds: Round[]; settings: Settings; onSettings: (s: Settings) => void; onCat: (c: SGCat) => void; onProfile: () => void; header: React.ReactNode;
}) {
  const goal = settings.goalHcp ?? 10;
  const sc = scopedRounds(courses, rounds, settings.window ?? 10);
  const shots = shotTable(courses, sc.map((x) => x.round));
  const ps = playerSummary(sc, goal);
  const cards = focusCards(shots, sc.length, goal);
  const mental = mentalGame(sc);
  const hl = highlights(scopedRounds(courses, rounds, 0), shotTable(courses, rounds));
  const [tip, setTip] = useState<string | null>(null);

  return (
    <div className="page">
      <div className="card-h"><h1>Player</h1></div>
      <GoalBar settings={settings} onSettings={onSettings} />
      {header}
      {ps && <button className="card nav-card" onClick={onProfile}><span><b>Full stat profile</b><small className="mute">Scoring, tee, approach, short game and putting, each with its sample size{ps.n < 3 ? ` · firms up at 3 rounds (${ps.n} so far)` : ''}</small></span><span aria-hidden>›</span></button>}

      {!ps ? <section className="card"><p className="mute">Finish a round to see your player profile.</p></section> : (<>
        <section className="card">
          <h2>Scoring average</h2>
          <div className="big-row">
            <div><div className="big">{ps.avgScore18.toFixed(1)}</div><div className="mute small">{f1(ps.avgToPar18)} vs par · per 18</div></div>
            <div className={`trend ${ps.scoreTrend > 0.5 ? 'neg' : ps.scoreTrend < -0.5 ? 'pos' : ''}`}>
              {ps.n < 3 ? 'Need 3+ rounds for a trend' : ps.scoreTrend > 0.5 ? `Slipping by ~${ps.scoreTrend.toFixed(1)} strokes` : ps.scoreTrend < -0.5 ? `Improving by ~${(-ps.scoreTrend).toFixed(1)} strokes` : 'Holding steady'}
            </div>
          </div>
          <p className="mute">{ps.strokesToGoal > 0.05 ? <>You're <b className="ink">{ps.strokesToGoal.toFixed(1)} strokes</b> per round away from your goal of {fmtHcp(goal)} hcp.</> : <>You're playing at or better than your {fmtHcp(goal)} hcp goal.</>}</p>
          {sc.length > 1 && <LineChart xs={sc.map((x) => new Date(x.round.date).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }))} series={[{ name: 'To par', values: sc.map((x) => Math.round((x.s.toPar * 18) / x.s.holesPlayed)) }]} yFmt={(v) => v.toFixed(0)} />}
        </section>

        {ps.tracked > 0 && (
          <section className="card">
            <h2>Strokes gained breakdown <span className="mute small">· graded as handicap</span></h2>
            <div className="cat-grid">
              {SG_CATS.map((c) => (
                <button key={c} className={`cat-tile ${ps.focus === c ? 'focus' : ''}`} onClick={() => onCat(c)}>
                  {ps.focus === c && <span className="focus-tag">Focus</span>}
                  <span className="mute small">{SHORT[c]}</span>
                  <b>{fmtHcp(ps.hcpCat[c])}</b>
                  <span className={`small ${ps.sg18[c] >= goalSG(goal, c) ? 'pos' : 'neg'}`}>{f1(ps.sg18[c])} SG</span>
                  {sc.length >= 3 && <span className="small mute">{ps.catTrend[c] > 0.3 ? '▲ improving' : ps.catTrend[c] < -0.3 ? '▼ slipping' : '– steady'}</span>}
                </button>
              ))}
            </div>
            <p><b>{SHORT[ps.focus]}</b> is your biggest opportunity against your goal. Overall you play like a <b>{fmtHcp(ps.hcpTotal)}</b>.</p>
            <p className="fine">SG per 18 vs a Tour baseline, converted to a handicap grade with an approximate model (scratch ≈ 3 strokes behind Tour; ±3 hcp precision). Tap a category to drill in.</p>
          </section>
        )}

        {cards.length > 0 && (
          <section className="card">
            <h2>Where to focus</h2>
            <div className="focus-cards">
              {cards.map((c, i) => (
                <article key={c.key} className="focus-card">
                  <div className="fc-h"><span className="fc-n">{i + 1}</span><h3>{c.title}</h3></div>
                  <p>Fixing this gains about <b className="pos">{c.gain.toFixed(1)} strokes</b> per round.</p>
                  <div className="share"><span>Share of your upside</span><b>{Math.round(c.share * 100)}%</b></div>
                  <div className="bar"><i style={{ width: `${c.share * 100}%` }} /></div>
                  <button className="link" onClick={() => setTip(tip === c.key ? null : c.key)}>{tip === c.key ? 'Hide' : 'How should I practice this?'}</button>
                  {tip === c.key && <p className="small">{c.tip}</p>}
                  <p className="fine">{c.shots} shots · {SG_LABEL[c.cat]}</p>
                </article>
              ))}
            </div>
            <p className="fine">Gain = what you lose in this situation per round minus what a {fmtHcp(goal)}-handicap would lose (approximate benchmark).</p>
          </section>
        )}

        {mental.bad > 0 && (
          <section className="card">
            <h2>Mental game · response to bad holes</h2>
            <div className="tiles">
              <Tile label="Bounce back" value={`${Math.round(mental.bounce * 100)}%`} sub="par or better after a double+" />
              <Tile label="Repeat bad hole" value={`${Math.round(mental.repeat * 100)}%`} sub="double+ again next hole" />
              <Tile label="Bad holes" value={mental.bad} sub={`in ${sc.length} rounds`} />
            </div>
          </section>
        )}

        {hl.length > 0 && (
          <section className="card">
            <h2>Career highlights <span className="mute small">· {rounds.length} rounds</span></h2>
            {hl.map((h) => (
              <div key={h.label} className="hl-row"><span className="hl-i">{h.icon}</span><div><b>{h.label}</b><div className="mute small">{h.where}</div></div><b>{h.value}</b></div>
            ))}
          </section>
        )}

        <section className="card">
          <h2>Scoring</h2>
          {(() => {
            const d = sc.reduce((a, x) => { (Object.keys(a) as (keyof typeof a)[]).forEach((k) => (a[k] += x.s.dist[k])); return a; }, { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0 });
            const n = Object.values(d).reduce((a, b) => a + b, 0) || 1;
            const byPar = [3, 4, 5].map((par) => { const hs = sc.flatMap((x) => x.s.perHole.filter((h) => h.par === par && h.score != null)); return { par, n: hs.length, avg: hs.length ? hs.reduce((a, h) => a + h.score!, 0) / hs.length : 0 }; });
            return (<>
              <div className="dist-bar">{(['eagle', 'birdie', 'par', 'bogey', 'double'] as const).map((k) => d[k] > 0 && <i key={k} className={`d-${k}`} style={{ flexGrow: d[k] }} title={`${k}: ${d[k]}`} />)}</div>
              <div className="legend">{(['eagle', 'birdie', 'par', 'bogey', 'double'] as const).map((k) => <span key={k}><i className={`sw d-${k}`} />{k === 'double' ? 'double+' : k} {Math.round((100 * d[k]) / n)}%</span>)}</div>
              <div className="tiles" style={{ marginTop: 10 }}>{byPar.map((b) => <Tile key={b.par} label={`Par ${b.par} avg`} value={b.n ? b.avg.toFixed(2) : '–'} sub={`${b.n} holes`} />)}</div>
            </>);
          })()}
        </section>

        {ps.tracked > 0 && sc.length > 1 && (
          <section className="card">
            <h2>Strokes gained trend · per 18</h2>
            <LineChart xs={sc.map((x) => new Date(x.round.date).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }))}
              series={SG_CATS.map((c) => ({ name: SHORT[c], values: sc.map((x) => (x.s.trackedHoles ? (x.s.sg[c] * 18) / x.s.trackedHoles : null)) }))} yFmt={(v) => v.toFixed(1)} />
          </section>
        )}
      </>)}
    </div>
  );
}

/** Drill-down for one strokes-gained category (like Driving / Approach / Short / Putting pages). */
export function CategoryView({ cat, courses, rounds, settings, onSettings, onCat, onBack }: {
  cat: SGCat; courses: Course[]; rounds: Round[]; settings: Settings; onSettings: (s: Settings) => void; onCat: (c: SGCat) => void; onBack: () => void;
}) {
  const goal = settings.goalHcp ?? 10;
  const sc = scopedRounds(courses, rounds, settings.window ?? 10);
  const tracked = sc.filter((x) => x.s.trackedHoles > 0);
  const n = tracked.length;
  const shots = shotTable(courses, tracked.map((x) => x.round));
  const d = catDetail(shots, cat, n);
  const ps = playerSummary(sc, goal);
  const ys = tracked.map((x) => (x.s.sg[cat] * 18) / x.s.trackedHoles);
  const [lieF, setLieF] = useState<string>('all');
  const shotsF = lieF === 'all' ? shots : shots.filter((s) => s.lie === lieF);
  const dF = catDetail(shotsF, cat, n);
  const unit = cat === 'PUTT' ? 'ft' : 'yd';

  return (
    <div className="page">
      <header className="page-top"><button className="icon-btn" onClick={onBack}>‹</button><h1>Performance</h1></header>
      <GoalBar settings={settings} onSettings={onSettings} />
      <div className="seg wide">{SG_CATS.map((c) => <button key={c} className={c === cat ? 'on' : ''} onClick={() => onCat(c)}>{SHORT[c]}</button>)}</div>

      <section className="card">
        <h2>{ps?.focus === cat ? `Focus area: ${SHORT[cat]}` : SHORT[cat]}</h2>
        {d.n === 0 ? <p className="mute">No tracked {SHORT[cat].toLowerCase()} shots yet.</p> : (<>
          <p className="mute">{(() => {
            const worst = [...d.byDist].filter((b) => b.n >= 3).sort((a, b) => a.sgRnd - b.sgRnd)[0];
            return worst && worst.sgRnd < -0.3 ? `Most of the loss comes from ${worst.label} (${f1(worst.sgRnd)} per round).` : `Losses are spread across distances: no single range stands out yet.`;
          })()}</p>
          <div className="tiles">
            <Tile label="Strokes / round" value={f1(d.sgRnd)} sub={`plays like ${fmtHcp(ps?.hcpCat[cat] ?? 0)} hcp`} />
            <Tile label="SG / shot" value={(d.sgShot >= 0 ? '+' : '−') + Math.abs(d.sgShot).toFixed(2)} />
            <Tile label="Shots" value={d.n} sub={`${n} rounds`} />
            {n >= 3 && <Tile label="Trend" value={(() => { const t = ys.length > 1 ? (ys[ys.length - 1] - ys[0]) : 0; return t > 0.3 ? 'Improving' : t < -0.3 ? 'Slipping' : 'Steady'; })()} />}
          </div>
        </>)}
      </section>

      {d.n > 0 && (<>
        <section className="card">
          <h2>By terrain <span className="mute small">· SG per round</span></h2>
          {d.byLie.map((b) => <div key={b.lie} className="shot-row"><span style={{ textTransform: 'capitalize' }}>{b.lie} <span className="mute small">{b.n} shots</span></span><b className={b.sgRnd >= 0 ? 'pos' : 'neg'}>{f1(b.sgRnd)}</b></div>)}
        </section>

        <section className="card">
          <div className="card-h"><h2>SG by distance <span className="mute small">· per round</span></h2>
            {cat !== 'PUTT' && cat !== 'OTT' && <div className="seg">{['all', 'fairway', 'rough', 'sand'].concat(cat === 'APP' ? ['tee'] : []).map((l) => <button key={l} className={lieF === l ? 'on' : ''} onClick={() => setLieF(l)}>{l}</button>)}</div>}
          </div>
          <DivergingColumns cols={dF.byDist.map((b) => ({ label: b.label.replace(' yds', '').replace('ft', ''), value: b.n ? b.sgRnd : null, sub: `${b.n} shots · ${b.n ? f1(b.sgShot) : '–'} per shot` }))} unit="per round" />
          <p className="fine">Buckets in {unit}{cat === 'OTT' ? ' (drive distance)' : ''}. Hover a column for shot counts.</p>
        </section>

        {cat === 'APP' && d.approach.n > 0 && (
          <section className="card">
            <h2>Approach results <span className="mute small">· {d.approach.n} approaches from 220 yds and in</span></h2>
            <div className="gir-grid">
              <div /><div className="gcell">Long<b>{pct(d.approach.long, d.approach.n)}</b></div><div />
              <div className="gcell">Left<b>{pct(d.approach.left, d.approach.n)}</b></div>
              <div className="gcell green">Green<b>{pct(d.approach.gir, d.approach.n)}</b></div>
              <div className="gcell">Right<b>{pct(d.approach.right, d.approach.n)}</b></div>
              <div /><div className="gcell">Short<b>{pct(d.approach.short, d.approach.n)}</b></div><div />
            </div>
            <h2 style={{ marginTop: 14 }}>Approach dispersion</h2>
            <Scatter pts={d.pts} yLabel="↑ long / short ↓ of pin (yd)" yZero />
          </section>
        )}

        {cat === 'OTT' && (
          <section className="card">
            <h2>Tee-shot results</h2>
            <div className="tiles">
              <Tile label="Miss left" value={d.tee.ml} /><Tile label="Fairway" value={d.tee.fw} /><Tile label="Miss right" value={d.tee.mr} /><Tile label="Penalties" value={d.tee.pen} />
            </div>
            <Scatter pts={d.pts} yLabel="↑ distance (yd)" />
            {d.latSpread > 0 && <p className="fine">Typical sideways spread ±{d.latSpread.toFixed(0)} yd.</p>}
          </section>
        )}

        <section className="card">
          <h2>Club performance <span className="mute small">· SG per shot</span></h2>
          {d.clubs.map((c) => <div key={c.club} className="shot-row"><span>{c.club} <span className="mute small">{c.n} shots</span></span><b className={c.sgShot >= 0 ? 'pos' : 'neg'}>{(c.sgShot >= 0 ? '+' : '−') + Math.abs(c.sgShot).toFixed(2)}</b></div>)}
        </section>
      </>)}
    </div>
  );
}

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '–');
