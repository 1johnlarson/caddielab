import type { Course, Round, Settings } from '../lib/types';
import { playerProfile, PROFILE_MIN_ROUNDS, type Mean, type Rate } from '../lib/profile';
import { fmtHcp } from '../lib/insights';
import { SG_LABEL } from '../lib/sg';

const MIN_N = 10; // a percentage is shown once it rests on this many tries
const pc = (v: number) => `${Math.round(v * 100)}%`;
const sgn = (v: number, d = 2) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d);

/** A rate as a bar with its 95% range; an optional Tour tick. Greyed until it rests on MIN_N tries. */
function RateRow({ label, r, tour, min = MIN_N, note }: { label: string; r: Rate; tour?: number; min?: number; note?: string }) {
  const ok = r.n >= min;
  return (
    <div className={`pr-row ${ok ? '' : 'thin'}`} title={ok ? `${r.k} of ${r.n} · 95% range ${pc(r.ci[0])}–${pc(r.ci[1])}${tour != null ? ` · Tour ≈ ${pc(tour)}` : ''}` : undefined}>
      <span className="pr-l">{label}{note && <small> {note}</small>}</span>
      <span className="pr-bar" aria-hidden>
        {ok && <><i className="ci" style={{ left: pc(r.ci[0]), width: pc(r.ci[1] - r.ci[0]) }} /><i className="dot" style={{ left: pc(r.p) }} /></>}
        {tour != null && <i className="tour" style={{ left: pc(tour) }} />}
      </span>
      <b className="pr-v">{ok ? pc(r.p) : '–'}</b>
      <span className="pr-n">{ok ? `${r.k}/${r.n}` : `${r.n}/${min}`}</span>
    </div>
  );
}
function MeanRow({ label, m, fmt, min = 3, unit = '' }: { label: string; m: Mean; fmt: (v: number) => string; min?: number; unit?: string }) {
  const ok = m.n >= min;
  return (
    <div className={`pr-row mean ${ok ? '' : 'thin'}`}>
      <span className="pr-l">{label}</span>
      <span className="pr-range">{ok && m.n > 1 ? `${fmt(m.ci[0])} to ${fmt(m.ci[1])}${unit}` : ''}</span>
      <b className="pr-v">{ok ? fmt(m.v) + unit : '–'}</b>
      <span className="pr-n">{ok ? `n ${m.n}` : `${m.n}/${min}`}</span>
    </div>
  );
}

export default function ProfileView({ courses, rounds, settings, onBack }: { courses: Course[]; rounds: Round[]; settings: Settings; onBack: () => void }) {
  const p = playerProfile(courses, rounds, settings.window ?? 10);
  const head = <header className="page-top"><button className="icon-btn" onClick={onBack} aria-label="Back to player">‹</button><h1>Stat profile</h1></header>;
  if (!p) return <div className="page">{head}<section className="card"><p className="mute">Finish a round to start your profile. It firms up from {PROFILE_MIN_ROUNDS} rounds.</p></section></div>;
  const pt = p.putting;
  const lvl = { 'too few': `Early: ${p.nRounds} of ${PROFILE_MIN_ROUNDS} rounds`, provisional: 'Provisional', established: 'Established', solid: 'Solid' }[p.level];
  return (
    <div className="page">
      {head}
      <section className="card">
        <div className="card-h"><h2>{lvl}</h2><span className={`badge lvl-${p.level.replace(' ', '')}`}>{p.nRounds} rounds · {p.nHoles} holes</span></div>
        <p className="mute small">{(settings.window ?? 10) ? `Your last ${settings.window ?? 10} finished rounds.` : 'All your finished rounds.'} Each figure shows how many tries it rests on, and a 95% range: the band the true value probably sits in. Narrow band = trustworthy. Percentages appear once they rest on {MIN_N} tries.</p>
        <div className="pr-key"><span><i className="dot" /> you</span><span><i className="ci" /> 95% range</span><span><i className="tour" /> Tour</span></div>
      </section>

      <section className="card">
        <h2>Overview <span className="mute small">· per 18 holes</span></h2>
        <MeanRow label="Score vs par" m={p.toPar18} fmt={(v) => sgn(v, 1)} min={1} />
        <MeanRow label="Strokes gained vs Tour" m={p.sgTotal} fmt={(v) => sgn(v, 1)} min={1} />
        {p.hcp != null && <p className="mute small">Plays like about a <b className="ink">{fmtHcp(Math.round(p.hcp))}</b> handicap (approximate model, ±3).</p>}
        {p.sgCats.map((c) => <MeanRow key={c.cat} label={`${SG_LABEL[c.cat]} · plays ${fmtHcp(Math.round(c.hcp))}`} m={c} fmt={(v) => sgn(v, 1)} min={1} />)}
      </section>

      <section className="card">
        <h2>Scoring</h2>
        {p.parType.map((x) => <MeanRow key={x.par} label={`Par ${x.par}s · avg vs par`} m={x} fmt={(v) => sgn(v, 2)} min={4} />)}
        <RateRow label="Birdie or better" r={p.dist.birdie} min={18} />
        <RateRow label="Par" r={p.dist.par} min={18} />
        <RateRow label="Bogey" r={p.dist.bogey} min={18} />
        <RateRow label="Double or worse" r={p.dist.double} min={18} />
        <MeanRow label="Penalty strokes" m={p.penalties} fmt={(v) => v.toFixed(1)} min={1} />
        {p.mental.bad >= 3 && <p className="mute small">After a double or worse you bounce back with par or better {pc(p.mental.bounce)} of the time ({p.mental.bad} chances).</p>}
      </section>

      <section className="card">
        <h2>Off the tee</h2>
        <RateRow label="Fairways hit" r={p.tee.fir} tour={0.6} />
        <RateRow label="Missed left" r={p.tee.missL} />
        <RateRow label="Missed right" r={p.tee.missR} />
        <RateRow label="Penalty off the tee" r={p.tee.pen} />
        <p className="mute small">{p.tee.drives >= 5 ? <>Typical drive <b className="ink">{Math.round(p.tee.driveMed)} yd</b> ({p.tee.drives} drives), side-to-side spread ±{Math.round(p.tee.latSpread)} yd.</> : `Drive distance needs 5 tracked drives (${p.tee.drives} so far).`}</p>
      </section>

      <section className="card">
        <h2>Approach</h2>
        <RateRow label="Greens in regulation" r={p.approach.gir} tour={0.67} />
        <table className="data pr-table"><thead><tr><th>From (yd)</th><th>On green*</th><th>Left to pin</th><th>SG / shot</th></tr></thead>
          <tbody>{p.approach.bands.map((b) => (
            <tr key={b.label} className={b.gir.n < 5 ? 'thin' : ''}><td>{b.label}</td><td>{b.gir.n ? `${pc(b.gir.p)} (${b.gir.k}/${b.gir.n})` : '–'}</td><td>{b.prox.n ? `${Math.round(b.prox.v)} ft` : '–'}</td><td>{b.gir.n ? sgn(b.sg) : '–'}</td></tr>
          ))}</tbody></table>
        <p className="mute small">*In regulation. "Left to pin" is the first-putt distance after the approach.</p>
      </section>

      <section className="card">
        <h2>Short game <span className="mute small">· within 30 yd of the hole, off the green</span></h2>
        <RateRow label="Up and down" r={p.short.ud} tour={0.6} />
        <RateRow label="Sand saves" r={p.short.sand} tour={0.5} min={5} />
        <MeanRow label="Chip left to pin" m={p.short.chipProx} fmt={(v) => `${Math.round(v)}`} unit=" ft" min={5} />
      </section>

      <section className="card">
        <h2>Putting</h2>
        <MeanRow label="Putts per round" m={{ v: pt.perRound, n: pt.nHoles, ci: [pt.perRound, pt.perRound] }} fmt={(v) => v.toFixed(1)} min={9} />
        <RateRow label="1-putts" r={{ k: Math.round(pt.onePct * pt.nHoles), n: pt.nHoles, p: pt.onePct, ci: pt.oneCI }} />
        <RateRow label="3-putts or worse" r={{ k: Math.round(pt.threePct * pt.nHoles), n: pt.nHoles, p: pt.threePct, ci: pt.threeCI }} note={pt.nHoles >= MIN_N ? `· ${pt.threePerRound.toFixed(1)} per round` : ''} />
        <h3 className="sub-h">Make rate by distance</h3>
        {pt.bands.map((b) => <RateRow key={b.label} label={b.label} r={{ k: b.made, n: b.n, p: b.pct, ci: b.ci }} tour={b.tour} min={8} />)}
        <h3 className="sub-h">Lag putting · 20 ft and longer</h3>
        {pt.lag.n >= 5 ? <p>Average leave <b>{pt.lag.avgLeave.toFixed(1)} ft</b> · {pc(pt.lag.inside3)} finish inside 3 ft or holed <span className="mute">({pt.lag.n} putts)</span></p> : <p className="mute small">Needs 5 putt-by-putt lag putts ({pt.lag.n} so far).</p>}
        <h3 className="sub-h">Miss tendency</h3>
        {pt.miss.withDepth >= 8 || pt.miss.withSide >= 8 ? (
          <p>{pt.miss.withDepth >= 8 && <>Short <b>{pc(pt.miss.short)}</b> · long <b>{pc(pt.miss.long)}</b> <span className="mute">({pt.miss.withDepth})</span>. </>}
            {pt.miss.withSide >= 8 && <>Left <b>{pc(pt.miss.left)}</b> · right <b>{pc(pt.miss.right)}</b> <span className="mute">({pt.miss.withSide})</span>.</>}
            {pt.miss.withDepth >= 8 && pt.miss.short > 0.6 && <span className="mute"> Mostly short: the ball can't drop if it doesn't reach the hole.</span>}</p>
        ) : <p className="mute small">Tap short/long and left/right after a miss to build this ({Math.max(pt.miss.withDepth, pt.miss.withSide)} of 8 so far).</p>}
        {[...pt.byBreak, ...pt.bySlope].some((x) => x.n >= 5) && (<>
          <h3 className="sub-h">5–20 ft by break and slope</h3>
          <table className="data pr-table"><thead><tr><th></th><th>Made</th><th>Expected (Tour)</th></tr></thead>
            <tbody>{[...pt.byBreak.map((x) => ({ ...x, l: x.v === 'L' ? 'Breaks left' : x.v === 'R' ? 'Breaks right' : 'Straight' })), ...pt.bySlope.map((x) => ({ ...x, l: x.v === 'up' ? 'Uphill' : x.v === 'down' ? 'Downhill' : 'Flat' }))].filter((x) => x.n >= 5).map((x) => (
              <tr key={x.l}><td>{x.l}</td><td>{pc(x.pct)} <span className="mute">({x.n})</span></td><td>{pc(x.exp)}</td></tr>))}</tbody></table>
        </>)}
        <p className="mute small">{pt.nDetailed} of {pt.nPutts} putts recorded putt by putt{pt.nPutts > pt.nDetailed ? '; holes entered as a count only add their first putt' : ''}. Tour make rates are derived from the strokes-gained table, so they're approximate. Longest putt holed: {pt.longestMade ? `${Math.round(pt.longestMade)} ft` : '–'}.</p>
      </section>
    </div>
  );
}
