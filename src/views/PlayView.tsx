import { useEffect, useMemo, useRef, useState } from 'react';
import HoleMap, { type MapLabel } from '../components/HoleMap';
import Scorecard from '../components/Scorecard';
import type { Club, Course, HoleScore, Lie, LL, Penalty, Round, Settings, Shot } from '../lib/types';
import { CLUBS, PENALTY_INFO } from '../lib/types';
import { bearing, destination, distYd, fmtDist, frontBack, pointInPoly, uid } from '../lib/geo';
import { fetchElevations, fetchWeather, playsLike, weatherLabel } from '../lib/weather';
import { holeSG, holeStats, pinOf, roundStats, SG_LABEL, strokesSoFar } from '../lib/sg';
import { suggestClub, type ClubDist } from '../lib/clubs';

interface Props {
  course: Course;
  round: Round;
  settings: Settings;
  clubDist: Record<Club, ClubDist>;
  onRound: (r: Round) => void;
  onSettings: (s: Settings) => void;
  onExit: () => void;
  onFinish: () => void;
}

const LIES: Lie[] = ['tee', 'fairway', 'rough', 'sand', 'recovery', 'green'];
const mid = (a: LL, b: LL): LL => ({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 });
const sgFmt = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
const toParFmt = (v: number) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`);

export default function PlayView({ course, round, settings, clubDist, onRound, onSettings, onExit, onFinish }: Props) {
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
  const [panel, setPanel] = useState<'shots' | 'putt' | 'card' | 'pen' | null>('shots');
  const [hint, setHint] = useState<string | null>(null);
  const [editShot, setEditShot] = useState<string | null>(null);

  // reset per hole
  useEffect(() => {
    const b = lastBall(round.holes[hi]);
    setBall(b); setTarget(defaultTarget(b)); setLieOverride(null); setClubOverride(null);
    setPanel(round.holes[hi].putts != null && !round.holes[hi].holed ? 'putt' : 'shots'); setHint(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hi]);

  const setHole = (patch: Partial<HoleScore>) => {
    const holes = round.holes.slice(); holes[hi] = { ...hs, ...patch }; onRound({ ...round, holes });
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
    setHole({ putts: hs.putts ?? 2, firstPuttFt: hs.firstPuttFt ?? (ft < 150 ? ft : 20) });
    setPanel('putt');
  };
  const holeOut = (chipIn = false) => {
    setHole(chipIn ? { holed: true, putts: 0, firstPuttFt: null } : { holed: true, putts: hs.putts ?? 0 });
    setHint(null);
    if (hi < course.holes.length - 1) setHi(hi + 1); else setPanel('card');
  };
  const updateShot = (id: string, patch: Partial<Shot>) => setHole({ shots: hs.shots.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const deleteShot = (id: string) => { setHole({ shots: hs.shots.filter((s) => s.id !== id), holed: false }); setEditShot(null); };

  const onTap = (p: LL) => {
    if (tapMode === 'ball') { setBall(p); setTapMode('target'); setHint(null); setTarget(defaultTarget(p)); }
    else setTarget(p);
  };

  // ---------- header numbers ----------
  const rs = roundStats(course, round);
  const sgList = holeSG(hole, hs);
  const hStats = holeStats(hole, hs);
  const sgByShot = new Map(sgList.map((x) => [x.shotIndex, x]));
  const strokes = strokesSoFar(hs);
  const windRel = wx ? (wx.windFromDeg - bearing(hole.tee, hole.green) + 180 + 360) % 360 : 0; // arrow points where wind blows, relative to hole-up

  return (
    <div className="play">
      <HoleMap course={course} hole={hole} ball={ball} target={target} pin={pin} shots={hs.shots} labels={labels}
        showHazards={settings.showHazards} gpsActive={gps}
        onBall={setBall} onTarget={setTarget} onPin={(p) => setHole({ pin: p })} onTap={onTap} />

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
        <button className={`chip ${tapMode === 'ball' ? 'on warn' : ''}`} onClick={() => setTapMode(tapMode === 'ball' ? 'target' : 'ball')}>
          Tap: {tapMode === 'ball' ? 'ball' : 'target'}
        </button>
      </div>
      {(hint || gpsErr) && <div className="hint">{gpsErr ? `GPS: ${gpsErr}` : hint}</div>}

      {/* green yardages */}
      <aside className="fcb">
        <div className="fcb-r"><span>B</span><b>{fmtDist(fb.back, u)}</b></div>
        <div className="fcb-r big"><span>C</span><b>{fmtDist(fb.center, u)}</b></div>
        <div className="fcb-r"><span>F</span><b>{fmtDist(fb.front, u)}</b></div>
        {adjusted && (
          <div className="fcb-pl" title="Plays-like breakdown (rules of thumb)">
            <div>plays <b>{fmtDist(plPin.total, u)}</b></div>
            {settings.elevation && elev && <div>elev {plPin.elev >= 0 ? '+' : ''}{plPin.elev.toFixed(0)}</div>}
            {settings.weatherAdj && wx && <div>wind {plPin.wind >= 0 ? '+' : ''}{plPin.wind.toFixed(0)}</div>}
            {settings.weatherAdj && wx && <div>temp {plPin.temp >= 0 ? '+' : ''}{plPin.temp.toFixed(0)}</div>}
          </div>
        )}
        <div className="fcb-club">to target<br /><b>{suggested}</b></div>
      </aside>

      {/* bottom sheet */}
      <section className="sheet">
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
                  <button className="btn primary" onClick={hit}>Hit {club} from {lie}</button>
                  <button className="btn" disabled={!hs.shots.length} onClick={() => setPanel('pen')}>Penalty</button>
                  <button className={`btn ${onGreen ? 'accent' : ''}`} disabled={!hs.shots.length} onClick={goGreen}>On green</button>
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
                      <span className={`sg ${sg ? (sg.sg >= 0 ? 'pos' : 'neg') : ''}`}>{sg ? sgFmt(sg.sg) : ''}</span>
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
            {hStats.tracked && (
              <div className="hole-sg">
                {(['OTT', 'APP', 'ARG', 'PUTT'] as const).filter((c) => sgList.some((x) => x.cat === c)).map((c) => (
                  <span key={c}>{SG_LABEL[c]} <b className={hStats.sg[c] >= 0 ? 'pos' : 'neg'}>{sgFmt(hStats.sg[c])}</b></span>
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
