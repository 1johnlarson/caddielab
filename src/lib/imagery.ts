/**
 * Satellite / aerial imagery sources.
 *
 *  - naip:    USDA NAIP via USGS (imagery.nationalmap.gov). Flown during the growing season
 *             ("leaf-on") by design, so fairways and greens look like summer. US only, ~0.3–0.6 m.
 *  - esri:    Esri World Imagery (current release). Global, sharp, but the capture season varies
 *             by place and is often leaf-off / dormant grass.
 *  - wayback: a specific historical Esri World Imagery release. We look up each release's capture
 *             date at the hole so you can pick one flown in summer.
 */
import L from './leaflet';
import type { LL } from './types';

export type ImagerySpec =
  | { kind: 'naip' }
  | { kind: 'esri' }
  | { kind: 'wayback'; release: number; date: string };

export const DEFAULT_IMAGERY: ImagerySpec = { kind: 'esri' };

export function imageryLabel(s: ImagerySpec): string {
  if (s.kind === 'naip') return 'Summer (NAIP)';
  if (s.kind === 'esri') return 'Esri latest';
  return `Esri ${s.date}`;
}

const NAIP = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage';

/** NAIP is an ArcGIS ImageServer (no tile cache), so each 256 px tile is an exportImage request in Web Mercator. */
const NaipLayer = L.TileLayer.extend({
  getTileUrl(this: L.TileLayer, c: L.Coords) {
    const size = 2 * Math.PI * 6378137, n = 2 ** c.z, t = size / n, o = size / 2;
    const xmin = c.x * t - o, xmax = xmin + t, ymax = o - c.y * t, ymin = ymax - t;
    return `${NAIP}?bbox=${xmin},${ymin},${xmax},${ymax}&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&f=image`;
  },
});

export function imageryLayer(s: ImagerySpec): L.TileLayer {
  if (s.kind === 'naip') {
    return new (NaipLayer as unknown as new (u: string, o: L.TileLayerOptions) => L.TileLayer)('', {
      maxNativeZoom: 19, maxZoom: 21, attribution: 'USDA NAIP via USGS The National Map',
    });
  }
  if (s.kind === 'wayback') {
    return L.tileLayer(`https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${s.release}/{z}/{y}/{x}`, {
      maxNativeZoom: 19, maxZoom: 21, attribution: `Esri World Imagery Wayback (captured ${s.date})`,
    });
  }
  return L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxNativeZoom: 19, maxZoom: 21, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
  });
}

// ---------- Wayback: find releases captured in summer at a location ----------

interface WaybackRelease { release: number; title: string; metadataLayerUrl: string }

let configCache: WaybackRelease[] | null = null;
async function waybackReleases(): Promise<WaybackRelease[]> {
  if (configCache) return configCache;
  const r = await fetch('https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json');
  if (!r.ok) throw new Error(`Wayback config ${r.status}`);
  const js: Record<string, { itemTitle: string; metadataLayerUrl: string }> = await r.json();
  configCache = Object.entries(js).map(([k, v]) => ({ release: +k, title: v.itemTitle, metadataLayerUrl: v.metadataLayerUrl }))
    .sort((a, b) => b.title.localeCompare(a.title)); // newest first (titles carry the release date)
  return configCache;
}

export interface Capture { release: number; date: string; month: number; summer: boolean; resM?: number; source?: string; dateKnown: boolean }

/** Capture metadata of one release at a point. Metadata layers are split by resolution (0 = 1.9 cm … 13 = 150 m). */
async function captureAt(rel: WaybackRelease, p: LL, layer: number): Promise<Capture | null> {
  const q = `${rel.metadataLayerUrl}/${layer}/query?geometry=${p.lng},${p.lat}&geometryType=esriGeometryPoint&inSR=4326` +
    `&spatialRel=esriSpatialRelIntersects&outFields=SRC_DATE2,SRC_RES,NICE_DESC&returnGeometry=false&f=json`;
  const r = await fetch(q, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const a = (await r.json()).features?.[0]?.attributes;
  if (!a?.SRC_DATE2) return null;
  const d = new Date(a.SRC_DATE2);
  const month = d.getUTCMonth() + 1;
  const south = p.lat < 0;
  const summer = south ? month === 12 || month <= 3 : month >= 5 && month <= 9;
  return { release: rel.release, date: d.toISOString().slice(0, 10), month, summer, resM: a.SRC_RES, source: a.NICE_DESC, dateKnown: true };
}

/**
 * Walk Wayback releases newest-first and return the distinct captures at `p`
 * (many releases reuse the same capture). Stops after `maxDistinct` captures.
 */
export async function findCaptures(p: LL, onProgress?: (found: Capture[], checked: number, total: number) => void, maxDistinct = 12): Promise<Capture[]> {
  const rels = await waybackReleases();
  const found: Capture[] = [];
  const seen = new Set<string>();
  const batch = 6;
  let failures = 0;
  for (let i = 0; i < rels.length && found.length < maxDistinct; i += batch) {
    // aerial imagery over US golf courses is usually 15–60 cm: try those resolution layers, finest first
    const one = async (r: WaybackRelease) => {
      for (const layer of [3, 4, 5, 6]) { const c = await captureAt(r, p, layer).catch(() => { failures++; return null; }); if (c) return c; }
      return null;
    };
    const res = await Promise.all(rels.slice(i, i + batch).map(one));
    for (const c of res) {
      if (c && !seen.has(c.date)) { seen.add(c.date); found.push(c); }
    }
    onProgress?.(found.slice(), Math.min(i + batch, rels.length), rels.length);
    if (i === 0 && found.length === 0 && failures >= batch) break; // metadata service unreachable
  }
  if (found.length) return found;
  // Fallback: capture dates unavailable, so offer one release per year to compare by eye.
  const byYear = new Map<string, WaybackRelease>();
  for (const r of rels) { const y = r.title.match(/(\d{4})-\d{2}-\d{2}/)?.[1]; if (y && !byYear.has(y)) byYear.set(y, r); }
  return [...byYear.values()].map((r) => {
    const date = r.title.match(/\d{4}-\d{2}-\d{2}/)![0];
    return { release: r.release, date, month: +date.slice(5, 7), summer: false, dateKnown: false };
  });
}
