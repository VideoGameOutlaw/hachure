import { triangulate } from './delaunay.ts';
import { RNG } from './rng.ts';
import { MAP_HEIGHT, MAP_WIDTH, type Mesh, type Point } from './types.ts';

const TARGET_CELLS = 7600;
const SNAP = 200;

/** Bridson's Poisson-disc sampling over the sheet. */
export function poissonDisc(width: number, height: number, radius: number, rng: RNG): Point[] {
  const cell = radius / Math.SQRT2;
  const gw = Math.ceil(width / cell);
  const gh = Math.ceil(height / cell);
  const grid = new Int32Array(gw * gh).fill(-1);
  const points: Point[] = [];
  const active: number[] = [];
  const add = (x: number, y: number): void => {
    grid[Math.min(gh - 1, Math.floor(y / cell)) * gw + Math.min(gw - 1, Math.floor(x / cell))] = points.length;
    active.push(points.length);
    points.push({ x, y });
  };
  const fits = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const gx = Math.floor(x / cell);
    const gy = Math.floor(y / cell);
    for (let yy = Math.max(0, gy - 2); yy <= Math.min(gh - 1, gy + 2); yy++) {
      for (let xx = Math.max(0, gx - 2); xx <= Math.min(gw - 1, gx + 2); xx++) {
        const id = grid[yy * gw + xx]!;
        if (id < 0) continue;
        const p = points[id]!;
        if ((p.x - x) ** 2 + (p.y - y) ** 2 < radius * radius) return false;
      }
    }
    return true;
  };
  add(width * rng.range(0.4, 0.6), height * rng.range(0.4, 0.6));
  while (active.length > 0) {
    const which = rng.int(active.length);
    const p = points[active[which]!]!;
    let placed = false;
    for (let attempt = 0; attempt < 24; attempt++) {
      const angle = rng.range(0, Math.PI * 2);
      const distance = radius * Math.sqrt(rng.range(1, 4));
      const x = p.x + Math.cos(angle) * distance;
      const y = p.y + Math.sin(angle) * distance;
      if (fits(x, y)) {
        add(x, y);
        placed = true;
        break;
      }
    }
    if (!placed) {
      active[which] = active[active.length - 1]!;
      active.pop();
    }
  }
  return points;
}

function boundaryRing(width: number, height: number, gap: number): Point[] {
  const ring: Point[] = [];
  const x0 = -gap;
  const y0 = -gap;
  const w = width + 2 * gap;
  const h = height + 2 * gap;
  const nx = Math.round(w / gap);
  const ny = Math.round(h / gap);
  for (let i = 0; i < nx; i++) {
    ring.push({ x: x0 + (w * i) / nx, y: y0 });
    ring.push({ x: x0 + w - (w * i) / nx, y: y0 + h });
  }
  for (let i = 0; i < ny; i++) {
    ring.push({ x: x0 + w, y: y0 + (h * i) / ny });
    ring.push({ x: x0, y: y0 + h - (h * i) / ny });
  }
  return ring;
}

function circumcentre(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): Point {
  const bxr = bx - ax;
  const byr = by - ay;
  const cxr = cx - ax;
  const cyr = cy - ay;
  const d = 2 * (bxr * cyr - byr * cxr);
  const b2 = bxr * bxr + byr * byr;
  const c2 = cxr * cxr + cyr * cyr;
  return { x: ax + (cyr * b2 - byr * c2) / d, y: ay + (bxr * c2 - cxr * b2) / d };
}

function buildTopology(sites: Point[], boundaryFrom: number): Mesh {
  const n = sites.length;
  const snapped = sites.map((p) => ({ x: Math.round(p.x * SNAP), y: Math.round(p.y * SNAP) }));
  const tri = triangulate(snapped).triangles;
  const x = Float64Array.from(snapped, (p) => p.x / SNAP);
  const y = Float64Array.from(snapped, (p) => p.y / SNAP);
  const triCount = tri.count;
  const triangles = new Int32Array(triCount * 3);
  const circX = new Float64Array(triCount);
  const circY = new Float64Array(triCount);
  const a: number[] = [];
  const b: number[] = [];
  const left: number[] = [];
  const right: number[] = [];
  const found = new Map<number, number>();
  for (let t = 0; t < triCount; t++) {
    const v = [tri.A[t]!, tri.B[t]!, tri.C[t]!];
    const c = circumcentre(x[v[0]!]!, y[v[0]!]!, x[v[1]!]!, y[v[1]!]!, x[v[2]!]!, y[v[2]!]!);
    circX[t] = c.x;
    circY[t] = c.y;
    for (let k = 0; k < 3; k++) {
      triangles[t * 3 + k] = v[k]!;
      const u = v[k]!;
      const w = v[(k + 1) % 3]!;
      const key = u < w ? u * n + w : w * n + u;
      const e = found.get(key);
      if (e === undefined) {
        found.set(key, a.length);
        a.push(u);
        b.push(w);
        left.push(t);
        right.push(-1);
      } else {
        right[e] = t;
      }
    }
  }
  const edgeCount = a.length;
  const adjStart = new Int32Array(n + 1);
  for (let e = 0; e < edgeCount; e++) {
    adjStart[a[e]! + 1]!++;
    adjStart[b[e]! + 1]!++;
  }
  for (let i = 0; i < n; i++) adjStart[i + 1]! += adjStart[i]!;
  const fill = adjStart.slice(0, n);
  const adj = new Int32Array(edgeCount * 2);
  const adjEdge = new Int32Array(edgeCount * 2);
  let total = 0;
  let counted = 0;
  for (let e = 0; e < edgeCount; e++) {
    const u = a[e]!;
    const w = b[e]!;
    adj[fill[u]!] = w;
    adjEdge[fill[u]!++] = e;
    adj[fill[w]!] = u;
    adjEdge[fill[w]!++] = e;
    if (u < boundaryFrom && w < boundaryFrom) {
      total += Math.hypot(x[u]! - x[w]!, y[u]! - y[w]!);
      counted++;
    }
  }
  const boundary = new Uint8Array(n);
  for (let i = boundaryFrom; i < n; i++) boundary[i] = 1;
  let last = 0;
  // The nearest site is found by walking downhill on distance over the
  // Delaunay graph, which cannot get stuck in a local minimum.
  const locate = (px: number, py: number): number => {
    let cur = last;
    let best = (x[cur]! - px) ** 2 + (y[cur]! - py) ** 2;
    for (;;) {
      let next = -1;
      for (let k = adjStart[cur]!; k < adjStart[cur + 1]!; k++) {
        const nb = adj[k]!;
        const d = (x[nb]! - px) ** 2 + (y[nb]! - py) ** 2;
        if (d < best) {
          best = d;
          next = nb;
        }
      }
      if (next < 0) break;
      cur = next;
    }
    last = cur;
    return cur;
  };
  return {
    n, x, y, adjStart, adj, adjEdge, edgeCount,
    edgeA: Int32Array.from(a),
    edgeB: Int32Array.from(b),
    edgeL: Int32Array.from(left),
    edgeR: Int32Array.from(right),
    triCount, triangles, circX, circY,
    meanSpacing: total / Math.max(1, counted),
    boundary,
    locate,
  };
}

/** One Lloyd step: move every interior site to the centroid of its cell. */
function relax(mesh: Mesh): Point[] {
  const { n, x, y } = mesh;
  const area = new Float64Array(n);
  const cx = new Float64Array(n);
  const cy = new Float64Array(n);
  for (let e = 0; e < mesh.edgeCount; e++) {
    const l = mesh.edgeL[e]!;
    const r = mesh.edgeR[e]!;
    if (l < 0 || r < 0) continue;
    const lx = mesh.circX[l]!;
    const ly = mesh.circY[l]!;
    const rx = mesh.circX[r]!;
    const ry = mesh.circY[r]!;
    for (const s of [mesh.edgeA[e]!, mesh.edgeB[e]!]) {
      const t = Math.abs((lx - x[s]!) * (ry - y[s]!) - (ly - y[s]!) * (rx - x[s]!)) / 2;
      area[s]! += t;
      cx[s]! += (t * (x[s]! + lx + rx)) / 3;
      cy[s]! += (t * (y[s]! + ly + ry)) / 3;
    }
  }
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    if (mesh.boundary[i] === 1 || area[i]! < 1e-6) out.push({ x: x[i]!, y: y[i]! });
    else {
      out.push({
        x: Math.max(1, Math.min(MAP_WIDTH - 1, cx[i]! / area[i]!)),
        y: Math.max(1, Math.min(MAP_HEIGHT - 1, cy[i]! / area[i]!)),
      });
    }
  }
  return out;
}

export function buildMesh(rng: RNG): Mesh {
  const radius = Math.sqrt((0.69 * MAP_WIDTH * MAP_HEIGHT) / TARGET_CELLS);
  const interior = poissonDisc(MAP_WIDTH, MAP_HEIGHT, radius, rng);
  const ring = boundaryRing(MAP_WIDTH, MAP_HEIGHT, radius);
  const first = buildTopology([...interior, ...ring], interior.length);
  return buildTopology(relax(first), interior.length);
}
