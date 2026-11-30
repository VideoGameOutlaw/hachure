import type { Mesh, Point } from './types.ts';

/** Deterministic hash of three integers to [0, 1). */
export function hash01(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const ROUGHNESS = 0.3;

function lerp(p: Point, q: Point, t: number): Point {
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

/**
 * Subdivide the dual edge p-q inside the quadrilateral p-a-q-b, where a and b
 * are the two sites it separates. Such quadrilaterals tile the plane, and each
 * child quadrilateral is cut off from its sibling by the line through the
 * displaced midpoint parallel to a-b, so two edges can never cross.
 */
function subdivide(p: Point, q: Point, a: Point, b: Point, level: number, e: number, id: number, out: Point[]): void {
  if (level === 0) {
    out.push(q);
    return;
  }
  const mid = lerp(p, q, 0.5 + (hash01(e, id, 2) - 0.5) * 0.2);
  const r = (hash01(e, id, 1) - 0.5) * 2 * ROUGHNESS;
  const m = r > 0 ? lerp(mid, a, r) : lerp(mid, b, -r);
  subdivide(p, m, lerp(p, a, 0.5), lerp(p, b, 0.5), level - 1, e, id * 2, out);
  subdivide(m, q, lerp(q, a, 0.5), lerp(q, b, 0.5), level - 1, e, id * 2 + 1, out);
}

function crosses(p: Point, q: Point, a: Point, b: Point): boolean {
  const s1 = (q.x - p.x) * (a.y - p.y) - (q.y - p.y) * (a.x - p.x);
  const s2 = (q.x - p.x) * (b.y - p.y) - (q.y - p.y) * (b.x - p.x);
  const s3 = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  const s4 = (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
  return s1 * s2 < 0 && s3 * s4 < 0;
}

/** Points of dual edge e from edgeL to edgeR, both ends included. */
export function dualPolyline(mesh: Mesh, e: number): Point[] {
  const l = mesh.edgeL[e]!;
  const r = mesh.edgeR[e]!;
  if (l < 0 || r < 0) return [];
  const p = { x: mesh.circX[l]!, y: mesh.circY[l]! };
  const q = { x: mesh.circX[r]!, y: mesh.circY[r]! };
  const a = { x: mesh.x[mesh.edgeA[e]!]!, y: mesh.y[mesh.edgeA[e]!]! };
  const b = { x: mesh.x[mesh.edgeB[e]!]!, y: mesh.y[mesh.edgeB[e]!]! };
  const out = [p];
  const length = Math.hypot(p.x - q.x, p.y - q.y);
  // Only a convex quadrilateral is safe to subdivide.
  const level = !crosses(p, q, a, b) || length < 2 ? 0 : length < 5 ? 1 : 2;
  subdivide(p, q, a, b, level, e, 1, out);
  return out;
}

/** Middle of a dual edge as drawn. Rivers meet the shore exactly here. */
export function dualMidpoint(mesh: Mesh, e: number): Point {
  const line = dualPolyline(mesh, e);
  if (line.length % 2 === 1) return line[(line.length - 1) / 2]!;
  return lerp(line[line.length / 2 - 1]!, line[line.length / 2]!, 0.5);
}

export function edgeBetween(mesh: Mesh, a: number, b: number): number {
  for (let k = mesh.adjStart[a]!; k < mesh.adjStart[a + 1]!; k++) if (mesh.adj[k] === b) return mesh.adjEdge[k]!;
  return -1;
}

export interface Loop {
  edges: number[];
  points: Point[];
}

/**
 * Half-edge walk around the region of cells where inside(cell) is true. Every
 * dual edge between inside and outside is directed so the region lies on its
 * right hand side, and at each dual vertex there is exactly one way out, since
 * a triangle has three corners. The loops are therefore closed and disjoint.
 */
export function regionLoops(mesh: Mesh, inside: (cell: number) => boolean): Loop[] {
  const next = new Map<number, number>();
  const ends = new Map<number, [number, boolean]>();
  for (let e = 0; e < mesh.edgeCount; e++) {
    const a = inside(mesh.edgeA[e]!);
    const b = inside(mesh.edgeB[e]!);
    if (a === b) continue;
    const l = mesh.edgeL[e]!;
    const r = mesh.edgeR[e]!;
    if (l < 0 || r < 0) continue;
    const from = a ? l : r;
    ends.set(e, [a ? r : l, a]);
    next.set(from, e);
  }
  const used = new Set<number>();
  const loops: Loop[] = [];
  for (const startEdge of ends.keys()) {
    if (used.has(startEdge)) continue;
    const edges: number[] = [];
    const points: Point[] = [];
    let e = startEdge;
    let closed = false;
    for (;;) {
      used.add(e);
      edges.push(e);
      const [to, forward] = ends.get(e)!;
      const line = dualPolyline(mesh, e);
      if (!forward) line.reverse();
      for (let k = 0; k < line.length - 1; k++) points.push(line[k]!);
      const following = next.get(to);
      if (following === undefined) break;
      if (following === startEdge) {
        closed = true;
        break;
      }
      if (used.has(following)) break;
      e = following;
    }
    if (closed) loops.push({ edges, points });
  }
  return loops;
}

/** Chain an arbitrary set of dual edges into polylines, split at junctions. */
export function chainEdges(mesh: Mesh, selected: readonly number[]): Loop[] {
  const at = new Map<number, number[]>();
  const push = (v: number, e: number): void => {
    const list = at.get(v);
    if (list === undefined) at.set(v, [e]);
    else list.push(e);
  };
  for (const e of selected) {
    push(mesh.edgeL[e]!, e);
    push(mesh.edgeR[e]!, e);
  }
  const used = new Set<number>();
  const chains: Loop[] = [];
  const walk = (start: number, first: number): void => {
    const edges: number[] = [];
    const points: Point[] = [];
    let v = start;
    let e = first;
    for (;;) {
      used.add(e);
      edges.push(e);
      const line = dualPolyline(mesh, e);
      const forward = mesh.edgeL[e] === v;
      if (!forward) line.reverse();
      for (let k = points.length === 0 ? 0 : 1; k < line.length; k++) points.push(line[k]!);
      v = forward ? mesh.edgeR[e]! : mesh.edgeL[e]!;
      const options = at.get(v)!;
      if (options.length !== 2 || v === start) break;
      const other = options[0] === e ? options[1]! : options[0]!;
      if (used.has(other)) break;
      e = other;
    }
    chains.push({ edges, points });
  };
  for (const [v, list] of at) {
    if (list.length === 2) continue;
    for (const e of list) if (!used.has(e)) walk(v, e);
  }
  for (const e of selected) if (!used.has(e)) walk(mesh.edgeL[e]!, e);
  return chains;
}

export function chaikin(points: readonly Point[], rounds: number, closed: boolean): Point[] {
  let cur = points.slice();
  for (let round = 0; round < rounds; round++) {
    if (cur.length < 3) break;
    const next: Point[] = [];
    const count = closed ? cur.length : cur.length - 1;
    if (!closed) next.push(cur[0]!);
    for (let i = 0; i < count; i++) {
      const a = cur[i]!;
      const b = cur[(i + 1) % cur.length]!;
      if (closed || i > 0) next.push(lerp(a, b, 0.25));
      if (closed || i < count - 1) next.push(lerp(a, b, 0.75));
    }
    if (!closed) next.push(cur[cur.length - 1]!);
    cur = next;
  }
  return cur;
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** True when the closed polygon has no proper self intersection. */
export function isSimple(points: readonly Point[]): boolean {
  const n = points.length;
  if (n < 3) return false;
  const size = 12;
  const buckets = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % n]!;
    const x0 = Math.floor(Math.min(a.x, b.x) / size);
    const x1 = Math.floor(Math.max(a.x, b.x) / size);
    const y0 = Math.floor(Math.min(a.y, b.y) / size);
    const y1 = Math.floor(Math.max(a.y, b.y) / size);
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        const key = yy * 4096 + xx;
        const list = buckets.get(key);
        if (list === undefined) {
          buckets.set(key, [i]);
          continue;
        }
        for (const j of list) {
          if (segmentsCross(a, b, points[j]!, points[(j + 1) % n]!)) return false;
        }
        list.push(i);
      }
    }
  }
  return true;
}

/** Drop points that lie within tolerance of the line through their kept neighbours. */
export function thin(points: readonly Point[], tolerance: number): Point[] {
  const out: Point[] = [points[0]!];
  let skipped: Point[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    const a = out[out.length - 1]!;
    const b = points[i + 1]!;
    skipped.push(points[i]!);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const far = skipped.some((p) => Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / length > tolerance);
    if (far) {
      out.push(points[i]!);
      skipped = [];
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

/** Round a closed loop, backing off rather than ever letting it cross itself. */
export function smoothLoop(points: readonly Point[]): Point[] {
  for (let rounds = 2; rounds > 0; rounds--) {
    const smooth = thin(chaikin(points, rounds, true), 0.09);
    if (isSimple(smooth)) return smooth;
  }
  return points.slice();
}

/** Catmull-Rom sampling; ghost controls the end tangent. */
export function catmullRom(points: readonly Point[], step: number, ghost: Point | null): { points: Point[]; at: number[] } {
  const out: Point[] = [];
  const at: number[] = [];
  const n = points.length;
  for (let i = 0; i < n - 1; i++) {
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p0 = points[i - 1] ?? { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y };
    const p3 = points[i + 2] ?? ghost ?? { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y };
    const pieces = Math.max(1, Math.round(Math.hypot(p1.x - p2.x, p1.y - p2.y) / step));
    for (let k = 0; k < pieces; k++) {
      const t = k / pieces;
      const t2 = t * t;
      const t3 = t2 * t;
      const c = (a: number, b: number, cc: number, d: number): number =>
        0.5 * (2 * b + (cc - a) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (3 * b - a - 3 * cc + d) * t3);
      out.push({ x: c(p0.x, p1.x, p2.x, p3.x), y: c(p0.y, p1.y, p2.y, p3.y) });
      at.push(i + t);
    }
  }
  out.push(points[n - 1]!);
  at.push(n - 1);
  return { points: out, at };
}
