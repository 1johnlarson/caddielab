import { useEffect, useMemo, useRef, useState } from 'react';
import HoleMap, { type MapLabel } from '../components/HoleMap';
import Scorecard from '../components/Scorecard';
import type { Club, Course, HoleScore, Lie, LL, Penalty, Round, Settings, Shot } from '../lib/types';
import { CLUBS, PENALTY_INFO } from '../lib/types';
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
}

const LIES: Lie[] = ['tee', 'fairway', 'rough', 'sand', 'recovery', 'green'];
const mid = (a: LL, b: LL): LL => ({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 });
const sgFmt = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
const toParFmt = (v: number) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`);

export default function PlayView({ course, round, settings, clubDist, patterns, onRound, onSettings, onExit, onFinish }: Props) {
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
  const [panel, setPanel] = useState<'shots' | 'putt' | 'card' | 'pen' | 'img' | null>('shots');
  const [hint, setHint] = useState<string | null>(null);
  const [editShot, setEditShot] = useState<string | null>(null);
  const [greenView, setGreenView] = useState(false);
  const [sgMode, setSgMode] = useState<'off' | 'aim' | 'land'>('off');

  // reset per hole
  useEffect(() => {
    const b = lastBall(round.holes[hi]);
    setBall(b); setTarget(defaultTarget(b)); setLieOverride(null); setClubOverride(null);
    setPanel(round.holes[hi].putts != null && !round.holes[hi].holed ? 'putt' : 'shots'); setHint(null);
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
  const suggested = suggestClub(plA.total, clubDist);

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
    : buildSGMap(course, hole, ball, lie, pin, { mode: sgMode, reachYd: clubDist.Dr.avg + 10, pattern: (d) => patternFor(d, patterns, clubDist) })), // eslint-disable-line react-hooks/exhaustive-deps
  [sgMode, greenView, bKey, lie, pin.lat, pin.lng, hole, course, patterns]);
  const tCarry = distYd(ball, target);
  const tPat = patternFor(tCarry, patterns, clubDist);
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
    setPanel('shots');
  };
  const goGreen = () => {
    const ft = Math.max(1, Math.round(distYd(ball, pin) * 3));
    setHole({ putts: hs.putts ?? 2, firstPuttFt: hs.firstPuttFt ?? (ft < 150 ? ft : 20), greenPos: ball });
    setPanel('putt'); setGreenView(true);
  };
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
    if (greenView && hs.putts != null && !hs.holed) setHole({ greenPos: p, firstPuttFt: Math.max(1, Math.round(distYd(p, pin) * 3)) });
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
      {sgMode !== 'off' && !greenView && (
        <aside className="sgmap-card" aria-label="Strokes gained map">
          <div className="seg">{(['aim', 'land'] as const).map((m) => <button key={m} className={sgMode === m ? 'on' : ''} onClick={() => setSgMode(m)}>{m === 'aim' ? 'Aim' : 'Landing'}</button>)}</div>
          <div className="grad" /><div className="ends"><span>worse</span><span>typical</span><span>better</span></div>
          {!sgMap ? <span>On the green: use the green view.</span> : sgMode === 'aim' ? (<>
            <div>Aim at target: <b className={sgMap.aimAt!(target) >= 0 ? 'pos' : 'neg'}>{sgFmt(sgMap.aimAt!(target))}</b> avg</div>
            <div>Pattern ({tPat.club}): ±{Math.round(tPat.side)} yd side, ±{Math.round(tPat.depth)} long/short{Math.abs(tPat.biasSide) >= 1 ? `, misses ${Math.round(Math.abs(tPat.biasSide))} ${tPat.biasSide > 0 ? 'R' : 'L'}` : ''}{Math.abs(tPat.biasDepth) >= 1 ? `, ${Math.round(Math.abs(tPat.biasDepth))} ${tPat.biasDepth > 0 ? 'long' : 'short'}` : ''} <span className="mute">· {tPat.source === 'club' ? `from ${tPat.n} of your ${tPat.club} shots` : tPat.source === 'all' ? `no ${tPat.club} shots yet: your all-club pattern` : 'generic until you track shots'}</span></div>
            {sgMap.best && <div>★ Best aim: <b className={sgMap.best.sg >= 0 ? 'pos' : 'neg'}>{sgFmt(sgMap.best.sg)}</b> avg · {Math.round(distYd(ball, sgMap.best.at))} {u === 'm' ? 'yd' : 'yd'} out</div>}
            <details><summary>How to read this</summary><div className="fine">Colours: ±0.3 strokes vs a typical spot in reach (full blue = 0.3 better). Numbers are SG vs Tour, averaged over your miss pattern (rings round the target: inner holds ~40% of shots, outer ~86%). Your pattern is blended with a generic one until you have ~30 shots with a club. Drag the target to compare.</div></details>
          </>) : <details><summary>How to read this</summary><div className="fine">What a ball finishing in each spot gains vs Tour, from where you are. Rough, trees and water come from the course outlines.</div></details>}
        </aside>
      )}

      {/* top bar */}
      <header className="play-top">
        <button className="icon-btn" onClick={onExit} aria-label="Exit">‹</button>
        <button className="icon-btn" disabled={hi === 0} onClick={() => setHi(hi - 1)} aria-label="Previous hole">◀</button>
        <div className="hole-id">
          <div className="hole-num">Hole {hole.number}</div>
          <div className="hole-meta">Par {hole.par} · {fmtDist(distYd(hole.tee, hole.green), u)} {u}{hole.handicap ? ` · HCP ${hole.handicap}` : ''}</div>
        </div>
        <button className="icon-btn" disabled={hi === course.holes.length - 1} onClick={() => setHi(hi + 1)} aria-label="Next hole">▶</button>
        <div className="topar" title="Score to par">
          <div className="topar-v">{rs.holesPlayed ? toParFmt(rs.toPar) : '–'}</div>
          <div className="topar-l">thru {rs.holesPlayed}</div>
          {(rs.trackedHoles > 0 || sgList.length > 0) && <div className={`topar-sg ${roundSg >= 0 ? 'pos' : 'neg'}`}>SG {sgFmt(roundSg)}</div>}
        </div>
      </header>

      {/* weather + toggles */}
      <div className="chips-row">
        <button className={`chip ${settings.weatherAdj ? 'on' : ''}`} onClick={() => onSettings({ ...settings, weatherAdj: !settings.weatherAdj })} title="Apply wind & temperature to plays-like">
          {wx ? <><span className="wind-arrow" style={{ transform: `rotate(${windRel}deg)` }}>↑</span> {Math.round(wx.windMph)} mph · {Math.round(wx.tempF)}°F</> : wxErr ? 'Weather n/a' : 'Weather…'}
        </button>
        <button className={`chip ${settings.elevation ? 'on' : ''}`} onClick={() => onSettings({ ...settings, elevation: !settings.elevation })}>
          ⛰ Elev {settings.elevation ? (elev ? `${plPin.dropFt >= 0 ? '+' : ''}${Math.round(plPin.dropFt)} ft` : elevErr ? 'n/a' : '…') : 'off'}
        </button>
        <button className={`chip ${gps ? 'on' : ''}`} onClick={() => setGps(!gps)}>◎ GPS {gps ? 'on' : 'off'}</button>
        <button className={`chip ${panel === 'img' ? 'on' : ''}`} onClick={() => setPanel(panel === 'img' ? 'shots' : 'img')}>🛰 {imageryLabel(imagery)}</button>
        <button className={`chip ${sgMode !== 'off' ? 'on' : ''}`} onClick={() => setSgMode(sgMode === 'off' ? 'aim' : 'off')}>◐ SG map</button>
        <button className={`chip ${greenView ? 'on' : ''}`} onClick={() => setGreenView(!greenView)}>⛳ Green{greenView ? ' · back to hole' : ''}</button>
        <button className={`chip ${tapMode === 'ball' ? 'on warn' : ''}`} onClick={() => setTapMode(tapMode === 'ball' ? 'target' : 'ball')}>
          Tap: {tapMode === 'ball' ? 'ball' : 'target'}
        </button>
      </div>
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
      {/* green yardages */}
      <aside className="fcb" hidden={greenView}>
        {lie === 'green' ? (
          <div className="fcb-r big"><span>to pin</span><b>{Math.round(distYd(ball, pin) * 3)}<small> ft</small></b></div>
        ) : (<>
          <div className="fcb-r"><span>B</span><b>{fmtDist(fb.back, u)}</b></div>
          <div className="fcb-r big"><span>C</span><b>{fmtDist(fb.center, u)}</b></div>
          <div className="fcb-r"><span>F</span><b>{fb.front > 0 ? fmtDist(fb.front, u) : '–'}</b></div>
        </>)}
        {adjusted && (
          <div className="fcb-pl" title="Plays-like breakdown (rules of thumb)">
            <div>plays <b>{fmtDist(plPin.total, u)}</b></div>
            {settings.elevation && elev && <div>elev {plPin.elev >= 0 ? '+' : ''}{plPin.elev.toFixed(0)}</div>}
            {settings.weatherAdj && wx && <div>wind {plPin.wind >= 0 ? '+' : ''}{plPin.wind.toFixed(0)}</div>}
            {settings.weatherAdj && wx && <div>temp {plPin.temp >= 0 ? '+' : ''}{plPin.temp.toFixed(0)}</div>}
          </div>
        )}
        <div className="fcb-club">{lie === 'green' ? <>on green<br /><b>putt</b></> : <>to target<br /><b>{suggested}</b></>}</div>
        <div className="fcb-club" title="Tour players average this many strokes to hole out from the ball's spot and lie">tour avg<br /><b>{expHere.toFixed(2)}</b></div>
      </aside>

      {/* bottom sheet */}
      <section className="sheet">
        {live && lastShot && (
          <div className={`live-sg ${live.sg >= 0 ? 'pos' : 'neg'}`}>
            <div><span className="mute">Shot {hs.shots.length} · {lastShot.club}{lastShot.penalty ? ' + penalty' : ''} → {live.endDesc}</span></div>
            <b>{sgFmt(live.sg)}</b><span className="mute small">SG live</span>
          </div>
        )}

        <nav className="sheet-tabs">
          <button className={panel === 'shots' ? 'on' : ''} onClick={() => setPanel('shots')}>Shots ({strokes})</button>
          <button className={panel === 'putt' ? 'on' : ''} onClick={() => setPanel('putt')}>Putting</button>
          <button className={panel === 'card' ? 'on' : ''} onClick={() => setPanel(panel === 'card' ? 'shots' : 'card')}>Scorecard</button>
          <button className="collapse" onClick={() => setPanel(panel ? null : 'shots')}>{panel ? '▾' : '▴'}</button>
        </nav>

        {panel === 'shots' && (
          <div className="sheet-body">
            {!hs.holed && (
              <>
                <div className="pick-row">
                  {CLUBS.map((c) => (
                    <button key={c} className={`pill ${club === c ? 'sel' : ''} ${c === suggested ? 'sug' : ''}`} onClick={() => setClubOverride(c)}>{c}</button>
                  ))}
                </div>
                <div className="pick-row">
                  {LIES.map((l) => (
                    <button key={l} className={`pill lie ${lie === l ? 'sel' : ''}`} onClick={() => setLieOverride(l)}>{l}</button>
                  ))}
                </div>
                <div className="act-row">
                  <button className={`btn ${lie === 'green' ? '' : 'primary'}`} onClick={hit}>Hit {club} from {lie}</button>
                  <button className="btn" disabled={!hs.shots.length} onClick={() => setPanel('pen')}>Penalty</button>
                  <button className={`btn ${lie === 'green' ? 'primary' : onGreen ? 'accent' : ''}`} disabled={!hs.shots.length} onClick={goGreen}>{lie === 'green' ? 'Putt out' : 'On green'}</button>
                  <button className="btn" disabled={!hs.shots.length} onClick={() => holeOut(true)} title="Holed from off the green">Holed</button>
                </div>
              </>
            )}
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
                          <select value={s.club} onChange={(e) => updateShot(s.id, { club: e.target.value as Club })}>{CLUBS.map((c) => <option key={c}>{c}</option>)}</select>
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
                <div className="putt-row">
                  <label>Putts</label>
                  {[1, 2, 3, 4].map((n) => <button key={n} className={`pill big ${hs.putts === n ? 'sel' : ''}`} onClick={() => setHole({ putts: n })}>{n}</button>)}
                </div>
                <div className="putt-row">
                  <label>1st putt</label>
                  <input type="range" min={1} max={90} value={hs.firstPuttFt ?? 20} onChange={(e) => setHole({ firstPuttFt: +e.target.value })} />
                  <b>{hs.firstPuttFt ?? 20} ft</b>
                </div>
                <div className="act-row">
                  <button className="btn primary" disabled={hs.putts == null} onClick={() => holeOut()}>Hole out · {hs.shots.length + hs.shots.filter((s) => s.penalty).length + (hs.putts ?? 0)}</button>
                </div>
              </>
            )}
          </div>
        )}

        {panel === 'card' && (
          <div className="sheet-body">
            <Scorecard course={course} round={round} current={hi} onPick={(i) => { setHi(i); setPanel('shots'); }} />
            <div className="act-row">
              <button className="btn primary" onClick={onFinish}>Finish round &amp; view analytics</button>
            </div>
            {wx && <p className="mute small">{weatherLabel(wx.code)}, {Math.round(wx.tempF)}°F, wind {Math.round(wx.windMph)} mph (gusts {Math.round(wx.gustMph)}) from {Math.round(wx.windFromDeg)}°, {wx.humidity}% RH · Open-Meteo</p>}
          </div>
        )}
      </section>
    </div>
  );
}
