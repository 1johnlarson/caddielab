import { useState, type ReactNode } from 'react';

/* Dark-surface palette (validated reference instance, dark column). */
export const C = { pos: '#338ced', neg: '#eb6263', s: ['#338ced', '#e76624', '#00a888', '#d28e05'], grid: '#333', axis: '#9c9c9c' };

function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; html: ReactNode } | null>(null);
  const el = tip && <div className="tip" style={{ left: tip.x, top: tip.y }}>{tip.html}</div>;
  const at = (e: React.MouseEvent, html: ReactNode) => {
    const r = (e.currentTarget as Element).closest('.chart')!.getBoundingClientRect();
    setTip({ x: e.clientX - r.left + 12, y: e.clientY - r.top - 10, html });
  };
  return { el, at, clear: () => setTip(null) };
}

const f2 = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);

/** Horizontal diverging bars around zero (e.g. SG by category). */
export function DivergingBars({ rows }: { rows: { label: string; value: number; sub?: string }[] }) {
  const t = useTip();
  const W = 340, rowH = 34, lw = 104, vw = 52, H = rows.length * rowH + 8;
  const max = Math.max(0.5, ...rows.map((r) => Math.abs(r.value)));
  const plotW = W - lw - vw, zero = lw + plotW / 2, sc = (plotW / 2 - 4) / max;
  return (
    <div className="chart" onMouseLeave={t.clear}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Diverging bar chart">
        <line x1={zero} x2={zero} y1={0} y2={H} stroke={C.axis} strokeWidth={1} />
        {rows.map((r, i) => {
          const y = 4 + i * rowH, w = Math.abs(r.value) * sc, x = r.value >= 0 ? zero + 1 : zero - 1 - w;
          return (
            <g key={r.label} onMouseMove={(e) => t.at(e, <><b>{r.label}</b><br />{f2(r.value)} strokes{r.sub ? <><br />{r.sub}</> : null}</>)}>
              <rect x={0} y={y} width={W} height={rowH} fill="transparent" />
              <text x={0} y={y + rowH / 2 + 4} className="ct-label">{r.label}</text>
              <rect x={x} y={y + 8} width={Math.max(w, 1)} height={rowH - 16} rx={4} fill={r.value >= 0 ? C.pos : C.neg} />
              <text x={W} y={y + rowH / 2 + 4} textAnchor="end" className="ct-val">{f2(r.value)}</text>
            </g>
          );
        })}
      </svg>
      {t.el}
    </div>
  );
}

/** Vertical diverging columns (e.g. SG per hole). */
export function DivergingColumns({ cols, unit = 'strokes' }: { cols: { label: string; value: number | null; sub?: string }[]; unit?: string }) {
  const t = useTip();
  const W = 360, H = 150, pad = 18, bw = (W - 30) / cols.length;
  const max = Math.max(0.5, ...cols.map((c) => Math.abs(c.value ?? 0)));
  const mid = (H - pad) / 2, sc = (mid - 6) / max;
  return (
    <div className="chart" onMouseLeave={t.clear}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Column chart">
        <text x={0} y={10} className="ct-axis">+{max.toFixed(1)}</text>
        <text x={0} y={H - pad} className="ct-axis">−{max.toFixed(1)}</text>
        <line x1={28} x2={W} y1={mid} y2={mid} stroke={C.axis} />
        {cols.map((c, i) => {
          const x = 30 + i * bw, v = c.value ?? 0, h = Math.abs(v) * sc;
          return (
            <g key={i} onMouseMove={(e) => t.at(e, <><b>{c.label}</b><br />{c.value == null ? 'not tracked' : `${f2(v)} ${unit}`}{c.sub ? <><br />{c.sub}</> : null}</>)}>
              <rect x={x} y={0} width={bw} height={H} fill="transparent" />
              {c.value != null && <rect x={x + 1} y={v >= 0 ? mid - h : mid} width={bw - 2} height={Math.max(h, 1)} rx={3} fill={v >= 0 ? C.pos : C.neg} />}
              <text x={x + bw / 2} y={H - 4} textAnchor="middle" className="ct-axis">{c.label}</text>
            </g>
          );
        })}
      </svg>
      {t.el}
    </div>
  );
}

/** Multi-series line chart with crosshair tooltip; one shared y axis. */
export function LineChart({ xs, series, yFmt = (v: number) => v.toFixed(1) }: {
  xs: string[]; series: { name: string; values: (number | null)[] }[]; yFmt?: (v: number) => string;
}) {
  const [hov, setHov] = useState<number | null>(null);
  const W = 360, H = 170, L = 34, R = 70, T = 8, B = 20;
  const all = series.flatMap((s) => s.values.filter((v): v is number => v != null));
  const lo = Math.min(0, ...all), hi = Math.max(0, ...all), span = hi - lo || 1;
  const X = (i: number) => L + (xs.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (xs.length - 1));
  const Y = (v: number) => T + ((hi - v) / span) * (H - T - B);
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    let best = 0; xs.forEach((_, i) => { if (Math.abs(X(i) - x) < Math.abs(X(best) - x)) best = i; });
    setHov(best);
  };
  // direct end-labels, nudged apart
  const ends = series.map((s, k) => {
    let last = s.values.length - 1; while (last >= 0 && s.values[last] == null) last--;
    return { k, y: last >= 0 ? Y(s.values[last]!) : null };
  }).filter((e) => e.y != null).sort((a, b) => a.y! - b.y!);
  for (let i = 1; i < ends.length; i++) if (ends[i].y! - ends[i - 1].y! < 12) ends[i].y = ends[i - 1].y! + 12;
  return (
    <div className="chart" onMouseLeave={() => setHov(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" onMouseMove={pick} role="img" aria-label="Line chart">
        {[hi, (hi + lo) / 2, lo].map((v, i) => (
          <g key={i}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke={C.grid} /><text x={L - 4} y={Y(v) + 3} textAnchor="end" className="ct-axis">{yFmt(v)}</text></g>
        ))}
        {lo < 0 && hi > 0 && <line x1={L} x2={W - R} y1={Y(0)} y2={Y(0)} stroke={C.axis} />}
        {series.map((s, k) => {
          const d = s.values.map((v, i) => (v == null ? '' : `${X(i)},${Y(v)}`)).filter(Boolean).join(' L');
          return <g key={s.name}>
            {d && <path d={`M${d}`} fill="none" stroke={C.s[k]} strokeWidth={2} strokeLinejoin="round" />}
            {s.values.map((v, i) => v != null && <circle key={i} cx={X(i)} cy={Y(v)} r={hov === i ? 4.5 : 3} fill={C.s[k]} stroke="#191919" strokeWidth={2} />)}
          </g>;
        })}
        {ends.map((e) => <text key={e.k} x={W - R + 6} y={e.y! + 3} className="ct-label" fill={C.axis}>{series[e.k].name}</text>)}
        {xs.map((x, i) => (xs.length <= 8 || i % Math.ceil(xs.length / 8) === 0) && <text key={i} x={X(i)} y={H - 4} textAnchor="middle" className="ct-axis">{x}</text>)}
        {hov != null && <line x1={X(hov)} x2={X(hov)} y1={T} y2={H - B} stroke={C.axis} strokeDasharray="3 3" />}
      </svg>
      {hov != null && (
        <div className="tip" style={{ left: `${(X(hov) / W) * 100}%`, top: 0 }}>
          <b>{xs[hov]}</b>
          {series.map((s, k) => <div key={s.name}><i className="sw" style={{ background: C.s[k] }} />{s.name}: {s.values[hov] == null ? '–' : yFmt(s.values[hov]!)}</div>)}
        </div>
      )}
      <div className="legend">{series.map((s, k) => <span key={s.name}><i className="sw" style={{ background: C.s[k] }} />{s.name}</span>)}</div>
    </div>
  );
}

/** Single-series horizontal bars (e.g. club distances). */
export function HBars({ rows, unit }: { rows: { label: string; value: number; sub?: string; faded?: boolean }[]; unit: string }) {
  const t = useTip();
  const W = 340, rowH = 22, lw = 36, vw = 44, H = rows.length * rowH;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="chart" onMouseLeave={t.clear}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Bar chart">
        {rows.map((r, i) => {
          const y = i * rowH, w = (r.value / max) * (W - lw - vw);
          return (
            <g key={r.label} onMouseMove={(e) => t.at(e, <><b>{r.label}</b><br />{Math.round(r.value)} {unit}{r.sub ? <><br />{r.sub}</> : null}</>)}>
              <rect x={0} y={y} width={W} height={rowH} fill="transparent" />
              <text x={0} y={y + 15} className="ct-label">{r.label}</text>
              <rect x={lw} y={y + 4} width={w} height={rowH - 8} rx={4} fill={C.pos} opacity={r.faded ? 0.35 : 1} />
              <text x={lw + w + 6} y={y + 15} className="ct-val">{Math.round(r.value)}</text>
            </g>
          );
        })}
      </svg>
      {t.el}
    </div>
  );
}

export function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return <div className="tile"><div className="tile-l">{label}</div><div className="tile-v">{value}</div>{sub != null && <div className="tile-s">{sub}</div>}</div>;
}

/**
 * Shot dispersion: x = left/right of the aim line, y = distance (or long/short of the pin).
 * Dot colour = strokes gained (blue gained, red lost, grey about even); the ellipse is ±1 SD.
 */
export function Scatter({ pts, xLabel = '← Left   Right →', yLabel, yZero = false }: {
  pts: { along: number; lateral: number; sg: number; label: string }[]; xLabel?: string; yLabel: string; yZero?: boolean;
}) {
  const t = useTip();
  if (!pts.length) return <p className="mute small">No shots with a finish position yet.</p>;
  const W = 340, H = 260, P = 28;
  const xs = pts.map((p) => p.lateral), ys = pts.map((p) => p.along);
  const xm = Math.max(10, ...xs.map(Math.abs)) * 1.1;
  const ylo = Math.min(...ys, yZero ? -10 : Infinity), yhi = Math.max(...ys, yZero ? 10 : -Infinity);
  const pad = (yhi - ylo) * 0.1 || 10;
  const [y0, y1] = [ylo - pad, yhi + pad];
  const X = (v: number) => P + ((v + xm) / (2 * xm)) * (W - 2 * P);
  const Y = (v: number) => H - P - ((v - y0) / (y1 - y0)) * (H - 2 * P);
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const sdv = (a: number[]) => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1)); };
  const col = (sg: number) => (sg > 0.05 ? C.pos : sg < -0.05 ? C.neg : '#8a8a8a');
  return (
    <div className="chart" onMouseLeave={t.clear}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Shot dispersion">
        <line x1={X(0)} x2={X(0)} y1={P / 2} y2={H - P} stroke={C.grid} strokeDasharray="4 4" />
        {yZero && <line x1={P} x2={W - P} y1={Y(0)} y2={Y(0)} stroke={C.grid} strokeDasharray="4 4" />}
        {pts.length >= 3 && <ellipse cx={X(mean(xs))} cy={Y(mean(ys))} rx={(sdv(xs) / (2 * xm)) * (W - 2 * P)} ry={(sdv(ys) / (y1 - y0)) * (H - 2 * P)} fill="#ffffff10" stroke="#ffffff55" />}
        {pts.map((p, i) => (
          <circle key={i} cx={X(p.lateral)} cy={Y(p.along)} r={5} fill={col(p.sg)} stroke="#191919" strokeWidth={2}
            onMouseMove={(e) => t.at(e, <><b>{p.label}</b><br />{Math.abs(p.lateral).toFixed(0)} yd {p.lateral >= 0 ? 'right' : 'left'} · {p.along.toFixed(0)} yd<br />SG {p.sg >= 0 ? '+' : '−'}{Math.abs(p.sg).toFixed(2)}</>)} />
        ))}
        <text x={W / 2} y={H - 6} textAnchor="middle" className="ct-axis">{xLabel}</text>
        <text x={4} y={12} className="ct-axis">{yLabel}</text>
        <text x={4} y={Y(y1 - pad) + 3} className="ct-axis">{Math.round(y1 - pad)}</text>
        <text x={4} y={Y(y0 + pad) + 3} className="ct-axis">{Math.round(y0 + pad)}</text>
      </svg>
      {t.el}
      <div className="legend"><span><i className="sw" style={{ background: C.pos }} />gained</span><span><i className="sw" style={{ background: C.neg }} />lost</span><span><i className="sw" style={{ background: '#8a8a8a' }} />about even</span><span>ellipse = typical pattern (±1 SD)</span></div>
    </div>
  );
}

export function Spark({ values, w = 90, h = 26, invert = false }: { values: number[]; w?: number; h?: number; invert?: boolean }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * (w - 4) + 2},${invert ? 2 + ((v - lo) / span) * (h - 4) : h - 2 - ((v - lo) / span) * (h - 4)}`).join(' ');
  return <svg width={w} height={h} aria-hidden="true"><polyline points={pts} fill="none" stroke={C.pos} strokeWidth={2} strokeLinejoin="round" /></svg>;
}

/** Simple histogram of values. */
export function Histogram({ values, bins = 10, marker, unit }: { values: number[]; bins?: number; marker?: number; unit: string }) {
  const t = useTip();
  if (values.length < 2) return <p className="mute small">Need more shots.</p>;
  const W = 340, H = 110, lo = Math.min(...values), hi = Math.max(...values), bw = (hi - lo) / bins || 1;
  const counts = Array.from({ length: bins }, (_, i) => values.filter((v) => v >= lo + i * bw && (i === bins - 1 ? v <= hi : v < lo + (i + 1) * bw)).length);
  const max = Math.max(...counts), cw = W / bins;
  return (
    <div className="chart" onMouseLeave={t.clear}>
      <svg viewBox={`0 0 ${W} ${H + 16}`} width="100%" role="img" aria-label="Distance distribution">
        {counts.map((c, i) => (
          <g key={i} onMouseMove={(e) => t.at(e, <>{Math.round(lo + i * bw)}–{Math.round(lo + (i + 1) * bw)} {unit}<br />{c} shots</>)}>
            <rect x={i * cw} y={0} width={cw} height={H} fill="transparent" />
            <rect x={i * cw + 1} y={H - (c / max) * H} width={cw - 2} height={(c / max) * H} rx={3} fill={C.pos} />
          </g>
        ))}
        {marker != null && <line x1={((marker - lo) / (hi - lo || 1)) * W} x2={((marker - lo) / (hi - lo || 1)) * W} y1={0} y2={H} stroke="#fff" strokeDasharray="3 3" />}
        <text x={0} y={H + 13} className="ct-axis">{Math.round(lo)}</text>
        <text x={W} y={H + 13} textAnchor="end" className="ct-axis">{Math.round(hi)} {unit}</text>
      </svg>
      {t.el}
    </div>
  );
}
