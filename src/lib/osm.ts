/**
 * Course import from OpenStreetMap — the FOSS route to course geometry.
 * golf=hole ways run tee -> green and carry ref (hole #), par, handicap tags.
 */
import type { Course, CourseFeatures, Hole, LL, Poly } from './types';
import { centroid, distM, pointInPoly, uid } from './geo';

export interface PlaceHit { name: string; lat: number; lng: number; }

export async function searchCourses(q: string): Promise<PlaceHit[]> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error(`search ${r.status}`);
  const js: { display_name: string; lat: string; lon: string }[] = await r.json();
  return js.map((x) => ({ name: x.display_name, lat: +x.lat, lng: +x.lon }));
}

interface OsmEl { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[]; }

export async function importCourse(center: LL, name: string, radiusM = 2000): Promise<Course> {
  const a = `(around:${radiusM},${center.lat},${center.lng})`;
  const q = `[out:json][timeout:30];(way["golf"="hole"]${a};way["golf"="green"]${a};way["golf"="fairway"]${a};` +
    `way["golf"="bunker"]${a};way["golf"="water_hazard"]${a};way["golf"="lateral_water_hazard"]${a};way["natural"="water"]${a};);out geom;`;
  const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  if (!r.ok) throw new Error(`Overpass ${r.status}`);
  const els: OsmEl[] = (await r.json()).elements;
  const toPoly = (e: OsmEl): Poly => (e.geometry ?? []).map((g) => ({ lat: g.lat, lng: g.lon }));
  const by = (k: string, v: string[]) => els.filter((e) => e.tags && v.includes(e.tags[k])).map(toPoly).filter((p) => p.length > 2);
  const features: CourseFeatures = {
    greens: by('golf', ['green']), fairways: by('golf', ['fairway']), bunkers: by('golf', ['bunker']),
    water: [...by('golf', ['water_hazard', 'lateral_water_hazard']), ...by('natural', ['water'])],
  };
  const holeWays = els.filter((e) => e.tags?.golf === 'hole' && e.geometry && e.geometry.length >= 2);
  const seen = new Set<number>();
  const holes: Hole[] = [];
  for (const w of holeWays) {
    const num = parseInt(w.tags!.ref ?? '', 10);
    if (!num || seen.has(num)) continue;
    seen.add(num);
    const path = toPoly(w);
    const end = path[path.length - 1];
    const greenPoly = features.greens.find((g) => pointInPoly(end, g)) ??
      features.greens.map((g) => ({ g, d: distM(centroid(g), end) })).sort((x, y) => x.d - y.d).find((x) => x.d < 40)?.g;
    const lenYd = path.slice(1).reduce((s, p, i) => s + distM(path[i], p), 0) * 1.0936;
    const par = parseInt(w.tags!.par ?? '', 10) || (lenYd < 250 ? 3 : lenYd < 490 ? 4 : 5);
    holes.push({
      number: num, par, handicap: parseInt(w.tags!.handicap ?? '', 10) || undefined,
      tee: path[0], green: greenPoly ? centroid(greenPoly) : end, path, greenPoly,
    });
  }
  holes.sort((x, y) => x.number - y.number);
  if (!holes.length) throw new Error('No golf=hole data in OpenStreetMap here. Try the manual course builder.');
  return { id: uid(), name, source: 'osm', center, holes, features };
}
