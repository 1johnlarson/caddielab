import { useEffect, useRef } from 'react';
import L from '../lib/leaflet';
import type { Course, Hole, LL, Shot } from '../lib/types';
import { bearing, destination, distYd, frontBack } from '../lib/geo';
import { imageryLayer, type ImagerySpec } from '../lib/imagery';
import type { SGMap } from '../lib/sgmap';

export interface MapLabel { at: LL; html: string; cls?: string }

interface Props {
  course: Course;
  hole: Hole;
  ball: LL;
  target: LL;
  pin: LL;
  shots: Shot[];
  labels: MapLabel[];
  showHazards: boolean;
  gpsActive: boolean;
  imagery: ImagerySpec;
  onBall: (p: LL) => void;
  onTarget: (p: LL) => void;
  onPin: (p: LL) => void;
  onTap: (p: LL) => void;
  /** Replay mode: shot markers are draggable, no aiming target or measuring line. */
  /** Green close-up: frame the green with `from` at the bottom, draw distance rings round the pin. */
  greenView?: { from: LL } | null;
  /** Strokes-gained heat map for the next shot. */
  sgMap?: SGMap | null;
  /** Miss-pattern ellipse round the target. */
  patternPoly?: LL[][] | null; // [1 SD, 2 SD]
  replay?: { selected: number | null; onShotMove: (i: number, p: LL) => void; onShotPick: (i: number) => void };
}

const icon = (cls: string, html = '', size = 26) =>
  L.divIcon({ className: '', html: `<div class="mk ${cls}">${html}</div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });

const ll = (p: LL) => L.latLng(p.lat, p.lng);
const plain = (p: L.LatLng): LL => ({ lat: p.lat, lng: p.lng });

export default function HoleMap(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<{ dyn: L.LayerGroup; feat: L.LayerGroup; gv: L.LayerGroup; heat: L.LayerGroup; pat: L.LayerGroup; ball?: L.Marker; target?: L.Marker; pin?: L.Marker } | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const cb = useRef(p);
  cb.current = p;

  // init once
  useEffect(() => {
    const m = L.map(el.current!, {
      zoomControl: false, attributionControl: true, rotate: true, touchRotate: false, rotateControl: false,
      bearing: 0, maxZoom: 21, zoomSnap: 0.1, zoomDelta: 0.5, center: ll(cb.current.hole.tee), zoom: 16,
    } as L.MapOptions);
    const feat = L.layerGroup().addTo(m);
    const heat = L.layerGroup().addTo(m);
    const dyn = L.layerGroup().addTo(m);
    const gv = L.layerGroup().addTo(m);
    const pat = L.layerGroup().addTo(m);
    const mk = (cls: string, html: string, size: number, z: number, cbName: 'onBall' | 'onTarget' | 'onPin') => {
      const k = L.marker([0, 0], { icon: icon(cls, html, size), draggable: true, zIndexOffset: z, autoPan: false }).addTo(m);
      k.on('drag', (e) => cb.current[cbName](plain((e.target as L.Marker).getLatLng())));
      return k;
    };
    layers.current = {
      feat, dyn, gv, heat, pat,
      pin: mk('mk-pin', '⛳', 30, 300, 'onPin'),
      target: mk('mk-target', '', 34, 500, 'onTarget'),
      ball: mk('mk-ball', '', 20, 400, 'onBall'),
    };
    m.on('click', (e: L.LeafletMouseEvent) => cb.current.onTap(plain(e.latlng)));
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  // imagery source
  const imgKey = JSON.stringify(p.imagery);
  useEffect(() => {
    const m = map.current; if (!m) return;
    tiles.current?.remove();
    tiles.current = imageryLayer(p.imagery).addTo(m);
    tiles.current.bringToBack();
  }, [imgKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // frame + rotate per hole: tee at bottom, green at top (or the green close-up, or the SG-map shot area)
  const gvOn = !!p.greenView;
  const sgOn = !!p.sgMap && !p.greenView;
  useEffect(() => {
    const m = map.current; if (!m) return;
    const setB = (d: number) => (m as unknown as { setBearing: (d: number) => void }).setBearing(-d);
    const sz = m.getSize();
    const sheetH = p.replay ? sz.y * 0.46 : sgOn ? 235 : 165;
    const win = { x0: p.replay ? 16 : 58, x1: sz.x - (p.replay ? 16 : 100), y0: p.replay ? 140 : 72, y1: sz.y - sheetH - 10 };
    // frame points seen along `up`, in the clear window (fitBounds under rotation uses the unrotated box and zooms out too far)
    const frame = (origin: LL, up: number, pts: LL[], maxZ: number) => {
      let lo = Infinity, hi = -Infinity, l = Infinity, r = -Infinity;
      for (const v of pts) { // metres along / across `up`
        const d = distYd(origin, v) / 1.0936, t = ((bearing(origin, v) - up) * Math.PI) / 180;
        lo = Math.min(lo, d * Math.cos(t)); hi = Math.max(hi, d * Math.cos(t)); l = Math.min(l, d * Math.sin(t)); r = Math.max(r, d * Math.sin(t));
      }
      setB(up);
      const mpp = Math.max((r - l) / (win.x1 - win.x0), (hi - lo) / (win.y1 - win.y0)) * 1.08;
      const z = Math.min(maxZ, Math.log2((156543.03 * Math.cos((origin.lat * Math.PI) / 180)) / Math.max(mpp, 0.01)));
      const c = destination(destination(origin, up, (lo + hi) / 2), up + 90, (l + r) / 2);
      m.setView(ll(c), z, { animate: false });
      m.panBy([sz.x / 2 - (win.x0 + win.x1) / 2, sz.y / 2 - (win.y0 + win.y1) / 2], { animate: false });
    };
    if (p.greenView) {
      const from = distYd(p.greenView.from, p.pin) > 3 ? p.greenView.from : p.hole.tee;
      const pts = (p.hole.greenPoly?.length ? p.hole.greenPoly : [0, 90, 180, 270].map((d) => destination(p.pin, d, 10))).concat(p.pin);
      frame(p.pin, bearing(from, p.pin), pts, 21);
      return;
    }
    if (sgOn && p.sgMap!.cells.length) {
      frame(p.ball, p.sgMap!.up, [p.ball, ...p.sgMap!.cells.map((c) => c.c)], 19);
      return;
    }
    setB(bearing(p.hole.tee, p.hole.green));
    const pts = [p.hole.tee, p.hole.green, ...(p.hole.path ?? [])].map(ll);
    // play screen: top bar ~60, tool rail ~54 on the left, distance stack ~96 on the right, dock ~150 at the bottom
    if (p.replay) m.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [30, 150], paddingBottomRight: [30, sheetH + 24], animate: false, maxZoom: 19 });
    else m.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [58, 72], paddingBottomRight: [96, 165], animate: false, maxZoom: 19 });
  }, [p.hole, gvOn, sgOn]); // eslint-disable-line react-hooks/exhaustive-deps

  // strokes-gained heat map: blue = better than your typical option from here, red = worse
  useEffect(() => {
    const g = layers.current?.heat; if (!g) return;
    g.clearLayers();
    const sm = p.sgMap; if (!sm) return;
    const renderer = L.canvas({ padding: 0.3 });
    const h = sm.step / 2 / 1.0936;
    const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(',')})`;
    const POS = [51, 140, 237], NEG = [235, 98, 99], MID = [138, 138, 138];
    for (const c of sm.cells) {
      const t = Math.max(-1, Math.min(1, (c.sg - sm.ref) / 0.3));
      const col = t >= 0 ? mix(MID, POS, t) : mix(MID, NEG, -t);
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => destination(destination(c.c, sm.up, a * h), sm.up + 90, b * h));
      L.polygon(q.map(ll), { renderer, stroke: false, fillColor: col, fillOpacity: 0.22 + 0.43 * Math.abs(t), interactive: false }).addTo(g);
    }
    if (sm.best) L.marker(ll(sm.best.at), { icon: icon('mk-best', '★', 28), interactive: false, zIndexOffset: 200 }).addTo(g);
  }, [p.sgMap]);

  // miss-pattern ellipse round the target (own layer, so moving the target doesn't redraw the heat map)
  useEffect(() => {
    const g = layers.current?.pat; if (!g) return;
    g.clearLayers();
    p.patternPoly?.forEach((poly, k) => L.polygon(poly.map(ll), { color: '#fff', weight: k ? 1.5 : 2, opacity: k ? 0.7 : 1, dashArray: k ? '2 5' : '5 5', fillColor: '#fff', fillOpacity: k ? 0.04 : 0.1, interactive: false }).addTo(g));
  }, [p.patternPoly]);

  // green close-up overlay: rings at 5/10/20/30 ft, ball-to-pin putt line, front/back edges
  useEffect(() => {
    const g = layers.current?.gv; if (!g) return;
    g.clearLayers();
    if (!p.greenView) return;
    const from = distYd(p.greenView.from, p.pin) > 3 ? p.greenView.from : p.hole.tee;
    const up = bearing(from, p.pin);
    const lab = (at: LL, html: string, cls = '') => L.marker(ll(at), { icon: L.divIcon({ className: '', html: `<div class="gv-label ${cls}">${html}</div>`, iconSize: [0, 0] }), interactive: false }).addTo(g);
    for (const ft of [5, 10, 20, 30]) {
      const r = ft * 0.3048;
      L.circle(ll(p.pin), { radius: r, color: '#fff', weight: ft === 5 ? 1.5 : 1, opacity: 0.55, fill: false, dashArray: ft === 5 ? undefined : '3 5', interactive: false }).addTo(g);
      lab(destination(p.pin, up + 35, r), `${ft}′`, 'ring');
    }
    if (p.hole.greenPoly) {
      const fb = frontBack(from, p.pin, p.hole.greenPoly);
      const fp = destination(from, up, fb.front / 1.0936), bp = destination(from, up, fb.back / 1.0936);
      lab(fp, `Front · ${Math.round(fb.center - fb.front)} yd to pin`, 'edge');
      lab(bp, `Back · ${Math.round(fb.back - fb.center)} yd behind`, 'edge');
    }
    const dFt = distYd(p.ball, p.pin) * 3;
    if (dFt > 1 && dFt < 300) {
      L.polyline([ll(p.ball), ll(p.pin)], { color: '#fff', weight: 2, dashArray: '2 6', interactive: false }).addTo(g);
      lab({ lat: (p.ball.lat + p.pin.lat) / 2, lng: (p.ball.lng + p.pin.lng) / 2 }, `<b>${Math.round(dFt)} ft</b>`, 'putt');
    }
  }, [p.greenView?.from.lat, p.greenView?.from.lng, gvOn, p.ball, p.pin, p.hole]); // eslint-disable-line react-hooks/exhaustive-deps

  // static course features
  useEffect(() => {
    const g = layers.current?.feat; if (!g) return;
    g.clearLayers();
    const f = p.course.features;
    if (p.hole.greenPoly) L.polygon(p.hole.greenPoly.map(ll), { color: '#7CFC9A', weight: 1.5, fillOpacity: 0.12, interactive: false }).addTo(g);
    if (!p.showHazards || !f) return;
    f.fairways.forEach((x) => L.polygon(x.map(ll), { color: '#c8f5a0', weight: 1, opacity: 0.5, fill: false, interactive: false }).addTo(g));
    f.bunkers.forEach((x) => L.polygon(x.map(ll), { color: '#f1e3b0', weight: 1, fillOpacity: 0.15, interactive: false }).addTo(g));
    f.water.forEach((x) => L.polygon(x.map(ll), { color: '#58b6ff', weight: 1, fillOpacity: 0.15, interactive: false }).addTo(g));
  }, [p.course, p.hole, p.showHazards]);

  // dynamic overlays
  useEffect(() => {
    const L_ = layers.current; if (!L_) return;
    L_.ball!.setLatLng(ll(p.ball)).setIcon(icon(p.gpsActive ? 'mk-ball gps' : 'mk-ball', '', 20));
    const noTarget = !!p.replay || !!p.greenView;
    L_.target!.setLatLng(ll(p.target)).setOpacity(noTarget ? 0 : 1);
    if (noTarget) L_.target!.dragging?.disable(); else L_.target!.dragging?.enable();
    L_.pin!.setLatLng(ll(p.pin));
    const g = L_.dyn; g.clearLayers();
    // shot tracers
    const trail = [...p.shots.map((s) => s.pos), p.ball];
    for (let i = 0; i < p.shots.length; i++) {
      const s = p.shots[i];
      L.polyline([ll(trail[i]), ll(trail[i + 1])], { color: s.penalty ? '#ff6b6b' : '#ffd24a', weight: 2.5, dashArray: s.penalty ? '6 6' : undefined, interactive: false }).addTo(g);
      if (p.replay) {
        const r = p.replay, sel = r.selected === i;
        const k = L.marker(ll(s.pos), { icon: icon(`mk-shot edit${sel ? ' sel' : ''}`, String(i + 1), sel ? 30 : 26), draggable: true, autoPan: false, zIndexOffset: sel ? 900 : 600 }).addTo(g);
        const line = g.getLayers().filter((x) => x instanceof L.Polyline) as L.Polyline[];
        const inL = line[i], outL = line[i - 1];
        k.on('dragstart', () => r.onShotPick(i));
        k.on('drag', (e) => { const q = (e.target as L.Marker).getLatLng(); inL?.setLatLngs([q, inL.getLatLngs()[1] as L.LatLng]); outL?.setLatLngs([outL.getLatLngs()[0] as L.LatLng, q]); });
        k.on('dragend', (e) => r.onShotMove(i, plain((e.target as L.Marker).getLatLng())));
        k.on('click', () => r.onShotPick(i));
      } else L.marker(ll(s.pos), { icon: icon('mk-shot', String(i + 1), 20), interactive: false }).addTo(g);
    }
    // measuring lines
    if (!p.replay && !p.greenView) L.polyline([ll(p.ball), ll(p.target), ll(p.pin)], { color: '#fff', weight: 2, opacity: 0.9, interactive: false }).addTo(g);
    if (!p.greenView) p.labels.forEach((lb) => L.marker(ll(lb.at), { icon: L.divIcon({ className: '', html: `<div class="dist-label ${lb.cls ?? ''}">${lb.html}</div>`, iconSize: [0, 0] }), interactive: false }).addTo(g));
  }, [p.ball, p.target, p.pin, p.shots, p.labels, p.gpsActive, p.replay?.selected, !!p.replay, gvOn]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className="hole-map" />;
}
