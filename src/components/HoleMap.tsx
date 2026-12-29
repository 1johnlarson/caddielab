import { useEffect, useRef } from 'react';
import L from '../lib/leaflet';
import type { Course, Hole, LL, Shot } from '../lib/types';
import { bearing } from '../lib/geo';
import { imageryLayer, type ImagerySpec } from '../lib/imagery';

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
  replay?: { selected: number | null; onShotMove: (i: number, p: LL) => void; onShotPick: (i: number) => void };
}

const icon = (cls: string, html = '', size = 26) =>
  L.divIcon({ className: '', html: `<div class="mk ${cls}">${html}</div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });

const ll = (p: LL) => L.latLng(p.lat, p.lng);
const plain = (p: L.LatLng): LL => ({ lat: p.lat, lng: p.lng });

export default function HoleMap(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<{ dyn: L.LayerGroup; feat: L.LayerGroup; ball?: L.Marker; target?: L.Marker; pin?: L.Marker } | null>(null);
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
    const dyn = L.layerGroup().addTo(m);
    const mk = (cls: string, html: string, size: number, z: number, cbName: 'onBall' | 'onTarget' | 'onPin') => {
      const k = L.marker([0, 0], { icon: icon(cls, html, size), draggable: true, zIndexOffset: z, autoPan: false }).addTo(m);
      k.on('drag', (e) => cb.current[cbName](plain((e.target as L.Marker).getLatLng())));
      return k;
    };
    layers.current = {
      feat, dyn,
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

  // frame + rotate per hole: tee at bottom, green at top
  useEffect(() => {
    const m = map.current; if (!m) return;
    const b = bearing(p.hole.tee, p.hole.green);
    (m as unknown as { setBearing: (d: number) => void }).setBearing(-b);
    const pts = [p.hole.tee, p.hole.green, ...(p.hole.path ?? [])].map(ll);
    // keep the hole inside the visible window: header/chips on top, yardage panel right, sheet below
    const sheet = p.replay ? m.getSize().y * 0.46 : Math.min(300, m.getSize().y * 0.36);
    m.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [30, p.replay ? 150 : 120], paddingBottomRight: [p.replay ? 30 : 100, sheet + 24], animate: false, maxZoom: 19 });
  }, [p.hole]);

  // static course features
  useEffect(() => {
    const g = layers.current?.feat; if (!g) return;
    g.clearLayers();
    const f = p.course.features;
    if (p.hole.greenPoly) L.polygon(p.hole.greenPoly.map(ll), { color: '#7CFC9A', weight: 1.5, fillOpacity: 0.12, interactive: false }).addTo(g);
    if (!p.showHazards || !f) return;
    f.bunkers.forEach((x) => L.polygon(x.map(ll), { color: '#f1e3b0', weight: 1, fillOpacity: 0.15, interactive: false }).addTo(g));
    f.water.forEach((x) => L.polygon(x.map(ll), { color: '#58b6ff', weight: 1, fillOpacity: 0.15, interactive: false }).addTo(g));
  }, [p.course, p.hole, p.showHazards]);

  // dynamic overlays
  useEffect(() => {
    const L_ = layers.current; if (!L_) return;
    L_.ball!.setLatLng(ll(p.ball)).setIcon(icon(p.gpsActive ? 'mk-ball gps' : 'mk-ball', '', 20));
    L_.target!.setLatLng(ll(p.target)).setOpacity(p.replay ? 0 : 1);
    if (p.replay) L_.target!.dragging?.disable(); else L_.target!.dragging?.enable();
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
    if (!p.replay) L.polyline([ll(p.ball), ll(p.target), ll(p.pin)], { color: '#fff', weight: 2, opacity: 0.9, interactive: false }).addTo(g);
    p.labels.forEach((lb) => L.marker(ll(lb.at), { icon: L.divIcon({ className: '', html: `<div class="dist-label ${lb.cls ?? ''}">${lb.html}</div>`, iconSize: [0, 0] }), interactive: false }).addTo(g));
  }, [p.ball, p.target, p.pin, p.shots, p.labels, p.gpsActive, p.replay?.selected, !!p.replay]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className="hole-map" />;
}
