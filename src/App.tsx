import { useMemo, useRef, useState } from 'react';
import { useAppData, newRound } from './lib/store';
import type { Course, Round } from './lib/types';
import { roundStats } from './lib/sg';
import { clubDistances } from './lib/clubs';
import PlayView from './views/PlayView';
import RoundAnalytics from './views/RoundAnalytics';
import StatsView from './views/StatsView';
import CoursesView from './views/CoursesView';
import { Tile } from './components/Charts';
import { demoCourse } from './lib/demo';
import './App.css';

type Tab = 'home' | 'play' | 'rounds' | 'stats' | 'courses';
const toPar = (v: number) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`);

export default function App() {
  const [data, setData] = useAppData();
  const [tab, setTab] = useState<Tab>(data.activeRoundId ? 'play' : 'home');
  const [viewRound, setViewRound] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const clubDist = useMemo(() => clubDistances(data.courses, data.rounds), [data.courses, data.rounds]);
  const courseOf = (r: Round) => data.courses.find((c) => c.id === r.courseId);
  const active = data.rounds.find((r) => r.id === data.activeRoundId);
  const activeCourse = active && courseOf(active);

  const upsertRound = (r: Round) => setData((d) => ({ ...d, rounds: d.rounds.map((x) => (x.id === r.id ? r : x)) }));
  const startRound = (c: Course) => {
    const r = newRound(c);
    setData((d) => ({ ...d, rounds: [...d.rounds, r], activeRoundId: r.id }));
    setTab('play');
  };
  const addCourse = (c: Course) => setData((d) => ({ ...d, courses: [...d.courses, c] }));

  const exportData = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = `caddielab-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  };
  const importData = (f: File) => f.text().then((t) => { const d = JSON.parse(t); if (d.courses && d.rounds) setData({ ...data, ...d }); });

  // ---------- full-screen play ----------
  if (tab === 'play' && active && activeCourse) {
    return (
      <PlayView key={active.id} course={activeCourse} round={active} settings={data.settings} clubDist={clubDist}
        onRound={upsertRound} onSettings={(s) => setData((d) => ({ ...d, settings: s }))}
        onExit={() => setTab('home')}
        onFinish={() => { upsertRound({ ...active, finished: true }); setData((d) => ({ ...d, activeRoundId: null })); setViewRound(active.id); setTab('rounds'); }} />
    );
  }

  const rv = viewRound ? data.rounds.find((r) => r.id === viewRound) : undefined;
  const rvCourse = rv && courseOf(rv);
  const recent = [...data.rounds].sort((a, b) => b.date.localeCompare(a.date));

  let body;
  if (tab === 'rounds' && rv && rvCourse) {
    body = <RoundAnalytics course={rvCourse} round={rv} settings={data.settings} onBack={() => setViewRound(null)}
      onResume={() => { setData((d) => ({ ...d, activeRoundId: rv.id })); setTab('play'); }}
      onDelete={() => { setData((d) => ({ ...d, rounds: d.rounds.filter((x) => x.id !== rv.id), activeRoundId: d.activeRoundId === rv.id ? null : d.activeRoundId })); setViewRound(null); }} />;
  } else if (tab === 'rounds') {
    body = (
      <div className="page">
        <h1>Rounds</h1>
        {!recent.length && <p className="mute">No rounds yet.</p>}
        {recent.map((r) => {
          const c = courseOf(r); const s = c && roundStats(c, r);
          return (
            <button key={r.id} className="card round-row" onClick={() => setViewRound(r.id)}>
              <div><b>{r.courseName}</b><div className="mute">{new Date(r.date).toLocaleDateString()} · {s?.holesPlayed ?? 0} holes{r.finished ? '' : ' · in progress'}</div></div>
              <div className="rr-score"><b>{s?.holesPlayed ? s.score : '–'}</b><span>{s?.holesPlayed ? toPar(s.toPar) : ''}</span></div>
              <div className={`rr-sg ${s && s.sgTotal >= 0 ? 'pos' : 'neg'}`}>{s?.trackedHoles ? `SG ${s.sgTotal >= 0 ? '+' : '−'}${Math.abs(s.sgTotal).toFixed(1)}` : ''}</div>
            </button>
          );
        })}
      </div>
    );
  } else if (tab === 'stats') {
    body = <StatsView courses={data.courses} rounds={data.rounds} clubDist={clubDist} settings={data.settings} />;
  } else if (tab === 'courses' || (tab === 'play' && !active)) {
    body = <CoursesView courses={data.courses} onAdd={addCourse}
      onUpdate={(c) => setData((d) => ({ ...d, courses: d.courses.map((x) => (x.id === c.id ? c : x)) }))}
      onDelete={(id) => setData((d) => ({ ...d, courses: d.courses.filter((x) => x.id !== id) }))}
      onPlay={startRound} />;
  } else {
    const last = recent.find((r) => r.finished);
    const lc = last && courseOf(last); const ls = lc && last ? roundStats(lc, last) : null;
    body = (
      <div className="page">
        <h1 className="brand">CaddieLab</h1>
        {active ? (
          <section className="card hero">
            <div><div className="mute">Round in progress</div><h2>{active.courseName}</h2></div>
            <button className="btn primary big" onClick={() => setTab('play')}>Resume round</button>
          </section>
        ) : (
          <section className="card hero">
            <div><div className="mute">Ready to play?</div><h2>{data.courses.length ? 'Pick a course' : 'Add your first course'}</h2></div>
            <div className="row wrap">
              {data.courses.slice(-3).map((c) => <button key={c.id} className="btn primary" onClick={() => startRound(c)}>Play {c.name}</button>)}
              {!data.courses.length && <button className="btn primary" onClick={() => { const c = demoCourse(); addCourse(c); startRound(c); }}>Try the demo course</button>}
              <button className="btn" onClick={() => setTab('courses')}>Find a course</button>
            </div>
          </section>
        )}
        {ls && last && (
          <section className="card" onClick={() => { setViewRound(last.id); setTab('rounds'); }}>
            <div className="card-h"><h2>Last round · {last.courseName}</h2><span className="link">Details ›</span></div>
            <div className="tiles">
              <Tile label="Score" value={ls.score} sub={toPar(ls.toPar)} />
              <Tile label="SG total" value={ls.trackedHoles ? `${ls.sgTotal >= 0 ? '+' : '−'}${Math.abs(ls.sgTotal).toFixed(1)}` : '–'} />
              <Tile label="Putts" value={ls.putts} />
              <Tile label="GIR" value={ls.girChances ? `${Math.round((100 * ls.girHit) / ls.girChances)}%` : '–'} />
            </div>
          </section>
        )}
        <section className="card">
          <h2>Settings</h2>
          <div className="row"><span>Units</span>
            <div className="seg">{(['yd', 'm'] as const).map((x) => <button key={x} className={data.settings.units === x ? 'on' : ''} onClick={() => setData((d) => ({ ...d, settings: { ...d.settings, units: x } }))}>{x === 'yd' ? 'Yards' : 'Meters'}</button>)}</div></div>
          <label className="row"><input type="checkbox" checked={data.settings.showHazards} onChange={(e) => setData((d) => ({ ...d, settings: { ...d.settings, showHazards: e.target.checked } }))} /> Show bunker / water outlines</label>
          <div className="row">
            <button className="btn sm" onClick={exportData}>Export data</button>
            <button className="btn sm" onClick={() => fileRef.current?.click()}>Import data</button>
            <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importData(e.target.files[0])} />
          </div>
          <p className="fine">Everything is stored locally in this browser. Nothing is uploaded.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="shell">
      <main>{body}</main>
      <nav className="tabbar">
        {([['home', '⌂', 'Home'], ['play', '⛳', 'Play'], ['rounds', '▤', 'Rounds'], ['stats', '◔', 'Stats'], ['courses', '⚑', 'Courses']] as [Tab, string, string][]).map(([t, i, l]) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => { setTab(t); if (t !== 'rounds') setViewRound(null); }}><span>{i}</span>{l}</button>
        ))}
      </nav>
    </div>
  );
}
