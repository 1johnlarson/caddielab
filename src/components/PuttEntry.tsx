import { useState } from 'react';
import type { Break, HoleScore, PuttRec, Slope } from '../lib/types';
import { puttSG, withLog } from '../lib/putting';

const LEAVES = [1, 2, 3, 4, 6, 8, 12, 20];
const sgFmt = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
const dirTxt = (p: PuttRec) => [p.long, p.side].filter(Boolean).join(' ');

/**
 * Putt-by-putt entry: for each putt, its start distance (first from GPS / the green tap, then the last leave),
 * then either Holed or Missed → how far it finished from the hole. Direction, break and slope are optional taps.
 */
export default function PuttEntry({ hs, firstFt, onPatch, onHoled, compact }: {
  hs: HoleScore; firstFt: number; onPatch: (p: Partial<HoleScore>) => void; onHoled: (p: Partial<HoleScore>) => void; compact?: boolean;
}) {
  const log = hs.puttLog ?? [];
  const done = log.length > 0 && log[log.length - 1].leaveFt === 0;
  const cur = log.length ? log[log.length - 1].leaveFt : hs.firstPuttFt ?? firstFt;
  const [brk, setBrk] = useState<Break | undefined>();
  const [slope, setSlope] = useState<Slope | undefined>();
  const [more, setMore] = useState(!compact);
  const last = log[log.length - 1];

  const setCur = (v: number) => {
    const ft = Math.max(1, Math.min(150, Math.round(v)));
    if (!log.length) onPatch({ firstPuttFt: ft });
    else onPatch(withLog(log.map((p, k) => (k === log.length - 1 ? { ...p, leaveFt: ft } : p))));
  };
  const add = (leaveFt: number) => {
    const next = [...log, { ft: cur, leaveFt, ...(brk ? { brk } : {}), ...(slope ? { slope } : {}) }];
    setBrk(undefined); setSlope(undefined);
    if (leaveFt === 0) onHoled(withLog(next)); else onPatch(withLog(next));
  };
  const patchLast = (p: Partial<PuttRec>) => onPatch(withLog(log.map((x, k) => (k === log.length - 1 ? { ...x, ...p } : x))));
  const undo = () => onPatch(log.length > 1 ? withLog(log.slice(0, -1)) : { puttLog: undefined, putts: hs.putts ? Math.max(1, hs.putts) : null, firstPuttFt: log[0]?.ft ?? hs.firstPuttFt });

  return (
    <div className={`pe ${compact ? 'compact' : ''}`}>
      {log.length > 0 && (
        <ol className="pe-log">
          {log.map((p, k) => (
            <li key={k}><b>{k + 1}</b> {p.ft} ft → {p.leaveFt ? `${p.leaveFt} ft${dirTxt(p) ? ' ' + dirTxt(p) : ''}` : 'holed'}
              <em className={puttSG(p) >= 0 ? 'pos' : 'neg'}>{sgFmt(puttSG(p))}</em></li>
          ))}
          <li><button className="pe-undo" onClick={undo} aria-label="Undo last putt">↶ undo</button></li>
        </ol>
      )}
      {!done && (<>
        <div className="pe-cur">
          <span>Putt {log.length + 1}</span>
          <button className="pe-step" onClick={() => setCur(cur - (cur > 10 ? 2 : 1))} aria-label="Shorter">−</button>
          <b>{cur} ft</b>
          <button className="pe-step" onClick={() => setCur(cur + (cur >= 10 ? 2 : 1))} aria-label="Longer">+</button>
          <button className="btn primary pe-holed" onClick={() => add(0)}>Holed</button>
        </div>
        <div className="pe-leave" role="group" aria-label="Missed: finished this far from the hole">
          <small>Missed, left</small>{LEAVES.map((v) => <button key={v} onClick={() => add(v)}>{v}{v === 20 ? '+' : ''}</button>)}<small>ft</small>
        </div>
        {more ? (
          <div className="pe-opts">
            <span className="seg">{(['L', 'S', 'R'] as Break[]).map((b) => <button key={b} className={brk === b ? 'on' : ''} onClick={() => setBrk(brk === b ? undefined : b)}>{b === 'L' ? '↰ breaks L' : b === 'R' ? 'breaks R ↱' : 'straight'}</button>)}</span>
            <span className="seg">{(['up', 'flat', 'down'] as Slope[]).map((s) => <button key={s} className={slope === s ? 'on' : ''} onClick={() => setSlope(slope === s ? undefined : s)}>{s === 'up' ? 'uphill' : s === 'down' ? 'downhill' : 'flat'}</button>)}</span>
          </div>
        ) : <button className="pe-more" onClick={() => setMore(true)}>+ break / slope</button>}
      </>)}
      {last && last.leaveFt > 0 && (
        <div className="pe-dir" role="group" aria-label={`Putt ${log.length} missed`}>
          <small>Putt {log.length} missed</small>
          {(['short', 'long'] as const).map((d) => <button key={d} className={last.long === d ? 'on' : ''} onClick={() => patchLast({ long: last.long === d ? undefined : d })}>{d}</button>)}
          {(['left', 'right'] as const).map((d) => <button key={d} className={last.side === d ? 'on' : ''} onClick={() => patchLast({ side: last.side === d ? undefined : d })}>{d}</button>)}
        </div>
      )}
    </div>
  );
}
