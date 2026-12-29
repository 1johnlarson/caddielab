import { useEffect, useRef, useState } from 'react';
import L from '../lib/leaflet';
import type { Course, Hole, LL, Round } from '../lib/types';
import { passport, scopedRounds } from '../lib/insights';
import { Spark } from '../components/Charts';
import { distYd, uid } from '../lib/geo';
import { demoCourse } from '../lib/demo';
import { DEFAULT_IMAGERY, imageryLayer } from '../lib/imagery';
import { importCourse, searchCourses, type PlaceHit } from '../lib/osm';

export default function CoursesView({ courses, rounds, onAdd, onUpdate, onDelete, onPlay }: {
  courses: Course[]; rounds: Round[]; onAdd: (c: Course) => void; onUpdate: (c: Course) => void; onDelete: (id: string) => void; onPlay: (c: Course) => void;
}) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<Course | null>(null);
  const [season, setSeason] = useState<string>('all');
  const years = [...new Set(rounds.map((r) => r.date.slice(0, 4)))].sort().reverse();
  const pp = passport(courses, scopedRounds(courses, season === 'all' ? rounds : rounds.filter((r) => r.date.startsWith(season)), 0));
  const ppBy = new Map(pp.byCourse.map((x) => [x.course.id, x]));
  const ordered = [...courses].sort((a, b) => (ppBy.get(b.id)?.rounds ?? 0) - (ppBy.get(a.id)?.rounds ?? 0));

  const search = async () => {
    setErr(null); setBusy('Searching…');
    try { setHits(await searchCourses(q)); } catch (e) { setErr(String((e as Error).message)); } finally { setBusy(null); }
  };
  const doImport = async (h: PlaceHit) => {
    setErr(null); setBusy('Importing from OpenStreetMap…');
    try { const c = await importCourse({ lat: h.lat, lng: h.lng }, h.name.split(',')[0]); onAdd(c); setHits([]); }
    catch (e) { setErr(String((e as Error).message)); } finally { setBusy(null); }
  };
  const nearMe = () => {
    navigator.geolocation?.getCurrentPosition(
      (p) => doImport({ name: 'Nearby course', lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => setErr(e.message), { enableHighAccuracy: true });
  };

  if (editing) return <CourseEditor initial={editing} onCancel={() => setEditing(null)} onSave={(c) => { if (courses.some((x) => x.id === c.id)) onUpdate(c); else onAdd(c); setEditing(null); }} />;

  return (
    <div className="page">
      <h1>Courses</h1>
      {rounds.length > 0 && (
        <section className="card">
          <div className="card-h"><h2>Golf passport</h2>
            <div className="seg">{['all', ...years].map((y) => <button key={y} className={season === y ? 'on' : ''} onClick={() => setSeason(y)}>{y === 'all' ? 'All seasons' : y}</button>)}</div></div>
          <div className="tiles">
            <div className="tile"><div className="tile-v">{pp.courses}</div><div className="tile-l">courses</div></div>
            <div className="tile"><div className="tile-v">{pp.rounds}</div><div className="tile-l">rounds</div></div>
            <div className="tile"><div className="tile-v">{pp.holes.toLocaleString()}</div><div className="tile-l">holes</div></div>
            <div className="tile"><div className="tile-v">{pp.shots.toLocaleString()}</div><div className="tile-l">shots</div></div>
          </div>
        </section>
      )}
      <section className="card">
        <h2>Find a course (OpenStreetMap)</h2>
        <div className="row">
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="Course name, city" />
          <button className="btn primary" onClick={search} disabled={!q}>Search</button>
        </div>
        <div className="row">
          <button className="btn" onClick={nearMe}>◎ Import course near me</button>
          <button className="btn" onClick={() => onAdd(demoCourse())}>+ Demo course</button>
          <button className="btn" onClick={() => setEditing({ id: uid(), name: 'My course', source: 'manual', center: { lat: 0, lng: 0 }, holes: [] })}>✎ Build manually</button>
        </div>
        {busy && <p className="mute">{busy}</p>}
        {err && <p className="err">{err}</p>}
        {hits.map((h, i) => (
          <div key={i} className="list-row"><span>{h.name}</span><button className="btn sm" onClick={() => doImport(h)}>Import</button></div>
        ))}
        <p className="fine">Hole lines, greens, bunkers and water come from OSM's golf tags. Coverage varies: if a course imports without holes, build it manually (2 taps per hole).</p>
      </section>

      {ordered.map((c) => { const p = ppBy.get(c.id); return (
        <section key={c.id} className="card course-card">
          <div className="card-h">
            <div><h2>{c.name}</h2><div className="mute">{c.holes.length} holes · par {c.holes.reduce((a, h) => a + h.par, 0)} · {c.holes.reduce((a, h) => a + Math.round(distYd(h.tee, h.green)), 0)} yd · {c.source}</div></div>
            <button className="btn primary" onClick={() => onPlay(c)} disabled={!c.holes.length}>Play</button>
          </div>
          {p && (
            <div className="pp-row">
              <div><span className="mute small">Avg</span><b>{p.avg != null ? p.avg.toFixed(1) : '–'}</b></div>
              <div><span className="mute small">Best</span><b>{p.best ? `${p.best.s.score}` : '–'}</b>{p.best && <span className="mute small"> {p.best.s.toPar >= 0 ? '+' : ''}{p.best.s.toPar}</span>}</div>
              <div><span className="mute small">Rounds</span><b>{p.rounds}</b></div>
              <div className="pp-spark">{p.trend.length > 1 && <><span className="mute small">Scoring trend</span><Spark values={p.trend} invert /></>}</div>
            </div>
          )}
          <div className="row">
            <button className="btn sm" onClick={() => setEditing(c)}>Edit</button>
            <button className="btn sm danger" onClick={() => { if (confirm(`Delete ${c.name}?`)) onDelete(c.id); }}>Delete</button>
          </div>
        </section>
      ); })}
    </div>
  );
}

/** Manual course builder / editor: tap tee then green for each hole; edit par. */
function CourseEditor({ initial, onSave, onCancel }: { initial: Course; onSave: (c: Course) => void; onCancel: () => void }) {
  const [c, setC] = useState<Course>(initial);
  const [hi, setHi] = useState(0);
  const [step, setStep] = useState<'tee' | 'green'>(initial.holes.length ? 'tee' : 'tee');
  const [pending, setPending] = useState<LL | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const grp = useRef<L.LayerGroup | null>(null);
  const st = useRef({ step, pending, hi, c });
  st.current = { step, pending, hi, c };

  useEffect(() => {
    const m = L.map(el.current!, { zoomControl: true, maxZoom: 21 });
    imageryLayer(DEFAULT_IMAGERY).addTo(m);
    grp.current = L.layerGroup().addTo(m);
    const h0 = initial.holes[0];
    if (h0) m.fitBounds(L.latLngBounds(initial.holes.flatMap((h) => [[h.tee.lat, h.tee.lng], [h.green.lat, h.green.lng]] as [number, number][])));
    else if (initial.center.lat) m.setView([initial.center.lat, initial.center.lng], 16);
    else { m.setView([39.5, -98.35], 4); navigator.geolocation?.getCurrentPosition((p) => m.setView([p.coords.latitude, p.coords.longitude], 17)); }
    m.on('click', (e: L.LeafletMouseEvent) => {
      const p = { lat: e.latlng.lat, lng: e.latlng.lng };
      const s = st.current;
      if (s.step === 'tee') { setPending(p); setStep('green'); return; }
      const tee = s.pending ?? s.c.holes[s.hi]?.tee; if (!tee) return;
      const len = distYd(tee, p);
      const prev = s.c.holes[s.hi];
      const hole: Hole = { number: s.hi + 1, par: prev?.par ?? (len < 250 ? 3 : len < 490 ? 4 : 5), handicap: prev?.handicap, tee, green: p, path: [tee, p] };
      const holes = s.c.holes.slice(); holes[s.hi] = hole;
      setC({ ...s.c, holes, center: s.c.center.lat ? s.c.center : tee });
      setPending(null); setStep('tee'); setHi(s.hi + 1);
    });
    map.current = m;
    return () => { m.remove(); };
  }, [initial]);

  useEffect(() => {
    const g = grp.current; if (!g) return; g.clearLayers();
    c.holes.forEach((h, i) => {
      L.polyline([[h.tee.lat, h.tee.lng], [h.green.lat, h.green.lng]], { color: i === hi ? '#ffd24a' : '#fff', weight: 2 }).addTo(g);
      L.circleMarker([h.green.lat, h.green.lng], { radius: 6, color: '#7CFC9A' }).bindTooltip(String(h.number), { permanent: true, direction: 'top' }).addTo(g);
    });
    if (pending) L.circleMarker([pending.lat, pending.lng], { radius: 6, color: '#ffd24a' }).addTo(g);
  }, [c, hi, pending]);

  const setPar = (par: number) => { const holes = c.holes.slice(); if (holes[hi]) { holes[hi] = { ...holes[hi], par }; setC({ ...c, holes }); } };
  const cur = c.holes[hi];

  return (
    <div className="editor">
      <div ref={el} className="editor-map" />
      <div className="editor-panel">
        <input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />
        <div className="row">
          <button className="icon-btn" disabled={hi === 0} onClick={() => { setHi(hi - 1); setStep('tee'); setPending(null); }}>◀</button>
          <b>Hole {hi + 1}</b>
          <button className="icon-btn" disabled={hi >= c.holes.length} onClick={() => { setHi(hi + 1); setStep('tee'); setPending(null); }}>▶</button>
          <span className="mute">{step === 'tee' ? 'Tap the tee' : 'Now tap the green center'}</span>
        </div>
        {cur && <div className="row"><span>Par</span>{[3, 4, 5].map((p) => <button key={p} className={`pill ${cur.par === p ? 'sel' : ''}`} onClick={() => setPar(p)}>{p}</button>)}
          <span className="mute">{Math.round(distYd(cur.tee, cur.green))} yd</span></div>}
        <div className="row">
          <button className="btn primary" disabled={!c.holes.length} onClick={() => onSave(c)}>Save ({c.holes.length} holes)</button>
          <button className="btn" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
