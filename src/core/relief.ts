import { glyphObstacle, type LabelSet } from './labels.ts';
import { ValueNoise } from './noise.ts';
import { RNG } from './rng.ts';
import type { Glyph } from './glyphs.ts';
import { BIOME, type Point, type World } from './types.ts';

const HASH = 24;

/** Spatial hash of points, for "is anything of this kind near here" queries. */
class PointIndex {
  private cells = new Map<number, Point[]>();

  add(p: Point): void {
    const key = Math.floor(p.y / HASH) * 1000 + Math.floor(p.x / HASH);
    const list = this.cells.get(key);
    if (list === undefined) this.cells.set(key, [p]);
    else list.push(p);
  }

  some(x: number, y: number, rx: number, ry: number, test: (p: Point) => boolean): boolean {
    for (let gy = Math.floor((y - ry) / HASH); gy <= Math.floor((y + ry) / HASH); gy++) {
      for (let gx = Math.floor((x - rx) / HASH); gx <= Math.floor((x + rx) / HASH); gx++) {
        for (const p of this.cells.get(gy * 1000 + gx) ?? []) if (test(p)) return true;
      }
    }
    return false;
  }
}

/** Mountains, hills and trees in drawing order, back to front. */
export function placeRelief(world: World, labels: LabelSet): Glyph[] {
  const { mesh, terrain, hydro } = world;
  const rng = new RNG(world.seed + '|relief');
  const dry = (x: number, y: number): boolean => {
    const c = mesh.locate(x, y);
    return terrain.land[c] === 1 && hydro.lakeOf[c]! < 0;
  };
  const bigRiver = new PointIndex();
  const anyRiver = new PointIndex();
  for (const r of world.rivers) {
    r.points.forEach((p, i) => {
      anyRiver.add(p);
      if (r.half[i]! > 0.72) bigRiver.add(p);
    });
  }
  const road = new PointIndex();
  for (const r of world.roads) for (const p of r.points) road.add(p);

  const ranked: number[] = [];
  for (let i = 0; i < mesh.n; i++) {
    if (terrain.land[i] === 1 && hydro.lakeOf[i]! < 0 && terrain.coastDistance[i]! >= 2) ranked.push(i);
  }
  ranked.sort((a, b) => hydro.elevation[b]! - hydro.elevation[a]! || a - b);
  const share = 0.6 + 0.69 * world.options.ruggedness;
  const landCells = world.stats.landCells;
  const large = Math.round(landCells * 0.08 * share);
  const medium = large + Math.round(landCells * 0.12 * share);
  const small = medium + Math.round(landCells * 0.15 * share);
  const highest = hydro.elevation[ranked[0]!] ?? 1;
  const lowLarge = hydro.elevation[ranked[Math.min(large, ranked.length - 1)]!] ?? 0;
  const lowMedium = hydro.elevation[ranked[Math.min(medium, ranked.length - 1)]!] ?? 0;

  const accepted: Glyph[] = [];
  const tryPlace = (g: Glyph, tight: number): boolean => {
    for (const o of accepted) {
      const dx = (g.x - o.x) / ((g.w + o.w) * 0.5 * 0.58 * tight);
      const dy = (g.y - o.y) / ((g.h + o.h) * 0.5 * 0.36 * tight);
      if (dx * dx + dy * dy < 1) return false;
    }
    const half = g.w * 0.48;
    if (!dry(g.x, g.y) || !dry(g.x - half, g.y) || !dry(g.x + half, g.y) || !dry(g.x, g.y + 3) || !dry(g.x, g.y - g.h * 0.8)) return false;
    if (bigRiver.some(g.x, g.y - g.h * 0.3, g.w * 0.4, g.h * 0.6, (p) =>
      Math.abs(p.x - g.x) < g.w * 0.34 * (1 - Math.max(0, (g.y - p.y) / g.h) * 0.8) && p.y < g.y + 3 && p.y > g.y - g.h * 0.75)) return false;
    for (const c of world.cities) {
      if (Math.abs(c.x - g.x) < g.w * 0.5 + 7 && c.y > g.y - g.h - 5 && c.y < g.y + 8) return false;
    }
    accepted.push(g);
    return true;
  };
  ranked.slice(0, small).forEach((c, i) => {
    const x = mesh.x[c]! + rng.range(-4, 4);
    const y = mesh.y[c]! + rng.range(-4, 4) + 6;
    const e = hydro.elevation[c]!;
    const seed = c * 7 + 3;
    if (i < large) {
      const t = (e - lowLarge) / Math.max(1e-6, highest - lowLarge);
      const h = 26 + 20 * Math.sqrt(t) + rng.range(-2, 2);
      tryPlace({ kind: 'mountain', x, y: y + 4, w: h * rng.range(1.2, 1.5), h, seed }, 1);
    } else if (i < medium) {
      const t = (e - lowMedium) / Math.max(1e-6, lowLarge - lowMedium);
      const h = 15 + 9 * t + rng.range(-1.5, 1.5);
      tryPlace({ kind: 'mountain', x, y: y + 2, w: h * rng.range(1.3, 1.65), h, seed }, 1);
    } else {
      const w = rng.range(14, 20);
      const g: Glyph = { kind: 'hill', x, y, w, h: w * rng.range(0.36, 0.46), seed };
      if (glyphObstacle(labels, g)) return;
      if (road.some(x, y, 10, 8, (p) => Math.abs(p.x - x) < w * 0.45 && p.y > y - g.h && p.y < y + 3)) return;
      tryPlace(g, 1.12);
    }
  });

  // Low downs: noise-chosen patches of hills, so plains are not left blank.
  const downs = new ValueNoise(rng.fork('downs'));
  for (const c of ranked.slice(small)) {
    if (terrain.coastDistance[c]! < 3 || downs.fbm(mesh.x[c]! / 62, mesh.y[c]! / 62, 3) < 0.2) continue;
    const w = rng.range(14, 19);
    const g: Glyph = { kind: 'hill', x: mesh.x[c]! + rng.range(-5, 5), y: mesh.y[c]! + rng.range(-5, 5) + 5, w, h: w * rng.range(0.34, 0.42), seed: c * 7 + 3 };
    if (glyphObstacle(labels, g)) continue;
    if (anyRiver.some(g.x, g.y, 12, 10, (p) => Math.abs(p.x - g.x) < w * 0.5 && p.y > g.y - g.h - 1 && p.y < g.y + 3)) continue;
    if (road.some(g.x, g.y, 10, 8, (p) => Math.abs(p.x - g.x) < w * 0.45 && p.y > g.y - g.h && p.y < g.y + 3)) continue;
    tryPlace(g, 1.7);
  }

  // Woods: clustered by noise within the wet temperate cells.
  const cluster = new ValueNoise(rng.fork('woods'));
  const treeIndex = new PointIndex();
  const trees: Glyph[] = [];
  for (let c = 0; c < mesh.n; c++) {
    const b = world.biome[c]!;
    if (b !== BIOME.wood && b !== BIOME.conifer && b !== BIOME.grass) continue;
    if (hydro.lakeOf[c]! >= 0 || terrain.coastDistance[c]! < 2) continue;
    const density = cluster.fbm(mesh.x[c]! / 70, mesh.y[c]! / 70, 3);
    if (density < (b === BIOME.grass ? 0.2 : -0.1)) continue;
    for (let k = 0; k < 9; k++) {
      const x = mesh.x[c]! + rng.range(-8, 8);
      const y = mesh.y[c]! + rng.range(-8, 8);
      const conifer = b === BIOME.conifer ? rng.chance(0.85) : rng.chance(0.12);
      const h = rng.range(7.6, 10);
      const g: Glyph = {
        kind: conifer ? 'conifer' : 'round', x, y, h, w: conifer ? h * rng.range(0.56, 0.68) : h * rng.range(0.66, 0.8), seed: c * 9 + k,
      };
      if (treeIndex.some(x, y, 7, 6, (p) => Math.hypot((p.x - x) / 5.6, (p.y - y) / 3.9) < 1)) continue;
      if (!dry(x, y) || !dry(x - 5, y) || !dry(x + 5, y) || !dry(x, y - 8)) continue;
      if (anyRiver.some(x, y - 3, 6, 8, (p) => Math.abs(p.x - x) < 4.5 && p.y < y + 2.5 && p.y > y - 8)) continue;
      if (road.some(x, y - 3, 6, 8, (p) => Math.abs(p.x - x) < 4.5 && p.y < y + 2.5 && p.y > y - 8)) continue;
      if (world.cities.some((t) => Math.abs(t.x - x) < 11 && t.y - y < 8 && t.y - y > -15)) continue;
      if (glyphObstacle(labels, g)) continue;
      if (accepted.some((m) => Math.abs(m.x - x) < m.w * 0.5 && y > m.y - m.h * 0.75 && y < m.y + 3)) continue;
      treeIndex.add({ x, y });
      trees.push(g);
    }
  }
  return [...accepted, ...trees].sort((a, b) => a.y - b.y || a.x - b.x);
}

