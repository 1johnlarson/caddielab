import { useMemo, useState } from 'react';
import HoleMap, { type MapLabel } from '../components/HoleMap';
import Scorecard, { scoreCls } from '../components/Scorecard';
import type { Club, Course, HoleScore, Lie, LL, Penalty, Round, Settings, Shot } from '../lib/types';
import { bagOf, PENALTY_INFO } from '../lib/types';
import PuttEntry from '../components/PuttEntry';
import { distYd, pinZone, pointInPoly, uid } from '../lib/geo';
import { holeScore, holeSG, pinOf, roundStats, SG_CATS, SG_LABEL } from '../lib/sg';
import { DEFAULT_IMAGERY } from '../lib/imagery';
import { buildSGMap } from '../lib/sgmap';
import { patternFor, type Ratios } from '../lib/pattern';
import type { ClubDist } from '../lib/clubs';

const LIES: Lie[] = ['tee', 'fairway', 'rough', 'sand', 'recovery', 'green'];
const mid = (a: LL, b: LL): LL => ({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 });
const sg2 = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
const toPar = (v: number) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`);

/**
 * Hole-by-hole replay of a saved round. Every edit (drag a shot, change club/lie/penalty,
 * add/remove shots or putts, move the pin) is saved straight away and strokes gained recomputes.
 */
export default function ReplayView({ course, round, settings, clubDist, patterns, onRound, onBack }: {
  course: Course; round: Round; settings: Settings; clubDist: Record<Club, ClubDist>; patterns: Record<Club, Ratios> | null; onRound: (r: Round) => void; onBack: () => void;
}) {
  const [hi, setHi] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [puttDetail, setPuttDetail] = useState(false);
  const [detailHole, setDetailHole] = useState(-1);
  if (detailHole !== hi) { setDetailHole(hi); if (puttDetail) setPuttDetail(false); }
  const [undo, setUndo] = useState<Round[]>([]);
  const [showCard, setShowCard] = useState(false);
  const [gv, setGv] = useState(false);
  const [sgMode, setSgMode] = useState<'off' | 'aim' | 'land'>('off');
  const hole = course.holes[hi];
  const hs = round.holes[hi];
  const pin = pinOf(hole, hs);

  const save = (patch: Partial<HoleScore>) => {
    setUndo((u) => [...u.slice(-29), round]);
    onRound({ ...round, holes: round.holes.map((h, i) => (i === hi ? { ...h, ...patch } : h)) });
  };
  const setShots = (shots: Shot[], extra: Partial<HoleScore> = {}) => save({ shots, ...extra });
  const go = (i: number) => { setHi(i); setSel(null); setGv(false); };

  // where the last full shot finished: green landing spot, or the pin if it was holed from off the green
  const endPos: LL = hs.putts ? hs.greenPos ?? pin : pin;
  const sgList = holeSG(hole, hs);
  const sgBy = new Map(sgList.map((x) => [x.shotIndex, x]));
  const score = holeScore(hs);
  const rs = roundStats(course, round);

  const guessLie = (p: LL, i: number): Lie => {
    if (i === 0) return 'tee';
    if (hole.greenPoly && pointInPoly(p, hole.greenPoly)) return 'green';
    if (course.features?.bunkers.some((b) => pointInPoly(p, b))) return 'sand';
    if (course.features?.fairways.some((f) => pointInPoly(p, f))) return 'fairway';
    return hs.shots[i]?.lie ?? 'rough';
  };
  const moveShot = (i: number, p: LL) => setShots(hs.shots.map((s, j) => (j === i ? { ...s, pos: p, lie: i === 0 ? 'tee' : course.features ? guessLie(p, i) : s.lie } : s)));
  const patchShot = (i: number, patch: Partial<Shot>) => setShots(hs.shots.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const delShot = (i: number) => { setShots(hs.shots.filter((_, j) => j !== i)); setSel(null); };
  const insertAfter = (i: number) => {
    const a = hs.shots[i].pos, b = hs.shots[i + 1]?.pos ?? endPos;
    const p = mid(a, b);
    const shots = [...hs.shots]; shots.splice(i + 1, 0, { id: uid(), pos: p, club: '7i', lie: guessLie(p, i + 1) });
    setShots(shots); setSel(i + 1);
  };
  const addFirst = () => { setShots([{ id: uid(), pos: hole.tee, club: hole.par === 3 ? '7i' : 'Dr', lie: 'tee' }]); setSel(0); };
  const setPutts = (n: number) => {
    const putts = Math.max(0, n);
    const ft = hs.firstPuttFt ?? Math.max(1, Math.round(distYd(hs.greenPos ?? pin, pin) * 3));
    save({ putts, holed: true, firstPuttFt: putts ? ft : null, greenPos: putts ? hs.greenPos ?? endPos : hs.greenPos });
  };
  const moveGreenPos = (p: LL) => save({ greenPos: p, firstPuttFt: Math.max(1, Math.round(distYd(p, pin) * 3)) });

  // map labels: each shot's SG at the middle of its tracer
  const labels: MapLabel[] = useMemo(() => {
    const trail = [...hs.shots.map((s) => s.pos), endPos];
    return hs.shots.flatMap((s, i) => {
      const x = sgBy.get(i); if (!x) return [];
      return [{ at: mid(trail[i], trail[i + 1]), html: `${s.club} <b class="${x.sg >= 0 ? 'pos' : 'neg'}">${sg2(x.sg)}</b>`, cls: 'small' }];
    });
  }, [hs, endPos.lat, endPos.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = sel != null ? hs.shots[sel] : null;
  const sgMap = useMemo(() => (s && sgMode !== 'off' && !gv && s.lie !== 'green'
    ? buildSGMap(course, hole, s.pos, s.lie, pin, { mode: sgMode, reachYd: clubDist.Dr.avg + 10, pattern: (d) => patternFor(d, patterns, clubDist, bagOf(settings)) }) : null),
  [s?.pos.lat, s?.pos.lng, s?.lie, sgMode, gv, pin.lat, pin.lng, hole, course, patterns]); // eslint-disable-line react-hooks/exhaustive-deps
  const totalHole = sgList.reduce((a, x) => a + x.sg, 0);

  return (
    <div className="play replay">
      <HoleMap course={course} hole={hole} ball={endPos} target={endPos} pin={pin} shots={hs.shots} labels={labels}
        showHazards={settings.showHazards} gpsActive={false} imagery={settings.imagery?.[course.id] ?? DEFAULT_IMAGERY}
        onBall={(p) => { if (gv && hs.putts) moveGreenPos(p); }} onTarget={() => {}} onPin={(p) => save({ pin: p, ...(hs.greenPos && hs.putts ? { firstPuttFt: Math.max(1, Math.round(distYd(hs.greenPos, p) * 3)) } : {}) })}
        onTap={(p) => { if (sel != null && !gv) moveShot(sel, p); else if (hs.putts) moveGreenPos(p); }}
        replay={{ selected: sel, onShotMove: moveShot, onShotPick: setSel }}
        greenView={gv ? { from: hs.shots[hs.shots.length - 1]?.pos ?? hole.tee } : null} sgMap={sgMap} />
      {sgMap && sel != null && (
        <aside className="sgmap-card" aria-label="Strokes gained map" style={{ top: 'calc(env(safe-area-inset-top) + 140px)' }}>
          <div className="seg">{(['aim', 'land'] as const).map((m) => <button key={m} className={sgMode === m ? 'on' : ''} onClick={() => setSgMode(m)}>{m === 'aim' ? 'Aim' : 'Landing'}</button>)}</div>
          <div className="grad" /><div className="ends"><span>worse</span><span>typical</span><span>better</span></div>
          <div>Shot {sel + 1} result: <b className={(sgBy.get(sel)?.sg ?? 0) >= 0 ? 'pos' : 'neg'}>{sgBy.get(sel) ? sg2(sgBy.get(sel)!.sg) : '–'}</b></div>
          {sgMap.best && <div>★ Best aim from here: <b className={sgMap.best.sg >= 0 ? 'pos' : 'neg'}>{sg2(sgMap.best.sg)}</b> avg</div>}
          <details><summary>How to read this</summary><div className="fine">{sgMode === 'aim' ? 'Aim value = average over a typical miss pattern. A good result from a poor aim was partly luck.' : 'Value of finishing in each spot, from where this shot was played.'}</div></details>
        </aside>
      )}
      {gv && (() => {
        const z = pinZone(hs.shots[hs.shots.length - 1]?.pos ?? hole.tee, pin, hole.greenPoly);
        return (
          <aside className="gv-panel" aria-label="Green details" style={{ top: 'calc(env(safe-area-inset-top) + 140px)' }}>
            {hs.putts ? <><span>1st putt</span><b className="big">{hs.firstPuttFt ?? '–'} ft</b><span>{hs.putts} putt{hs.putts > 1 ? 's' : ''}</span></> : <span>no putts</span>}
            <span>pin</span><b style={{ textTransform: 'capitalize' }}>{z.depth === 'middle' && z.side === 'center' ? 'Center' : `${z.depth} ${z.side}`}</b>
          </aside>
        );
      })()}

      <header className="play-top">
        <button className="icon-btn" onClick={onBack} aria-label="Back to round">‹</button>
        <div className="hole-id">
          <div className="hole-num">Replay · Hole {hole.number}</div>
          <div className="hole-meta">Par {hole.par} · {Math.round(distYd(hole.tee, hole.green))} yd · {round.courseName}</div>
        </div>
        <div className="topar"><div className="topar-v">{rs.holesPlayed ? toPar(rs.toPar) : '–'}</div><div className="topar-l">{rs.score ? `${rs.score} thru ${rs.holesPlayed}` : ''}</div>{rs.trackedHoles > 0 && <div className="topar-sg">SG {sg2(rs.sgTotal)}</div>}</div>
      </header>

      <div className="hole-strip" role="tablist" aria-label="Holes">
        {course.holes.map((h, i) => {
          const sc = holeScore(round.holes[i]);
          return <button key={i} role="tab" aria-selected={i === hi} className={`hs-btn ${i === hi ? 'on' : ''}`} onClick={() => go(i)}>
            <span>{h.number}</span><b className={sc != null ? scoreCls(sc - h.par) : ''}>{sc ?? '·'}</b></button>;
        })}
      </div>

      <div className="replay-hint">{gv ? (hs.putts ? 'Tap or drag the ball to where your first putt started · drag ⛳ to move the pin' : 'Drag ⛳ to move the pin') : sel != null ? `Drag shot ${sel + 1} or tap the map to move it` : hs.putts ? 'Tap a numbered shot to edit it · tap the map to set where you reached the green · drag ⛳ to move the pin' : 'Tap a numbered shot to edit it · drag ⛳ to move the pin'}</div>

      <section className="sheet replay-sheet"><div className="sheet-body">
        {showCard ? (<>
          <div className="card-h"><h2>Scorecard</h2><button className="btn sm" onClick={() => setShowCard(false)}>Close</button></div>
          <Scorecard course={course} round={round} current={hi} onPick={(i) => { go(i); setShowCard(false); }} />
        </>) : s && sel != null ? (
          <div className="replay-edit">
            <div className="card-h"><h2>Shot {sel + 1}{sgBy.get(sel) && <span className={`sg ${sgBy.get(sel)!.sg >= 0 ? 'pos' : 'neg'}`}> {sg2(sgBy.get(sel)!.sg)}</span>}</h2>
              <div className="row"><button className={`btn sm ${sgMode !== 'off' ? 'on' : ''}`} onClick={() => setSgMode(sgMode === 'off' ? 'aim' : 'off')}>◐ SG map</button>
              <button className="btn sm" onClick={() => setSel(null)}>Done</button></div></div>
            {sgBy.get(sel) && <p className="mute small">{s.lie} {Math.round(sgBy.get(sel)!.startDist)} yd → {sgBy.get(sel)!.endDesc}{sgBy.get(sel)!.traveledYd ? ` · went ${Math.round(sgBy.get(sel)!.traveledYd!)} yd` : ''} · {SG_LABEL[sgBy.get(sel)!.cat]}</p>}
            <label className="row">Club
              <select value={s.club} onChange={(e) => patchShot(sel, { club: e.target.value as Club })}>{(bagOf(settings).includes(s.club) ? bagOf(settings) : [s.club, ...bagOf(settings)]).map((c) => <option key={c}>{c}</option>)}</select></label>
            <div className="pick-row" role="group" aria-label="Lie">{LIES.map((l) => <button key={l} className={`pill lie ${s.lie === l ? 'sel' : ''}`} onClick={() => patchShot(sel, { lie: l })}>{l}</button>)}</div>
            <label className="row">Penalty
              <select value={s.penalty ?? ''} onChange={(e) => patchShot(sel, { penalty: (e.target.value || undefined) as Penalty | undefined })}>
                <option value="">None</option>{(Object.keys(PENALTY_INFO) as Penalty[]).map((p) => <option key={p} value={p}>{PENALTY_INFO[p].label} (+1)</option>)}
              </select></label>
            <div className="row wrap">
              <button className="btn sm" disabled={sel === 0} onClick={() => setSel(sel - 1)}>‹ Prev shot</button>
              <button className="btn sm" disabled={sel >= hs.shots.length - 1} onClick={() => setSel(sel + 1)}>Next shot ›</button>
              <button className="btn sm" onClick={() => insertAfter(sel)}>+ Insert shot after</button>
              <button className="btn sm danger" onClick={() => delShot(sel)}>Delete shot</button>
            </div>
          </div>
        ) : (<>
          <div className="card-h">
            <h2>Hole {hole.number} · <span className={score != null ? scoreCls(score - hole.par) : ''}>{score ?? '–'}</span> {sgList.length > 0 && <span className={`sg ${totalHole >= 0 ? 'pos' : 'neg'}`}>{sg2(totalHole)}</span>}</h2>
            <div className="row">
              <button className="btn sm" disabled={!undo.length} onClick={() => { onRound(undo[undo.length - 1]); setUndo(undo.slice(0, -1)); setSel(null); }}>Undo</button>
              <button className={`btn sm ${gv ? 'on' : ''}`} onClick={() => { setGv(!gv); setSel(null); }}>{gv ? 'Hole' : 'Green'}</button>
              <button className="btn sm" onClick={() => setShowCard(true)}>Card</button>
            </div>
          </div>
          {hs.shots.length === 0 ? (
            <p className="mute">{hs.manualScore != null ? `Score only (${hs.manualScore}). ` : 'No shots tracked. '}<button className="link" onClick={addFirst}>Add a tee shot</button></p>
          ) : (
            <ul className="shot-list">
              {hs.shots.map((x, i) => { const g = sgBy.get(i); return (
                <li key={x.id} onClick={() => setSel(i)} className="clickable">
                  <span className="n">{i + 1}</span><span className="c">{x.club}</span>
                  <span className="l">{x.lie}{x.penalty ? ` · ${PENALTY_INFO[x.penalty].label} +1` : ''}{g ? ` → ${g.endDesc}` : ''}</span>
                  {g && <span className={`sg ${g.sg >= 0 ? 'pos' : 'neg'}`}>{sg2(g.sg)}</span>}
                </li>); })}
            </ul>
          )}
          {hs.shots.length > 0 && <button className="link" onClick={() => insertAfter(hs.shots.length - 1)}>+ Add a shot before the green</button>}
          {hs.puttLog?.length || puttDetail ? (
            <div className="replay-putts">
              <PuttEntry hs={hs} firstFt={hs.firstPuttFt ?? Math.max(1, Math.round(distYd(hs.greenPos ?? endPos, pin) * 3))} onPatch={(p) => save({ ...p, holed: true })} onHoled={(p) => save({ ...p, holed: true, greenPos: hs.greenPos ?? endPos })} />
              <button className="link" onClick={() => { setPuttDetail(false); if (hs.puttLog?.length) save({ puttLog: undefined }); }}>Use putt count only</button>
            </div>
          ) : (<>
          <div className="putt-row">
            <span>Putts</span>
            <button className="btn sm" aria-label="Remove putt" onClick={() => setPutts((hs.putts ?? 0) - 1)} disabled={!hs.putts}>−</button>
            <b>{hs.putts ?? 0}</b>
            <button className="btn sm" aria-label="Add putt" onClick={() => setPutts((hs.putts ?? 0) + 1)}>+</button>
            {!!hs.putts && <label className="ft">1st putt <input type="number" min={1} max={150} value={hs.firstPuttFt ?? ''} onChange={(e) => save({ firstPuttFt: Math.max(1, +e.target.value || 1) })} /> ft</label>}
          </div>
          <button className="link" onClick={() => { setPuttDetail(true); save({ puttLog: undefined, putts: hs.putts || 1, firstPuttFt: hs.firstPuttFt ?? Math.max(1, Math.round(distYd(hs.greenPos ?? endPos, pin) * 3)), greenPos: hs.greenPos ?? endPos }); }}>Record putt by putt</button>
          </>)}
          {sgList.length > 0 && (
            <div className="cat-sum">{SG_CATS.map((c) => { const v = sgList.filter((x) => x.cat === c); return v.length ? <span key={c}>{c} <b className={v.reduce((a, x) => a + x.sg, 0) >= 0 ? 'pos' : 'neg'}>{sg2(v.reduce((a, x) => a + x.sg, 0))}</b></span> : null; })}</div>
          )}
          <div className="row">
            <button className="btn" disabled={hi === 0} onClick={() => go(hi - 1)}>‹ {hi ? `Hole ${course.holes[hi - 1].number}` : 'Prev'}</button>
            <button className="btn primary" onClick={() => (hi < course.holes.length - 1 ? go(hi + 1) : onBack())}>{hi < course.holes.length - 1 ? `Hole ${course.holes[hi + 1].number} ›` : 'Done'}</button>
          </div>
        </>)}
      </div></section>
    </div>
  );
}
