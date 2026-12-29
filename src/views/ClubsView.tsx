import { useState } from 'react';
import type { Club, Course, Round, Settings } from '../lib/types';
import { bagOf, CLUB_NAME, CLUBS, DEFAULT_CLUB_YDS } from '../lib/types';
import { M_TO_YD } from '../lib/geo';
import { clubStats, scopedRounds, shotTable, type ClubStats } from '../lib/insights';
import { Histogram, Scatter, Tile } from '../components/Charts';
import { GoalBar } from './PlayerView';
import { missPatterns, type Ratios } from '../lib/pattern';

const sg2 = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
const bias = (c: ClubStats) => (Math.abs(c.latMean) < 1 ? '' : `${Math.abs(c.latMean).toFixed(0)}y ${c.latMean > 0 ? 'R' : 'L'}`);

export default function ClubsView({ courses, rounds, settings, onSettings }: { courses: Course[]; rounds: Round[]; settings: Settings; onSettings: (s: Settings) => void }) {
  const sc = scopedRounds(courses, rounds, settings.window ?? 10);
  const shots = shotTable(courses, sc.map((x) => x.round));
  const bag = bagOf(settings);
  const allStats = CLUBS.map((c) => clubStats(shots, c));
  const stats = allStats.filter((x) => bag.includes(x.club));
  const outOfBag = allStats.filter((x) => !bag.includes(x.club) && x.sgN > 0);
  const [editBag, setEditBag] = useState(false);
  const [mode, setMode] = useState<'dist' | 'perf'>('dist');
  const [open, setOpen] = useState<Club | null>(null);
  const [cmp, setCmp] = useState<Club[] | null>(null);
  const u = settings.units, cv = (yd: number) => Math.round(u === 'm' ? yd / M_TO_YD : yd);

  if (editBag) return <BagEditor settings={settings} onSettings={onSettings} onBack={() => setEditBag(false)} />;
  if (open) return <ClubDetail s={allStats.find((x) => x.club === open)!} pat={missPatterns(shots)[open]} unit={u} onBack={() => setOpen(null)} />;

  const max = Math.max(...stats.map((s) => (s.n ? s.hi : DEFAULT_CLUB_YDS[s.club])));
  return (
    <div className="page">
      <div className="card-h"><h1>Clubs</h1><button className="btn sm" onClick={() => setEditBag(true)}>Edit bag ({bag.length})</button></div>
      <GoalBar settings={settings} onSettings={onSettings} />
      <div className="row">
        <div className="seg"><button className={mode === 'dist' ? 'on' : ''} onClick={() => setMode('dist')}>Distance</button><button className={mode === 'perf' ? 'on' : ''} onClick={() => setMode('perf')}>Performance</button></div>
        <button className="btn sm" onClick={() => setCmp(cmp ? null : [])}>{cmp ? 'Done comparing' : 'Compare clubs'}</button>
      </div>
      {cmp && <p className="mute small">Pick two clubs to compare{cmp.length ? `: ${cmp.join(' vs ')}` : ''}.</p>}
      {cmp && cmp.length === 2 && <Compare a={stats.find((x) => x.club === cmp[0])!} b={stats.find((x) => x.club === cmp[1])!} cv={cv} u={u} />}

      <section className="card club-list">
        {stats.map((s) => (
          <button key={s.club} className={`club-row ${cmp?.includes(s.club) ? 'sel' : ''}`}
            onClick={() => (cmp ? setCmp(cmp.includes(s.club) ? cmp.filter((c) => c !== s.club) : [...cmp, s.club].slice(-2)) : setOpen(s.club))}>
            <b className="club-name">{s.club}</b>
            <span className="mute small">{s.n ? `${s.n} shots` : 'default'}{bias(s) ? ` · ${bias(s)}` : ''}</span>
            {mode === 'dist' ? (
              <span className="range-bar" title="Typical window (middle 50%) and smart distance">
                {s.n >= 3 && <i className="win" style={{ left: `${(s.lo / max) * 100}%`, width: `${((s.hi - s.lo) / max) * 100}%` }} />}
                <i className="dot" style={{ left: `${((s.n ? s.smart : DEFAULT_CLUB_YDS[s.club]) / max) * 100}%` }} />
              </span>
            ) : <span className={`perf ${s.sgN ? (s.sgPerShot >= 0 ? 'pos' : 'neg') : 'mute'}`}>{s.sgN ? `${sg2(s.sgPerShot)} SG/shot` : '–'}</span>}
            <b className="club-yd">{cv(s.n ? s.smart : DEFAULT_CLUB_YDS[s.club])}<small>{u}</small></b>
          </button>
        ))}
        <p className="fine">Smart distance = median full-swing distance (start to where the next shot was played). Bar = typical window, middle 50% of shots. "default" clubs need tracked shots.</p>
      </section>
      {outOfBag.length > 0 && (
        <section className="card">
          <h2>Not in your bag <span className="mute small">· tracked shots in this window</span></h2>
          {outOfBag.map((x) => <button key={x.club} className="club-row" onClick={() => setOpen(x.club)}><b className="club-name">{x.club}</b><span className="mute small">{x.sgN} shots</span><span /><b className="club-yd">{x.n ? cv(x.smart) : '–'}<small>{u}</small></b></button>)}
        </section>
      )}
    </div>
  );
}

function Compare({ a, b, cv, u }: { a: ClubStats; b: ClubStats; cv: (v: number) => number; u: string }) {
  const rows: [string, (s: ClubStats) => string][] = [
    ['Smart distance', (s) => (s.n ? `${cv(s.smart)} ${u}` : '–')], ['Typical window', (s) => (s.n >= 3 ? `${cv(s.lo)}–${cv(s.hi)}` : '–')],
    ['Longest', (s) => (s.n ? `${cv(s.longest)}` : '–')], ['SG / shot', (s) => (s.sgN ? sg2(s.sgPerShot) : '–')],
    ['Side spread', (s) => (s.latSpread ? `±${s.latSpread.toFixed(0)} yd` : '–')], ['Bias', (s) => bias(s) || 'center'], ['Shots', (s) => String(s.sgN)],
  ];
  return (
    <section className="card"><table className="data"><thead><tr><th /><th>{a.club}</th><th>{b.club}</th></tr></thead>
      <tbody>{rows.map(([l, f]) => <tr key={l}><td className="mute">{l}</td><td>{f(a)}</td><td>{f(b)}</td></tr>)}</tbody></table></section>
  );
}

function ClubDetail({ s, pat, unit, onBack }: { s: ClubStats; pat: Ratios; unit: 'yd' | 'm'; onBack: () => void }) {
  const [sort, setSort] = useState<'recent' | 'dist'>('recent');
  const cv = (yd: number) => Math.round(unit === 'm' ? yd / M_TO_YD : yd);
  const recent = sort === 'recent' ? s.recent : [...s.recent].sort((a, b) => (b.traveled ?? 0) - (a.traveled ?? 0));
  return (
    <div className="page">
      <header className="page-top"><button className="icon-btn" onClick={onBack}>‹</button><h1>{s.club}</h1></header>
      {s.n === 0 && s.sgN === 0 ? <p className="mute">No tracked shots with this club yet. Default: {DEFAULT_CLUB_YDS[s.club]} yd.</p> : (<>
        <section className="card">
          <h2>Club overview</h2>
          <div className="tiles">
            <Tile label="Smart distance" value={s.n ? `${cv(s.smart)}${unit}` : '–'} sub={`${s.n} full shots`} />
            <Tile label="Typical window" value={s.n >= 3 ? `${cv(s.lo)}–${cv(s.hi)}` : '–'} />
            <Tile label="Longest" value={s.n ? cv(s.longest) : '–'} />
            {Object.entries(s.byLie).map(([lie, v]) => <Tile key={lie} label={`From ${lie}`} value={cv(v!.avg)} sub={`${v!.n} shots`} />)}
          </div>
        </section>
        <section className="card"><h2>Dispersion</h2><Scatter pts={s.pts} yLabel="↑ distance (yd)" /></section>
        <section className="card">
          <div className="tiles">
            <Tile label="Strokes gained" value={sg2(s.sgPerShot)} sub={`per shot · ${s.sgN} shots · total ${sg2(s.sgTotal)}`} />
            <Tile label="Directional bias" value={s.leftPct > 0.35 && s.rightPct > 0.35 ? 'Two-way miss' : s.rightPct > s.leftPct + 0.15 ? 'Misses right' : s.leftPct > s.rightPct + 0.15 ? 'Misses left' : 'Centered'}
              sub={`±${s.latSpread.toFixed(0)} yd · ${Math.round(s.leftPct * 100)}% L · ${Math.round(s.rightPct * 100)}% R`} />
          </div>
        </section>
        <section className="card">
          <h2>Miss pattern <span className="mute small">· used by the SG map</span></h2>
          {(() => { const d = s.n ? s.smart : 150; return (
            <p>At {Math.round(d)} yd: <b>±{Math.round(pat.side * d)} yd</b> sideways{Math.abs(pat.biasSide * d) >= 1 ? <>, average miss <b>{Math.round(Math.abs(pat.biasSide * d))} yd {pat.biasSide > 0 ? 'right' : 'left'}</b></> : ''}; <b>±{Math.round(pat.depth * d)} yd</b> long/short{Math.abs(pat.biasDepth * d) >= 1 ? <>, average <b>{Math.round(Math.abs(pat.biasDepth * d))} yd {pat.biasDepth > 0 ? 'long' : 'short'}</b></> : ''}.</p>); })()}
          <p className="fine">From {pat.nSide} shots sideways and {pat.nDepth} approaches long/short, blended with your all-club pattern (your own data gets half the weight at 8 shots). Aim is assumed to be the pin, or the dogleg corner off the tee.</p>
        </section>
        <section className="card"><h2>Distance distribution</h2><Histogram values={s.pts.map((p) => p.along).filter((v) => v > 20)} marker={s.n ? s.smart : undefined} unit="yd" /></section>
        <section className="card">
          <div className="card-h"><h2>Recent shots</h2><div className="seg"><button className={sort === 'recent' ? 'on' : ''} onClick={() => setSort('recent')}>Recent</button><button className={sort === 'dist' ? 'on' : ''} onClick={() => setSort('dist')}>Distance</button></div></div>
          {recent.map((x, i) => (
            <div key={i} className="shot-row"><span><b>{x.traveled ? `${cv(x.traveled)}${unit}` : '—'}</b> <span className="mute small" style={{ textTransform: 'uppercase' }}>{x.lie}</span><br /><span className="mute small">#{x.hole} at {x.courseName} · {new Date(x.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></span>
              <b className={x.sg >= 0 ? 'pos' : 'neg'}>{sg2(x.sg)}</b></div>
          ))}
        </section>
      </>)}
    </div>
  );
}

function BagEditor({ settings, onSettings, onBack }: { settings: Settings; onSettings: (s: Settings) => void; onBack: () => void }) {
  const bag = bagOf(settings);
  const yds = settings.clubYds ?? {};
  const toggle = (c: Club) => onSettings({ ...settings, bag: bag.includes(c) ? bag.filter((x) => x !== c) : [...bag, c] });
  const setYd = (c: Club, v: string) => { const n = { ...yds }; if (v === '') delete n[c]; else n[c] = Math.max(1, Math.min(400, +v)); onSettings({ ...settings, clubYds: n }); };
  return (
    <div className="page">
      <header className="page-top"><button className="icon-btn" onClick={onBack} aria-label="Back to clubs">‹</button><h1>My bag</h1></header>
      <p className={bag.length > 14 ? 'warn-line' : 'mute'}>{bag.length} clubs{bag.length > 14 ? ': the Rules allow at most 14' : ''}. Tick what you carry. A typical distance is optional: it is used for club suggestions until you have 3 tracked shots with that club.</p>
      <section className="card bag-list">
        {CLUBS.map((c) => (
          <div key={c} className={`bag-row ${bag.includes(c) ? 'in' : ''}`}>
            <label><input type="checkbox" checked={bag.includes(c)} onChange={() => toggle(c)} /><b>{c}</b><span className="mute small">{CLUB_NAME[c] ?? ''}</span></label>
            <label className="bag-yd"><input type="number" inputMode="numeric" min={1} max={400} placeholder={String(DEFAULT_CLUB_YDS[c])} value={yds[c] ?? ''} disabled={!bag.includes(c)} onChange={(e) => setYd(c, e.target.value)} aria-label={`${c} typical distance`} /> yd</label>
          </div>
        ))}
      </section>
      <div className="row"><button className="btn" onClick={() => onSettings({ ...settings, bag: undefined, clubYds: undefined })}>Reset to default bag</button><button className="btn primary" onClick={onBack}>Done</button></div>
    </div>
  );
}
