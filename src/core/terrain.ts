import { ValueNoise } from './noise.ts';
import type { RNG } from './rng.ts';
import { MAP_HEIGHT, MAP_WIDTH, SEA_MARGIN, type HachureOptions, type Mesh, type Point, type Terrain } from './types.ts';

interface Ellipse {
  x: number;
  y: number;
  rx: number;
  ry: number;
  cos: number;
  sin: number;
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function ellipse(x: number, y: number, rx: number, ry: number, angle: number): Ellipse {
  return { x, y, rx, ry, cos: Math.cos(angle), sin: Math.sin(angle) };
}

/** Continental cores: overlapping ellipses strung across the sheet, plus outliers. */
function continents(rng: RNG): { cores: Ellipse[]; outliers: Ellipse[] } {
  const cores: Ellipse[] = [];
  const count = rng.intRange(2, 4);
  let x = MAP_WIDTH * rng.range(0.36, 0.58);
  let y = MAP_HEIGHT * rng.range(0.4, 0.58);
  let heading = rng.range(0, Math.PI * 2);
  for (let i = 0; i < count; i++) {
    const r = MAP_HEIGHT * (i === 0 ? rng.range(0.27, 0.34) : rng.range(0.15, 0.25));
    cores.push(ellipse(x, y, r * rng.range(1.05, 1.7), r * rng.range(0.62, 0.95), rng.range(0, Math.PI)));
    heading += rng.range(1.2, 2.9);
    const base = cores[0]!;
    x = base.x + Math.cos(heading) * MAP_WIDTH * rng.range(0.2, 0.31);
    y = base.y + Math.sin(heading) * MAP_HEIGHT * rng.range(0.2, 0.31);
  }
  const outliers: Ellipse[] = [];
  const islands = rng.intRange(7, 10);
  for (let i = 0; i < islands; i++) {
    const r = MAP_HEIGHT * rng.range(0.022, 0.055);
    outliers.push(
      ellipse(
        MAP_WIDTH * rng.range(0.12, 0.88), MAP_HEIGHT * rng.range(0.13, 0.87),
        r * rng.range(1, 1.8), r, rng.range(0, Math.PI),
      ),
    );
  }
  return { cores, outliers };
}

function inside(e: Ellipse, x: number, y: number): number {
  const dx = x - e.x;
  const dy = y - e.y;
  const u = (dx * e.cos + dy * e.sin) / e.rx;
  const v = (dy * e.cos - dx * e.sin) / e.ry;
  return 1 - Math.hypot(u, v);
}

function edgeDistance(x: number, y: number): number {
  return Math.min(x, y, MAP_WIDTH - x, MAP_HEIGHT - y);
}

/** Connected components of the cells where the mask holds the given value. */
export function components(mesh: Mesh, test: (cell: number) => boolean): number[][] {
  const seen = new Uint8Array(mesh.n);
  const out: number[][] = [];
  for (let i = 0; i < mesh.n; i++) {
    if (seen[i] === 1 || !test(i)) continue;
    const cells = [i];
    seen[i] = 1;
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k]!;
      for (let j = mesh.adjStart[c]!; j < mesh.adjStart[c + 1]!; j++) {
        const nb = mesh.adj[j]!;
        if (seen[nb] === 0 && test(nb)) {
          seen[nb] = 1;
          cells.push(nb);
        }
      }
    }
    out.push(cells);
  }
  return out.sort((a, b) => b.length - a.length || a[0]! - b[0]!);
}

/** Breadth-first distance, in cells, from the cells where source holds. */
export function cellDistance(mesh: Mesh, source: (cell: number) => boolean): Int32Array {
  const dist = new Int32Array(mesh.n).fill(-1);
  const queue: number[] = [];
  for (let i = 0; i < mesh.n; i++) {
    if (source(i)) {
      dist[i] = 0;
      queue.push(i);
    }
  }
  for (let k = 0; k < queue.length; k++) {
    const c = queue[k]!;
    for (let j = mesh.adjStart[c]!; j < mesh.adjStart[c + 1]!; j++) {
      const nb = mesh.adj[j]!;
      if (dist[nb]! < 0) {
        dist[nb] = dist[c]! + 1;
        queue.push(nb);
      }
    }
  }
  return dist;
}

const MAX_ISLANDS = 8;
const MIN_ISLANDS = 4;

/** Sink crumbs, fill puddles, keep between three and eight islands. */
function tidy(mesh: Mesh, land: Uint8Array, height: Float64Array, rng: RNG): void {
  const touchesSheetEdge = (cells: number[]): boolean => cells.some((c) => mesh.boundary[c] === 1);
  const fillEnclosed = (): void => {
    for (const cells of components(mesh, (c) => land[c] === 0)) {
      if (!touchesSheetEdge(cells)) for (const c of cells) land[c] = 1;
    }
  };
  fillEnclosed();
  const masses = components(mesh, (c) => land[c] === 1);
  masses.forEach((cells, i) => {
    if (cells.length < 4 || i > MAX_ISLANDS) for (const c of cells) land[c] = 0;
  });
  let islands = masses.filter((cells, i) => cells.length >= 4 && i <= MAX_ISLANDS).length - 1;
  for (let attempt = 0; attempt < 400 && islands < MIN_ISLANDS; attempt++) {
    const start = mesh.locate(MAP_WIDTH * rng.range(0.1, 0.9), MAP_HEIGHT * rng.range(0.1, 0.9));
    const away = cellDistance(mesh, (c) => land[c] === 1);
    const open = (c: number): boolean => land[c] === 0 && away[c]! >= 3 && away[c]! < 12 && edgeDistance(mesh.x[c]!, mesh.y[c]!) > SEA_MARGIN + 10;
    if (!open(start)) continue;
    const cells = [start];
    const want = rng.intRange(6, 22);
    for (let k = 0; k < cells.length * 3 && cells.length < want; k++) {
      const c = cells[rng.int(cells.length)]!;
      const span = mesh.adjStart[c + 1]! - mesh.adjStart[c]!;
      const nb = mesh.adj[mesh.adjStart[c]! + rng.int(span)]!;
      if (open(nb) && !cells.includes(nb)) cells.push(nb);
    }
    if (cells.length < 4) continue;
    for (const c of cells) {
      land[c] = 1;
      height[c] = Math.max(height[c]!, 0);
    }
    islands++;
  }
  // An added island can close on itself around a cell of water.
  fillEnclosed();
}

/** Random walks across the interior, each a spine for one mountain range. */
function ridgeWalks(mesh: Mesh, land: Uint8Array, coast: Int32Array, rng: RNG, ruggedness: number): { ridges: Point[][]; spurs: Point[][] } {
  const interior: number[] = [];
  for (let i = 0; i < mesh.n; i++) if (land[i] === 1 && coast[i]! >= 4) interior.push(i);
  if (interior.length < 10) return { ridges: [], spurs: [] };
  const want = 3 + Math.round(ruggedness * 2);
  const ridges: Point[][] = [];
  const spurs: Point[][] = [];
  const onLand = (p: Point): boolean => {
    const c = mesh.locate(p.x, p.y);
    return land[c] === 1 && coast[c]! >= 2;
  };
  for (let r = 0; r < want; r++) {
    let best: Point[] = [];
    let bestScore = -Infinity;
    for (let attempt = 0; attempt < 26; attempt++) {
      const c = interior[rng.int(interior.length)]!;
      const walk: Point[] = [{ x: mesh.x[c]!, y: mesh.y[c]! }];
      let heading = rng.range(0, Math.PI * 2);
      const curl = rng.gauss() * 0.035;
      const steps = rng.intRange(14, r === 0 ? 46 : 32);
      for (let s = 0; s < steps; s++) {
        heading += curl + rng.gauss() * 0.17;
        const p = walk[walk.length - 1]!;
        const q = { x: p.x + Math.cos(heading) * 12, y: p.y + Math.sin(heading) * 12 };
        if (!onLand(q)) break;
        walk.push(q);
      }
      let gap = 400;
      for (const other of ridges) {
        for (let i = 0; i < walk.length; i += 4) {
          for (let j = 0; j < other.length; j += 3) {
            gap = Math.min(gap, Math.hypot(walk[i]!.x - other[j]!.x, walk[i]!.y - other[j]!.y));
          }
        }
      }
      const score = Math.min(walk.length, r === 0 ? 40 : 26) * 12 + Math.min(gap, 170) * 1.8;
      if (score > bestScore) {
        bestScore = score;
        best = walk;
      }
    }
    if (best.length < 5) continue;
    ridges.push(best);
    for (let k = rng.intRange(4, 7); k < best.length - 3; k += rng.intRange(6, 10)) {
      const a = best[k - 1]!;
      const b = best[k + 1]!;
      let heading = Math.atan2(b.y - a.y, b.x - a.x) + (rng.chance(0.5) ? 1 : -1) * rng.range(0.7, 1.2);
      const spur: Point[] = [best[k]!];
      for (let s = rng.intRange(3, 6); s > 0; s--) {
        heading += rng.gauss() * 0.2;
        const p = spur[spur.length - 1]!;
        const q = { x: p.x + Math.cos(heading) * 11, y: p.y + Math.sin(heading) * 11 };
        if (!onLand(q)) break;
        spur.push(q);
      }
      if (spur.length > 2) spurs.push(spur);
    }
  }
  return { ridges, spurs };
}

function segmentField(px: number, py: number, line: readonly Point[]): { d: number; along: number } {
  let best = Infinity;
  let along = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(px - a.x - dx * t, py - a.y - dy * t);
    if (d < best) {
      best = d;
      along = i + t;
    }
  }
  return { d: best, along: along / Math.max(1, line.length - 1) };
}

function climate(
  mesh: Mesh, land: Uint8Array, elevation: Float64Array, wetness: number, rng: RNG,
): { rainfall: Float64Array; temperature: Float64Array } {
  const angle = rng.pick([0, Math.PI]) + rng.range(-0.5, 0.5);
  const wx = Math.cos(angle);
  const wy = Math.sin(angle);
  const n = mesh.n;
  const order = Array.from({ length: n }, (_, i) => i);
  const key = Float64Array.from(order, (i) => mesh.x[i]! * wx + mesh.y[i]! * wy);
  order.sort((a, b) => key[a]! - key[b]! || a - b);
  const moisture = new Float64Array(n).fill(1);
  const rain = new Float64Array(n);
  const noise = new ValueNoise(rng.fork('rain'));
  for (const i of order) {
    if (land[i] === 0) continue;
    let sum = 0;
    let weight = 0;
    let uplift = 0;
    for (let k = mesh.adjStart[i]!; k < mesh.adjStart[i + 1]!; k++) {
      const nb = mesh.adj[k]!;
      const w = key[i]! - key[nb]!;
      if (w <= 0) continue;
      sum += moisture[nb]! * w;
      uplift += Math.max(0, elevation[i]! - elevation[nb]!) * w;
      weight += w;
    }
    const m = weight > 0 ? sum / weight : 0.8;
    const lift = weight > 0 ? uplift / weight : 0;
    const fall = Math.min(0.5, 0.032 + lift * 1.6);
    rain[i] = m * fall;
    moisture[i] = m * (1 - fall) + 0.012;
  }
  // Two diffusion passes blur the single-file streaks of the sweep.
  let cur: Float64Array = rain;
  for (let pass = 0; pass < 3; pass++) {
    const next = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      if (land[i] === 0) continue;
      let s = cur[i]! * 2;
      let w = 2;
      for (let k = mesh.adjStart[i]!; k < mesh.adjStart[i + 1]!; k++) {
        const nb = mesh.adj[k]!;
        if (land[nb] === 0) continue;
        s += cur[nb]!;
        w++;
      }
      next[i] = s / w;
    }
    cur = next;
  }
  let mean = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (land[i] === 1) {
      mean += cur[i]!;
      count++;
    }
  }
  mean /= Math.max(1, count);
  const rainfall = new Float64Array(n);
  const temperature = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const patch = 1 + 0.45 * noise.fbm(mesh.x[i]! / 150, mesh.y[i]! / 150, 3);
    rainfall[i] = land[i] === 1 ? (0.35 + 0.65 * Math.min(2.5, cur[i]! / mean)) * patch * (0.45 + 1.1 * wetness) : 0;
    temperature[i] = 0.25 + 0.6 * (mesh.y[i]! / MAP_HEIGHT) - elevation[i]! * 0.45 + 0.1 * noise.fbm(mesh.x[i]! / 200 + 40, mesh.y[i]! / 200, 2);
  }
  return { rainfall, temperature };
}

export function buildTerrain(mesh: Mesh, options: HachureOptions, rng: RNG): Terrain {
  const n = mesh.n;
  const { cores, outliers } = continents(rng.fork('continents'));
  const shape = new ValueNoise(rng.fork('shape'));
  const warp = new ValueNoise(rng.fork('warp'));
  const gulf = new ValueNoise(rng.fork('gulf'));
  const detail = new ValueNoise(rng.fork('detail'));
  const title = rng.pick([[0, 0], [1, 0], [0, 1], [1, 1]] as const);
  const rugged = 0.6 + 0.8 * options.ruggedness;
  const height = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = mesh.x[i]!;
    const y = mesh.y[i]!;
    const wx = x + 95 * warp.fbm(x / 250, y / 250, 4);
    const wy = y + 95 * warp.fbm(x / 250 + 31, y / 250 + 17, 4);
    let mask = -1.1;
    for (const e of cores) {
      const v = inside(e, wx, wy);
      const k = 0.14;
      const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (v - mask)) / k));
      mask = mask * (1 - h) + v * h + k * h * (1 - h);
    }
    for (const e of outliers) mask = Math.max(mask, inside(e, wx, wy) * 0.45 + 0.02);
    mask = Math.max(mask, -1.1);
    let h = mask * 1.1 + 0.8 * shape.fbm(wx / 235, wy / 235, 5, 2.03, 0.52);
    // Gulfs and straits follow the zero line of a slow noise.
    const g = gulf.fbm(wx / 270, wy / 270, 2);
    h -= 0.3 * Math.exp(-((g / 0.075) ** 2));
    // High-frequency roughness acts where the land meets the sea.
    h += 0.23 * rugged * detail.fbm(x / 46, y / 46, 3);
    const d = edgeDistance(x, y);
    // The margin itself is ragged, so land never runs along it in a straight line.
    const shore = SEA_MARGIN + 74 * (0.5 + 1.2 * warp.fbm(x / 95 + 90, y / 95 + 55, 3));
    h -= 1.5 * (1 - smooth(shore - 40, shore + 90, d));
    // Keep one corner open for the cartouche.
    const cornerX = Math.abs(x - title[0] * MAP_WIDTH) / 372;
    const cornerY = Math.abs(y - title[1] * MAP_HEIGHT) / 300;
    h -= 1.8 * (1 - smooth(0.94, 1.3, (cornerX ** 4 + cornerY ** 4) ** 0.25));
    height[i] = d < SEA_MARGIN ? -9 : h;
  }
  const reach = Array.from({ length: n }, (_, i) => i).filter((i) => height[i]! > -8);
  const sorted = reach.map((i) => height[i]!).sort((a, b) => b - a);
  const wanted = Math.max(1, Math.min(sorted.length - 1, Math.round(sorted.length * options.land)));
  const seaLevel = sorted[wanted]!;
  const land = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    height[i] = height[i]! - seaLevel;
    land[i] = height[i]! > 0 ? 1 : 0;
  }
  const raw = Uint8Array.from(land);
  tidy(mesh, land, height, rng.fork('tidy'));

  const coastDistance = cellDistance(mesh, (c) => land[c] === 0);
  const { ridges, spurs } = ridgeWalks(mesh, land, coastDistance, rng.fork('ridges'), options.ruggedness);
  const ridgeNoise = new ValueNoise(rng.fork('ridge-noise'));
  const basins: { x: number; y: number; r: number }[] = [];
  const basinRng = rng.fork('basins');
  for (let attempt = 0; attempt < 300 && basins.length < 4; attempt++) {
    const c = basinRng.int(n);
    if (land[c] === 0 || coastDistance[c]! < 5) continue;
    const p = { x: mesh.x[c]!, y: mesh.y[c]!, r: basinRng.range(17, 30) };
    if (basins.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < 190)) continue;
    basins.push(p);
  }
  const elevation = new Float64Array(n);
  const cellNoise = rng.fork('cell');
  for (let i = 0; i < n; i++) {
    const jitter = cellNoise.range(-1, 1);
    if (land[i] === 0) {
      elevation[i] = Math.min(-0.001, height[i]! * 0.2);
      continue;
    }
    const x = mesh.x[i]!;
    const y = mesh.y[i]!;
    let spine = 0;
    [...ridges, ...spurs].forEach((line, r) => {
      const { d, along } = segmentField(x, y, line);
      const spur = r >= ridges.length;
      const width = spur ? 19 : 33;
      if (d > width * 3) return;
      const ends = spur ? 1 - 0.45 * along : 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, Math.max(0, along * 0.9 + 0.05)));
      const passes = 0.82 + 0.3 * ridgeNoise.noise2(along * 7 + r * 13, r * 5.5);
      const v = Math.exp(-((d / width) ** 2)) * ends * passes * (spur ? 0.72 : 1);
      spine = Math.max(spine, v);
    });
    const inland = Math.min(1, coastDistance[i]! / 14);
    let e = 0.012 + 0.05 * inland + 0.08 * smooth(0, 0.5, height[i]!) + 0.17 * inland * (shape.fbm(x / 130 + 70, y / 130, 4, 2.1, 0.45) + 0.45);
    e += 0.8 * rugged * spine * (0.7 + 0.3 * (ridgeNoise.fbm(x / 40, y / 40, 3) + 0.5));
    for (const b of basins) e -= 0.2 * Math.exp(-((Math.hypot(x - b.x, (y - b.y) * 1.25) / b.r) ** 2));
    if (raw[i] === 0) e *= 0.5;
    elevation[i] = Math.max(0.003, e) + jitter * 0.0025 * Math.min(1, coastDistance[i]! / 3) + Math.max(0, coastDistance[i]!) * 0.0005;
  }
  const { rainfall, temperature } = climate(mesh, land, elevation, options.wetness, rng.fork('climate'));
  let landCount = 0;
  for (let i = 0; i < n; i++) landCount += land[i]!;
  return { land, elevation, seaLevel, coastDistance, rainfall, temperature, ridges, landShare: landCount / reach.length };
}
