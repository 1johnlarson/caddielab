import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppData, newRound } from './lib/store';
import type { Course, Round, Settings } from './lib/types';
import { roundStats, SG_CATS, type SGCat } from './lib/sg';
import { clubDistances } from './lib/clubs';
import { goalSG, shotTable, upAndDown } from './lib/insights';
import { missPatterns } from './lib/pattern';
import PlayView from './views/PlayView';
import RoundAnalytics from './views/RoundAnalytics';
import CoursesView from './views/CoursesView';
import PlayerView, { CategoryView } from './views/PlayerView';
import ProfileView from './views/ProfileView';
import ClubsView from './views/ClubsView';
import ReplayView from './views/ReplayView';
import { demoCourse, demoFeatures } from './lib/demo';
import './App.css';

type Tab = 'player' | 'clubs' | 'courses' | 'activity' | 'play';
const toPar = (v: number) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '–');

export default function App() {
  const [data, setData] = useAppData();
  useEffect(() => { // older demo courses were saved without fairway/bunker/water outlines
    if (data.courses.some((c) => c.source === 'demo' && !c.features))
      setData((d) => ({ ...d, courses: d.courses.map((c) => (c.source === 'demo' && !c.features ? { ...c, features: demoFeatures(c.holes) } : c)) }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [tab, setTab] = useState<Tab>(data.activeRoundId ? 'play' : 'player');
  const [viewRound, setViewRound] = useState<string | null>(null);
  const [cat, setCat] = useState<SGCat | null>(null);
  const [profile, setProfile] = useState(false);
  const [replay, setReplay] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const clubDist = useMemo(() => clubDistances(data.courses, data.rounds, data.settings.clubYds), [data.courses, data.rounds, data.settings.clubYds]);
  const patterns = useMemo(() => missPatterns(shotTable(data.courses, data.rounds.filter((r) => r.finished))), [data.courses, data.rounds]);
  const courseOf = (r: Round) => data.courses.find((c) => c.id === r.courseId);
  const active = data.rounds.find((r) => r.id === data.activeRoundId);
  const activeCourse = active && courseOf(active);
  const setSettings = (s: Settings) => setData((d) => ({ ...d, settings: s }));
  const goal = data.settings.goalHcp ?? 10;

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
      <PlayView key={active.id} course={activeCourse} round={active} settings={data.settings} clubDist={clubDist} patterns={patterns}
        onRound={upsertRound} onSettings={setSettings}
        onExit={() => setTab('player')}
        onDelete={() => { setData((d) => ({ ...d, rounds: d.rounds.filter((x) => x.id !== active.id), activeRoundId: null })); setTab('activity'); }}
        onFinish={() => { upsertRound({ ...active, finished: true }); setData((d) => ({ ...d, activeRoundId: null })); setViewRound(active.id); setTab('activity'); }} />
    );
  }

  const rp = replay ? data.rounds.find((r) => r.id === replay) : undefined;
  const rpCourse = rp && courseOf(rp);
  if (rp && rpCourse) {
    return <ReplayView key={rp.id} course={rpCourse} round={rp} settings={data.settings} clubDist={clubDist} patterns={patterns} onRound={upsertRound} onBack={() => setReplay(null)} />;
  }

  const rv = viewRound ? data.rounds.find((r) => r.id === viewRound) : undefined;
  const rvCourse = rv && courseOf(rv);
  const recent = [...data.rounds].sort((a, b) => b.date.localeCompare(a.date));

  const startCard = active ? (
    <section className="card hero">
      <div><div className="mute">Round in progress</div><h2>{active.courseName}</h2></div>
      <button className="btn primary big" onClick={() => setTab('play')}>Resume round</button>
    </section>
  ) : (
    <section className="card hero">
      <div><div className="mute">Ready to play?</div><h2>{data.courses.length ? 'Start a round' : 'Add your first course'}</h2></div>
      <div className="row wrap">
        {data.courses.slice(-3).map((c) => <button key={c.id} className="btn primary" onClick={() => startRound(c)}>Play {c.name}</button>)}
        {!data.courses.length && <button className="btn primary" onClick={() => { const c = demoCourse(); addCourse(c); startRound(c); }}>Try the demo course</button>}
        <button className="btn" onClick={() => setTab('courses')}>Find a course</button>
      </div>
    </section>
  );

  let body;
  if (tab === 'activity' && rv && rvCourse) {
    body = <RoundAnalytics course={rvCourse} round={rv} courses={data.courses} rounds={data.rounds} settings={data.settings} onBack={() => setViewRound(null)} onReplay={() => setReplay(rv.id)}
      onResume={() => { setData((d) => ({ ...d, activeRoundId: rv.id })); setTab('play'); }}
      onDelete={() => { setData((d) => ({ ...d, rounds: d.rounds.filter((x) => x.id !== rv.id), activeRoundId: d.activeRoundId === rv.id ? null : d.activeRoundId })); setViewRound(null); }} />;
  } else if (tab === 'activity') {
    const list = recent.filter((r) => !q || r.courseName.toLowerCase().includes(q.toLowerCase()));
    body = (
      <div className="page">
        <h1>My activity</h1>
        <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search courses…" />
        {!list.length && <p className="mute">No rounds yet.</p>}
        {list.map((r) => {
          const c = courseOf(r); if (!c) return null;
          const s = roundStats(c, r); const ud = upAndDown(c, r);
          const vsGoal = s.trackedHoles ? s.sgTotal - goalSG(goal) * (s.trackedHoles / 18) : null;
          const maxAbs = Math.max(1, ...SG_CATS.map((k) => Math.abs(s.sg[k])));
          return (
            <button key={r.id} className="card act-card" onClick={() => setViewRound(r.id)}>
              <div className="act-top">
                <div><b>{r.courseName}</b><div className="mute small">{new Date(r.date).toLocaleDateString()} · {s.holesPlayed} holes{r.finished ? '' : ' · in progress'}</div></div>
                <div className="rr-score"><b>{s.holesPlayed ? s.score : '–'}</b><span>{s.holesPlayed ? toPar(s.toPar) : ''}</span></div>
              </div>
              <div className="act-stats">
                {vsGoal != null && <div><b className={vsGoal >= 0 ? 'pos' : 'neg'}>{vsGoal >= 0 ? '+' : '−'}{Math.abs(vsGoal).toFixed(1)}</b><span>vs goal</span></div>}
                <div><b>{pct(s.firHit, s.firChances)}</b><span>FWY</span></div>
                <div><b>{pct(s.girHit, s.girChances)}</b><span>GIR</span></div>
                <div><b>{pct(ud.ok, ud.ch)}</b><span>UP&amp;DN</span></div>
                <div><b>{s.puttHoles ? s.putts : '–'}</b><span>PUTTS</span></div>
                {s.trackedHoles > 0 && (
                  <div className="dasp" title="Strokes gained: Driving, Approach, Short game, Putting">
                    {SG_CATS.map((k) => <i key={k} className={s.sg[k] >= 0 ? 'up' : 'down'} style={{ height: `${8 + (Math.abs(s.sg[k]) / maxAbs) * 14}px` }}><em>{({ OTT: 'D', APP: 'A', ARG: 'S', PUTT: 'P' })[k]}</em></i>)}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    );
  } else if (tab === 'clubs') {
    body = <ClubsView courses={data.courses} rounds={data.rounds} settings={data.settings} onSettings={setSettings} />;
  } else if (tab === 'courses') {
    body = <CoursesView courses={data.courses} rounds={data.rounds} onAdd={addCourse}
      onUpdate={(c) => setData((d) => ({ ...d, courses: d.courses.map((x) => (x.id === c.id ? c : x)) }))}
      onDelete={(id) => setData((d) => ({ ...d, courses: d.courses.filter((x) => x.id !== id) }))}
      onPlay={startRound} />;
  } else if (tab === 'play') {
    body = <div className="page"><h1>Play</h1>{startCard}</div>;
  } else if (profile) {
    body = <ProfileView courses={data.courses} rounds={data.rounds} settings={data.settings} onBack={() => setProfile(false)} />;
  } else if (cat) {
    body = <CategoryView cat={cat} courses={data.courses} rounds={data.rounds} settings={data.settings} onSettings={setSettings} onCat={setCat} onBack={() => setCat(null)} />;
  } else {
    body = (
      <>
        <PlayerView courses={data.courses} rounds={data.rounds} settings={data.settings} onSettings={setSettings} onCat={setCat} onProfile={() => setProfile(true)} header={startCard} />
        <div className="page" style={{ paddingTop: 0 }}>
          <section className="card">
            <h2>Settings</h2>
            <div className="row"><span>Units</span>
              <div className="seg">{(['yd', 'm'] as const).map((x) => <button key={x} className={data.settings.units === x ? 'on' : ''} onClick={() => setSettings({ ...data.settings, units: x })}>{x === 'yd' ? 'Yards' : 'Meters'}</button>)}</div></div>
            <label className="row"><input type="checkbox" checked={data.settings.showHazards} onChange={(e) => setSettings({ ...data.settings, showHazards: e.target.checked })} /> Show bunker / water outlines</label>
            <div className="row">
              <button className="btn sm" onClick={exportData}>Export data</button>
              <button className="btn sm" onClick={() => fileRef.current?.click()}>Import data</button>
              <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importData(e.target.files[0])} />
            </div>
            <p className="fine">Everything is stored locally in this browser. Nothing is uploaded.</p>
          </section>
        </div>
      </>
    );
  }

  return (
    <div className="shell">
      <main>{body}</main>
      <nav className="tabbar">
        {([['player', '◉', 'Player'], ['clubs', '⚲', 'Clubs'], ['courses', '⚑', 'Courses'], ['activity', '▤', 'Activity'], ['play', '⛳', active ? 'Resume' : 'Start round']] as [Tab, string, string][]).map(([t, i, l]) => (
          <button key={t} className={`${tab === t ? 'on' : ''} ${t === 'play' ? 'play-tab' : ''}`} onClick={() => { setTab(t); if (t !== 'activity') setViewRound(null); if (t !== 'player') { setCat(null); setProfile(false); } }}><span>{i}</span>{l}</button>
        ))}
      </nav>
    </div>
  );
}
