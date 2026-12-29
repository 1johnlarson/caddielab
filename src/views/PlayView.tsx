import { useEffect, useMemo, useRef, useState } from 'react';
import HoleMap, { type MapLabel } from '../components/HoleMap';
import Scorecard from '../components/Scorecard';
import type { Club, Course, HoleScore, Lie, LL, Penalty, Round, Settings, Shot } from '../lib/types';
import { bagOf, PENALTY_INFO } from '../lib/types';
import PuttEntry from '../components/PuttEntry';
import { bearing, destination, distYd, fmtDist, frontBack, pinZone, pointInPoly, uid } from '../lib/geo';
import { fetchElevations, fetchWeather, playsLike, weatherLabel } from '../lib/weather';
import { expectedAt, holeSG, pinOf, roundStats, SG_CATS, SG_LABEL, strokesSoFar } from '../lib/sg';
import { DEFAULT_IMAGERY, findCaptures, imageryLabel, type Capture, type ImagerySpec } from '../lib/imagery';
import { suggestClub, type ClubDist } from '../lib/clubs';
import { buildSGMap } from '../lib/sgmap';
import { patternEllipse, patternFor, type Ratios } from '../lib/pattern';

interface Props {
  course: Course;
  round: Round;
  settings: Settings;
  clubDist: Record<Club, ClubDist>;
  patterns: Record<Club, Ratios> | null;
  onRound: (r: Round) => void;
  onSettings: (s: Settings) => void;
  onExit: () => void;
  onFinish: () => void;
  onDelete: () => void;
}

const LIES: Lie[] = ['tee', 'fairway', 'rough', 'sand', 'recovery', 'green'];
const mid = (a: LL, b: LL): LL => ({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 });
const sgFmt = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
const toParFmt = (v: number) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`);

export default function PlayView({ course, round, settings, clubDist, patterns, onRound, onSettings, onExit, onFinish, onDelete }: Props) {
  const firstOpen = Math.max(0, round.holes.findIndex((h) => !h.holed && h.manualScore == null));
  const [hi, setHi] = useState(firstOpen);
  const hole = course.holes[hi];
  const hs = round.holes[hi];
  const pin = pinOf(hole, hs);

  const lastBall = (h: HoleScore): LL => {
    const last = h.shots[h.shots.length - 1];
    return last ? last.pos : course.holes[hi].tee;
  };
  const [ball, setBall] = useState<LL>(() => lastBall(hs));
  const defaultTarget = (from: LL) => {
    const d = distYd(from, pin);
    const reach = Math.min(d, clubDist.Dr.avg);
    return d <= reach + 5 ? pin : destination(from, bearing(from, pin), (reach * 0.95) / 1.0936);
  };
  const [target, setTarget] = useState<LL>(() => defaultTarget(lastBall(hs)));
  const [tapMode, setTapMode] = useState<'target' | 'ball'>('target');
  const [lieOverride, setLieOverride] = useState<Lie | null>(null);
  const [clubOverride, setClubOverride] = useState<Club | null>(null);
  const [panel, setPanel] = useState<'shots' | 'putt' | 'card' | 'pen' | 'img' | 'menu' | 'club' | 'lie' | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [editShot, setEditShot] = useState<string | null>(null);
  const [greenView, setGreenView] = useState(false);
  const bag = bagOf(settings);
  const [sgMode, setSgMode] = useState<'off' | 'aim' | 'land'>('off');

  // reset per hole
  useEffect(() => {
    const b = lastBall(round.holes[hi]);
    setBall(b); setTarget(defaultTarget(b)); setLieOverride(null); setClubOverride(null);
    setPanel(null); setHint(null);
    setGreenView(round.holes[hi].putts != null && !round.holes[hi].holed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hi]);

  const setHole = (patch: Partial<HoleScore>) => {
    const holes = round.holes.slice(); holes[hi] = { ...hs, ...patch }; onRound({ ...round, holes });
  };

  // ---------- imagery archive scan ----------
  const [caps, setCaps] = useState<Capture[] | null>(null);
  const [scan, setScan] = useState<string | null>(null);
  const runScan = () => {
    setScan('Checking Esri archive…'); setCaps([]);
    findCaptures(hole.green, (f, n, t) => { setCaps(f); setScan(`Checked ${n} of ${t} releases`); })
      .then(() => setScan(null)).catch((e) => setScan(`Archive unavailable: ${(e as Error).message}`));
  };

  // ---------- GPS ----------
  const [gps, setGps] = useState(false);
  const [gpsErr, setGpsErr] = useState<string | null>(null);
  useEffect(() => {
    if (!gps) return;
    if (!navigator.geolocation) { setGpsErr('No GPS in this browser'); setGps(false); return; }
    const id = navigator.geolocation.watchPosition(
      (p) => { setGpsErr(null); setBall({ lat: p.coords.latitude, lng: p.coords.longitude }); },
      (e) => { setGpsErr(e.message); setGps(false); },
      { enableHighAccuracy: true, maximumAge: 2000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [gps]);

  // ---------- weather ----------
  const [wxErr, setWxErr] = useState<string | null>(null);
  const loadWeather = () => {
    fetchWeather(hole.green).then((w) => { setWxErr(null); onRound({ ...round, weather: w }); }).catch((e) => setWxErr(String(e.message ?? e)));
  };
  useEffect(() => {
    const age = round.weather ? Date.now() - Date.parse(round.weather.fetchedAt) : Infinity;
    if (age > 15 * 60_000) loadWeather();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hi]);
  const wx = round.weather ?? null;

  // ---------- elevation (debounced) ----------
  const [elev, setElev] = useState<{ ball: number; target: number; pin: number } | null>(null);
  const [elevErr, setElevErr] = useState<string | null>(null);
  const tmr = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!settings.elevation) return;
    clearTimeout(tmr.current);
    tmr.current = window.setTimeout(() => {
      fetchElevations([ball, target, pin]).then(([b, t, p]) => { setElevErr(null); setElev({ ball: b, target: t, pin: p }); })
        .catch((e) => setElevErr(String(e.message ?? e)));
    }, 350);
  }, [ball, target, pin, settings.elevation]);

  // ---------- measurements ----------
  const u = settings.units;
  const fb = frontBack(ball, pin, hole.greenPoly);
  const legA = distYd(ball, target), legB = distYd(target, pin);
  const plA = playsLike(legA, bearing(ball, target), { elevDeltaM: elev ? elev.target - elev.ball : null, weather: wx, useElev: settings.elevation, useWeather: settings.weatherAdj });
  const plB = playsLike(legB, bearing(target, pin), { elevDeltaM: elev ? elev.pin - elev.target : null, weather: wx, useElev: settings.elevation, useWeather: settings.weatherAdj });
  const plPin = playsLike(fb.center, bearing(ball, pin), { elevDeltaM: elev ? elev.pin - elev.ball : null, weather: wx, useElev: settings.elevation, useWeather: settings.weatherAdj });
  const adjusted = (settings.elevation && elev) || (settings.weatherAdj && wx);
  const suggested = suggestClub(plA.total, clubDist, bag);

  const labels: MapLabel[] = useMemo(() => {
    const l = (pl: typeof plA) => `<b>${fmtDist(pl.raw, u)}</b>${adjusted && Math.abs(pl.total - pl.raw) >= 1 ? `<small>plays ${fmtDist(pl.total, u)}</small>` : ''}`;
    const out: MapLabel[] = [{ at: mid(ball, target), html: l(plA) }];
    if (legB > 3) out.push({ at: mid(target, pin), html: l(plB) });
    return out;
  }, [ball, target, pin, plA.total, plB.total, adjusted, u]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- lie detection ----------
  const autoLie = (p: LL): Lie => {
    if (hs.shots.length === 0) return 'tee';
    if (hole.greenPoly && pointInPoly(p, hole.greenPoly)) return 'green';
    const f = course.features;
    if (f) {
      if (f.bunkers.some((x) => pointInPoly(p, x))) return 'sand';
      if (f.fairways.some((x) => pointInPoly(p, x))) return 'fairway';
      if (f.fairways.length) return 'rough';
    }
    return 'fairway';
  };
  const lie = lieOverride ?? autoLie(ball);
  // strokes-gained map for the next shot (rounded ball position so dragging doesn't recompute every pixel)
  const bKey = `${ball.lat.toFixed(5)},${ball.lng.toFixed(5)}`;
  const sgMap = useMemo(() => (sgMode === 'off' || greenView || lie === 'green' ? null
    : buildSGMap(course, hole, ball, lie, pin, { mode: sgMode, reachYd: clubDist.Dr.avg + 10, pattern: (d) => patternFor(d, patterns, clubDist, bag) })), // eslint-disable-line react-hooks/exhaustive-deps
  [sgMode, greenView, bKey, lie, pin.lat, pin.lng, hole, course, patterns]);
  const tCarry = distYd(ball, target);
  const tPat = patternFor(tCarry, patterns, clubDist, bag);
  const patPoly = useMemo(() => (sgMap && sgMode === 'aim' && tCarry > 20 ? [1, 2].map((k) => patternEllipse(ball, target, tPat, tCarry, k)) : null),
    [sgMap, sgMode, bKey, target.lat, target.lng, patterns]); // eslint-disable-line react-hooks/exhaustive-deps
  const club = clubOverride ?? suggested;
  const onGreen = lie === 'green' || distYd(ball, pin) < 8;

  // ---------- actions ----------
  const hit = () => {
    const shot: Shot = { id: uid(), pos: ball, club, lie };
    setHole({ shots: [...hs.shots, shot], holed: false });
    setLieOverride(null); setClubOverride(null);
    if (!gps) { setTapMode('ball'); setHint('Tap the map where the ball finished'); }
    setTarget(defaultTarget(ball));
  };
  const addPenalty = (pen: Penalty) => {
    if (!hs.shots.length) return;
    const shots = hs.shots.slice();
    const last = shots[shots.length - 1];
    shots[shots.length - 1] = { ...last, penalty: pen };
    setHole({ shots });
    if (PENALTY_INFO[pen].strokeAndDistance) {
      setBall(last.pos); setLieOverride(last.lie); setHint(`${PENALTY_INFO[pen].label}: +1 stroke, replay from previous spot`);
    } else {
      setTapMode('ball'); setHint(`${PENALTY_INFO[pen].label}: +1 stroke. Tap your drop spot`);
    }
    setPanel(null);
  };
  const goGreen = () => {
    const ft = Math.max(1, Math.round(distYd(ball, pin) * 3));
    setHole({ putts: hs.putts ?? 2, firstPuttFt: hs.firstPuttFt ?? (ft < 150 ? ft : 20), greenPos: ball });
    setPanel(null); setGreenView(true);
  };
  const holeOutWith = (p: Partial<HoleScore>) => {
    setHole({ ...p, holed: true }); setHint(null);
    if (hi < course.holes.length - 1) setHi(hi + 1); else setPanel('card');
  };
  const puttFirstFt = hs.firstPuttFt ?? Math.max(1, Math.round(distYd(hs.greenPos ?? ball, pin) * 3));
  const holeOut = (chipIn = false) => {
    setHole(chipIn ? { holed: true, putts: 0, firstPuttFt: null } : { holed: true, putts: hs.putts ?? 0 });
    setHint(null);
    if (hi < course.holes.length - 1) setHi(hi + 1); else setPanel('card');
  };
  const updateShot = (id: string, patch: Partial<Shot>) => setHole({ shots: hs.shots.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const deleteShot = (id: string) => { setHole({ shots: hs.shots.filter((s) => s.id !== id), holed: false }); setEditShot(null); };

  // in the green close-up, moving the ball marks where the first putt starts
  const moveBall = (p: LL) => {
    setBall(p);
    if (greenView && hs.putts != null && !hs.holed && !hs.puttLog?.length) setHole({ greenPos: p, firstPuttFt: Math.max(1, Math.round(distYd(p, pin) * 3)) });
  };
  const onTap = (p: LL) => {
    if (greenView) { moveBall(p); return; }
    if (tapMode === 'ball') { setBall(p); setTapMode('target'); setHint(null); setTarget(defaultTarget(p)); }
    else setTarget(p);
  };

  // ---------- header numbers ----------
  const rs = roundStats(course, round);
  const sgList = holeSG(hole, hs, { ball, lie });
  const sgByShot = new Map(sgList.map((x) => [x.shotIndex, x]));
  const holeSgCat = SG_CATS.map((c) => ({ c, v: sgList.filter((x) => x.cat === c).reduce((a, x) => a + x.sg, 0), n: sgList.filter((x) => x.cat === c).length }));
  const holeSgTotal = sgList.reduce((a, x) => a + x.sg, 0);
  const holeDone = hs.holed || (hs.putts != null && !!hs.shots.length);
  const roundSg = rs.sgTotal + (holeDone ? 0 : holeSgTotal); // completed holes + live current hole
  const live = sgList.find((x) => x.provisional);
  const lastShot = hs.shots[hs.shots.length - 1];
  const expHere = expectedAt(lie, distYd(ball, pin));
  const imagery: ImagerySpec = settings.imagery?.[course.id] ?? DEFAULT_IMAGERY;
  const setImagery = (sp: ImagerySpec) => onSettings({ ...settings, imagery: { ...settings.imagery, [course.id]: sp } });
  const strokes = strokesSoFar(hs);
  const windRel = wx ? (wx.windFromDeg - bearing(hole.tee, hole.green) + 180 + 360) % 360 : 0; // arrow points where wind blows, relative to hole-up

  return (
    <div className="play">
      <HoleMap course={course} hole={hole} ball={ball} target={target} pin={pin} shots={hs.shots} labels={labels}
        showHazards={settings.showHazards} gpsActive={gps} imagery={imagery}
        onBall={moveBall} onTarget={setTarget} onPin={(p) => setHole({ pin: p })} onTap={onTap}
        greenView={greenView ? { from: hs.shots[hs.shots.length - 1]?.pos ?? hole.tee } : null} sgMap={sgMap} patternPoly={patPoly} />
      {/* top bar: menu · hole switcher · score */}
      <header className="pv-top">
        <button className="pv-round" onClick={() => setPanel(panel === 'menu' ? null : 'menu')} aria-label="Round menu">☰</button>
        <div className="pv-hole">
          <button className="pv-arrow" disabled={hi === 0} onClick={() => setHi(hi - 1)} aria-label="Previous hole">‹</button>
          <button className="pv-title" onClick={() => setPanel(panel === 'card' ? null : 'card')} aria-label="Scorecard and hole list">
            <b>Hole {hole.number}</b>
            <span>Par {hole.par} · {fmtDist(distYd(hole.tee, hole.green), u)} {u}{hole.handicap ? ` · Hcp ${hole.handicap}` : ''}</span>
          </button>
          <button className="pv-arrow" disabled={hi === course.holes.length - 1} onClick={() => setHi(hi + 1)} aria-label="Next hole">›</button>
        </div>
        <div className="pv-score" title="Score to par">
          <b className={rs.toPar > 0 ? 'over' : rs.toPar < 0 ? 'under' : ''}>{rs.holesPlayed ? toParFmt(rs.toPar) : 'E'}</b>
          <span>{rs.holesPlayed ? `thru ${rs.holesPlayed}` : 'start'}</span>
          {(rs.trackedHoles > 0 || sgList.length > 0) && <em className={roundSg >= 0 ? 'pos' : 'neg'}>SG {sgFmt(roundSg)}</em>}
        </div>
      </header>

      {/* left tool rail */}
      <nav className="pv-rail" aria-label="Map tools">
        <button className={`rail-btn ${settings.weatherAdj ? 'on' : ''}`} onClick={() => onSettings({ ...settings, weatherAdj: !settings.weatherAdj })} title="Use wind and temperature in plays-like">
          {wx ? <><span className="wind-arrow" style={{ transform: `rotate(${windRel}deg)` }}>↑</span><small>{Math.round(wx.windMph)}</small></> : <><span>≋</span><small>{wxErr ? 'n/a' : '…'}</small></>}
        </button>
        <button className={`rail-btn ${settings.elevation ? 'on' : ''}`} onClick={() => onSettings({ ...settings, elevation: !settings.elevation })} title="Use elevation in plays-like">
          <span>⛰</span><small>{settings.elevation ? (elev ? `${plPin.dropFt >= 0 ? '+' : ''}${Math.round(plPin.dropFt)}′` : elevErr ? 'n/a' : '…') : 'off'}</small>
        </button>
        <button className={`rail-btn ${sgMode !== 'off' ? 'on' : ''}`} onClick={() => setSgMode(sgMode === 'off' ? 'aim' : 'off')} title="Strokes-gained map"><span>◐</span><small>SG</small></button>
        <button className={`rail-btn ${greenView ? 'on' : ''}`} onClick={() => setGreenView(!greenView)} title="Green close-up"><span>⛳</span><small>green</small></button>
        <button className={`rail-btn ${gps ? 'on' : ''}`} onClick={() => setGps(!gps)} title="Follow my GPS position"><span>◎</span><small>GPS</small></button>
      </nav>
      {(hint || gpsErr) && <div className="hint">{gpsErr ? `GPS: ${gpsErr}` : hint}</div>}

      {greenView && (() => {
        const z = pinZone(hs.shots[hs.shots.length - 1]?.pos ?? hole.tee, pin, hole.greenPoly);
        const ft = Math.round(distYd(ball, pin) * 3);
        return (
          <aside className="gv-panel" aria-label="Green details">
            <span>to pin</span><b className="big">{ft} ft</b>
            <span>pin</span><b style={{ textTransform: 'capitalize' }}>{z.depth === 'middle' && z.side === 'center' ? 'Center' : `${z.depth} ${z.side}`}</b>
            {hole.greenPoly && <><span>{Math.round(z.onYd)} on · {Math.round(z.deep)} deep</span><span>{Math.round(z.leftYd)} L · {Math.round(z.rightYd)} R (yd)</span></>}
            <span className="tour">tour avg {expectedAt('green', ft / 3).toFixed(2)} putts</span>
          </aside>
        );
      })()}

      {/* distances */}
      <aside className="pv-dist" hidden={greenView} aria-label="Distances to the green">
        {lie === 'green' ? (
          <div className="d-c"><b>{Math.round(distYd(ball, pin) * 3)}</b><span>ft to pin</span></div>
        ) : (<>
          <div className="d-fb"><span>Back</span><b>{fmtDist(fb.back, u)}</b></div>
          <div className="d-c"><b>{fmtDist(fb.center, u)}</b><span>{adjusted ? <>plays <em>{fmtDist(plPin.total, u)}</em></> : `${u} to pin`}</span></div>
          <div className="d-fb"><span>Front</span><b>{fb.front > 0 ? fmtDist(fb.front, u) : '–'}</b></div>
        </>)}
        {adjusted && lie !== 'green' && (
          <div className="d-pl">{settings.elevation && elev && <span>elev {plPin.elev >= 0 ? '+' : ''}{plPin.elev.toFixed(0)}</span>}{settings.weatherAdj && wx && <span>wind {plPin.wind >= 0 ? '+' : ''}{plPin.wind.toFixed(0)}</span>}{settings.weatherAdj && wx && Math.abs(plPin.temp) >= 1 && <span>temp {plPin.temp >= 0 ? '+' : ''}{plPin.temp.toFixed(0)}</span>}</div>
        )}
      </aside>

      {/* round menu */}
      {panel === 'menu' && (
        <div className="pv-modal" onClick={() => setPanel(null)}>
          <div className="pv-menu" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Round menu">
            <h2>{round.courseName}</h2>
            <p className="mute small">{rs.holesPlayed} of {course.holes.length} holes scored{rs.holesPlayed ? ` · ${rs.score} (${toParFmt(rs.toPar)})` : ''}</p>
            <button className="menu-row primary" onClick={() => {
              const open = course.holes.length - rs.holesPlayed;
              if (!open || confirm(`${open} hole${open > 1 ? 's have' : ' has'} no score. Finish the round anyway?`)) onFinish();
            }}><b>End round</b><span>Save it and see your round analytics</span></button>
            <button className="menu-row" onClick={onExit}><b>Pause round</b><span>Leave the course screen; resume any time</span></button>
            <button className="menu-row" onClick={() => setPanel('img')}><b>Map imagery</b><span>{imageryLabel(imagery)}</span></button>
            <button className="menu-row" onClick={() => { setTapMode(tapMode === 'ball' ? 'target' : 'ball'); setPanel(null); }}><b>Map tap moves: {tapMode === 'ball' ? 'ball' : 'target'}</b><span>Switch to {tapMode === 'ball' ? 'target' : 'ball'}</span></button>
            <label className="menu-row check"><input type="checkbox" checked={settings.showHazards} onChange={(e) => onSettings({ ...settings, showHazards: e.target.checked })} /><b>Show fairway, bunker and water outlines</b></label>
            <button className="menu-row danger" onClick={() => { if (confirm('Delete this round? Its scores and shots cannot be recovered.')) onDelete(); }}><b>Delete round</b><span>Discard it completely</span></button>
            <button className="btn" onClick={() => setPanel(null)}>Close</button>
          </div>
        </div>
      )}

      {/* bottom dock */}
      <section className={`pv-dock ${panel && panel !== 'menu' ? 'open' : ''}`}>
        <button className="dock-grip" onClick={() => setPanel(panel && panel !== 'menu' ? null : 'shots')} aria-label={panel ? 'Collapse' : 'Show shots, putting and scorecard'}><i /></button>
        {sgMode !== 'off' && !greenView && (
          <div className="dock-sg" aria-label="Strokes-gained map">
            <div className="dock-sg-top">
              <div className="seg">{(['aim', 'land'] as const).map((m) => <button key={m} className={sgMode === m ? 'on' : ''} onClick={() => setSgMode(m)}>{m === 'aim' ? 'Aim' : 'Landing'}</button>)}</div>
              <div className="dock-sg-key"><span>worse</span><i /><span>better</span></div>
              <button className="dock-sg-x" onClick={() => setSgMode('off')} aria-label="Hide SG map">✕</button>
            </div>
            {!sgMap ? <p>On the green: use the green view.</p> : (<>
              {sgMode === 'aim' ? (
                <p>Aim at target <b className={sgMap.aimAt!(target) >= 0 ? 'pos' : 'neg'}>{sgFmt(sgMap.aimAt!(target))}</b>
                  {sgMap.best && <> · ★ best <b className={sgMap.best.sg >= 0 ? 'pos' : 'neg'}>{sgFmt(sgMap.best.sg)}</b> at {Math.round(distYd(ball, sgMap.best.at))} yd</>}
                  <span className="mute"> · {tPat.club} ±{Math.round(tPat.side)} yd{Math.abs(tPat.biasSide) >= 1 ? `, misses ${Math.round(Math.abs(tPat.biasSide))} ${tPat.biasSide > 0 ? 'R' : 'L'}` : ''} ({tPat.source === 'club' ? `${tPat.n} shots` : tPat.source === 'all' ? 'all-club pattern' : 'generic'})</span></p>
              ) : <p className="mute">Value of the ball finishing in each spot, vs Tour, from where you are.</p>}
              {!sgMap.hasFairway && <p className="warn-line">No fairway outline for this hole, so fairway and rough look the same here.</p>}
            </>)}
          </div>
        )}
        <div className="dock-status">
          {live && lastShot ? (
            <span>Shot {hs.shots.length} · {lastShot.club}{lastShot.penalty ? ' +pen' : ''} → {live.endDesc} <b className={live.sg >= 0 ? 'pos' : 'neg'}>{sgFmt(live.sg)}</b></span>
          ) : hs.holed ? <span>Hole complete</span> : <span>{hs.shots.length ? `Shot ${hs.shots.length + 1} · ${lie}` : `Tee shot · par ${hole.par}`} · tour avg {expHere.toFixed(2)}</span>}
          <span className="dock-strokes">{hs.holed ? 'Score' : 'Strokes'} <b>{strokes}</b>{sgList.length > 0 && <em className={holeSgTotal >= 0 ? 'pos' : 'neg'}> {sgFmt(holeSgTotal)}</em>}</span>
        </div>

        {hs.holed ? (
          <div className="dock-actions">
            <button className="btn" onClick={() => setPanel('shots')}>Edit hole</button>
            {hi < course.holes.length - 1
              ? <button className="btn primary dock-main" onClick={() => setHi(hi + 1)}>Next hole ›</button>
              : <button className="btn primary dock-main" onClick={() => setPanel('menu')}>End round</button>}
          </div>
        ) : hs.putts != null || lie === 'green' ? (
          <div className="dock-actions col">
            <PuttEntry compact hs={hs} firstFt={puttFirstFt} onPatch={(p) => setHole({ ...p, ...(hs.greenPos ? {} : { greenPos: ball }) })} onHoled={holeOutWith} />
            {!hs.puttLog?.length && <button className="pe-more" onClick={() => setPanel('putt')}>Or just enter the number of putts</button>}
          </div>
        ) : (
          <div className="dock-actions">
            <button className={`dock-pick ${panel === 'club' ? 'on' : ''}`} onClick={() => setPanel(panel === 'club' ? null : 'club')}><small>Club</small><b>{club}</b></button>
            <button className={`dock-pick ${panel === 'lie' ? 'on' : ''}`} onClick={() => setPanel(panel === 'lie' ? null : 'lie')}><small>Lie</small><b>{lie}</b></button>
            <button className="btn primary dock-main" onClick={hit}>Hit shot</button>
            <button className={`dock-more ${onGreen ? 'hot' : ''}`} disabled={!hs.shots.length} onClick={goGreen} title="Ball is on the green">On<br />green</button>
          </div>
        )}

        {panel === 'club' && <div className="pick-row dock-pickrow">{bag.map((c) => <button key={c} className={`pill ${club === c ? 'sel' : ''} ${c === suggested ? 'sug' : ''}`} onClick={() => { setClubOverride(c); setPanel(null); }}>{c}</button>)}</div>}
        {panel === 'lie' && <div className="pick-row dock-pickrow">{LIES.map((l) => <button key={l} className={`pill lie ${lie === l ? 'sel' : ''}`} onClick={() => { setLieOverride(l); setPanel(null); }}>{l}</button>)}</div>}

        {(panel === 'shots' || panel === 'putt' || panel === 'card' || panel === 'pen') && (
          <nav className="sheet-tabs">
            <button className={panel === 'shots' ? 'on' : ''} onClick={() => setPanel('shots')}>Shots</button>
            <button className={panel === 'putt' ? 'on' : ''} onClick={() => setPanel('putt')}>Putting</button>
            <button className={panel === 'pen' ? 'on' : ''} onClick={() => setPanel('pen')} disabled={!hs.shots.length}>Penalty</button>
            <button className={panel === 'card' ? 'on' : ''} onClick={() => setPanel('card')}>Scorecard</button>
          </nav>
        )}

        {panel === 'shots' && (
          <div className="sheet-body">
            {!hs.holed && hs.shots.length > 0 && <div className="act-row"><button className="btn sm" onClick={() => holeOut(true)}>Holed from off the green</button></div>}
            {hs.shots.length === 0 ? (
              <div className="quick">
                <span>Not tracking shots? Quick score:</span>
                <button className="btn sm" onClick={() => setHole({ manualScore: Math.max(1, (hs.manualScore ?? hole.par) - 1) })}>−</button>
                <b className={hs.manualScore == null ? 'mute' : ''}>{hs.manualScore ?? hole.par}</b>
                <button className="btn sm" onClick={() => setHole({ manualScore: (hs.manualScore ?? hole.par) + 1 })}>+</button>
                {hs.manualScore != null && <button className="btn sm" onClick={() => { if (hi < course.holes.length - 1) setHi(hi + 1); }}>Next ›</button>}
              </div>
            ) : (
              <ol className="shot-list">
                {hs.shots.map((s, i) => {
                  const sg = sgByShot.get(i);
                  return (
                    <li key={s.id} onClick={() => setEditShot(editShot === s.id ? null : s.id)}>
                      <span className="n">{i + 1}</span>
                      <span className="c">{s.club}</span>
                      <span className="l">{s.lie} · {fmtDist(distYd(s.pos, pin), u)}{u}</span>
                      {s.penalty && <span className="pen">+1 {PENALTY_INFO[s.penalty].label}</span>}
                      <span className={`sg ${sg ? (sg.sg >= 0 ? 'pos' : 'neg') : ''} ${sg?.provisional ? 'prov' : ''}`} title={sg?.provisional ? 'Live: based on where the ball is now' : sg ? `${sg.endDesc}` : 'Place the ball to score this shot'}>{sg ? sgFmt(sg.sg) : '…'}</span>
                      {editShot === s.id && (
                        <div className="shot-edit" onClick={(e) => e.stopPropagation()}>
                          <select value={s.club} onChange={(e) => updateShot(s.id, { club: e.target.value as Club })}>{(bag.includes(s.club) ? bag : [s.club, ...bag]).map((c) => <option key={c}>{c}</option>)}</select>
                          <select value={s.lie} onChange={(e) => updateShot(s.id, { lie: e.target.value as Lie })}>{LIES.map((c) => <option key={c}>{c}</option>)}</select>
                          <select value={s.penalty ?? ''} onChange={(e) => updateShot(s.id, { penalty: (e.target.value || undefined) as Penalty | undefined })}>
                            <option value="">no penalty</option>{(Object.keys(PENALTY_INFO) as Penalty[]).map((p) => <option key={p} value={p}>{PENALTY_INFO[p].label}</option>)}
                          </select>
                          <button className="btn sm danger" onClick={() => deleteShot(s.id)}>Delete</button>
                        </div>
                      )}
                    </li>
                  );
                })}
                {(hs.putts ?? 0) > 0 && (
                  <li><span className="n">⛳</span><span className="c">Putts</span><span className="l">{hs.putts} · 1st {hs.firstPuttFt ?? '?'} ft</span>
                    <span className={`sg ${(sgByShot.get(-1)?.sg ?? 0) >= 0 ? 'pos' : 'neg'}`}>{sgByShot.get(-1) ? sgFmt(sgByShot.get(-1)!.sg) : ''}</span></li>
                )}
              </ol>
            )}
            {sgList.length > 0 && (
              <div className="hole-sg">
                <span>This hole <b className={holeSgTotal >= 0 ? 'pos' : 'neg'}>{sgFmt(holeSgTotal)}</b></span>
                {holeSgCat.filter((x) => x.n).map(({ c, v }) => (
                  <span key={c}>{SG_LABEL[c]} <b className={v >= 0 ? 'pos' : 'neg'}>{sgFmt(v)}</b></span>
                ))}
              </div>
            )}
          </div>
        )}

        {panel === 'pen' && (
          <div className="sheet-body">
            <p className="mute">Penalty on shot {hs.shots.length} ({hs.shots[hs.shots.length - 1]?.club}):</p>
            <div className="act-row wrap">
              {(Object.keys(PENALTY_INFO) as Penalty[]).map((p) => (
                <button key={p} className="btn" onClick={() => addPenalty(p)}>{PENALTY_INFO[p].label}<small>{PENALTY_INFO[p].strokeAndDistance ? 'stroke & distance' : '+1, drop'}</small></button>
              ))}
              <button className="btn" onClick={() => setPanel('shots')}>Cancel</button>
            </div>
          </div>
        )}

        {panel === 'img' && (
          <div className="sheet-body">
            <div className="act-row wrap">
              <button className={`btn ${imagery.kind === 'naip' ? 'accent' : ''}`} onClick={() => setImagery({ kind: 'naip' })}>Summer (USDA NAIP)<small>leaf-on · US only · slow to load</small></button>
              <button className={`btn ${imagery.kind === 'esri' ? 'accent' : ''}`} onClick={() => setImagery({ kind: 'esri' })}>Esri latest<small>global · season varies</small></button>
            </div>
            <div className="act-row"><button className="btn" onClick={runScan} disabled={!!scan && !scan.startsWith('Archive')}>Find summer imagery in Esri archive</button></div>
            {scan && <p className="mute small">{scan}</p>}
            {caps && caps.length > 0 && (
              <div className="cap-list">
                {[...caps].sort((a, b) => Number(b.summer) - Number(a.summer) || b.date.localeCompare(a.date)).map((c) => (
                  <button key={c.date} className={`list-row cap ${imagery.kind === 'wayback' && imagery.date === c.date ? 'sel' : ''}`}
                    onClick={() => setImagery({ kind: 'wayback', release: c.release, date: c.date })}>
                    <span><b>{new Date(c.date + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</b>{c.summer && <span className="tag">summer</span>}</span>
                    <span className="mute small">{c.dateKnown ? `captured · ${c.resM ? `${c.resM} m` : ''} ${c.source ?? ''}` : 'release date (capture date unavailable)'}</span>
                  </button>
                ))}
              </div>
            )}
            <p className="fine">Saved per course. NAIP is flown in the growing season on purpose, so it is the most reliable "summer" view in the US. Archive dates are when the imagery was captured at this green.</p>
          </div>
        )}

        {panel === 'putt' && (
          <div className="sheet-body">
            {!hs.shots.length ? <p className="mute">Record your shots to the green first, or use quick score.</p> : (
              <>
                <h3 className="sub-h">Putt by putt</h3>
                <PuttEntry hs={hs} firstFt={puttFirstFt} onPatch={setHole} onHoled={holeOutWith} />
                <h3 className="sub-h">Or just the count</h3>
                <div className="putt-row">
                  <label>Putts</label>
                  {[1, 2, 3, 4].map((n) => <button key={n} className={`pill big ${hs.putts === n && !hs.puttLog?.length ? 'sel' : ''}`} onClick={() => setHole({ putts: n, puttLog: undefined, firstPuttFt: hs.firstPuttFt ?? puttFirstFt })}>{n}</button>)}
                </div>
                {!hs.puttLog?.length && <div className="putt-row">
                  <label>1st putt</label>
                  <input type="range" min={1} max={90} value={hs.firstPuttFt ?? 20} onChange={(e) => setHole({ firstPuttFt: +e.target.value })} />
                  <b>{hs.firstPuttFt ?? 20} ft</b>
                </div>}
                <div className="act-row">
                  <button className="btn primary" disabled={hs.putts == null || (!!hs.puttLog?.length && hs.puttLog[hs.puttLog.length - 1].leaveFt > 0)} onClick={() => holeOut()}>Hole out · {hs.shots.length + hs.shots.filter((s) => s.penalty).length + (hs.putts ?? 0)}</button>
                </div>
              </>
            )}
          </div>
        )}

        {panel === 'card' && (
          <div className="sheet-body">
            <Scorecard course={course} round={round} current={hi} onPick={(i) => { setHi(i); setPanel(null); }} />
            <div className="act-row">
              <button className="btn primary" onClick={() => setPanel('menu')}>End round…</button>
            </div>
            {wx && <p className="mute small">{weatherLabel(wx.code)}, {Math.round(wx.tempF)}°F, wind {Math.round(wx.windMph)} mph (gusts {Math.round(wx.gustMph)}) from {Math.round(wx.windFromDeg)}°, {wx.humidity}% RH · Open-Meteo</p>}
          </div>
        )}
      </section>
    </div>
  );
}
