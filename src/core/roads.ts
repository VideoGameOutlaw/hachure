import { chaikin, dualMidpoint, edgeBetween, thin } from './geometry.ts';
import { MinHeap } from './heap.ts';
import { relaxLine } from './rivers.ts';
import type { City, Hydrology, Mesh, Point, Road, Terrain } from './types.ts';

function findPath(
  mesh: Mesh, terrain: Terrain, hydro: Hydrology, built: Set<number>, from: number, to: number,
): number[] | null {
  const best = new Map<number, number>([[from, 0]]);
  const prev = new Map<number, number>();
  const heap = new MinHeap();
  // The reuse discount bounds the cheapest possible step, so the heuristic
  // scaled by it never overestimates.
  const h = (c: number): number => 0.4 * Math.hypot(mesh.x[c]! - mesh.x[to]!, mesh.y[c]! - mesh.y[to]!);
  heap.push(h(from), from);
  const closed = new Set<number>();
  for (;;) {
    const top = heap.pop();
    if (top === null) return null;
    const c = top.value;
    if (c === to) break;
    if (closed.has(c)) continue;
    closed.add(c);
    for (let k = mesh.adjStart[c]!; k < mesh.adjStart[c + 1]!; k++) {
      const nb = mesh.adj[k]!;
      if (terrain.land[nb] === 0 || hydro.lakeOf[nb]! >= 0 || closed.has(nb)) continue;
      const d = Math.hypot(mesh.x[nb]! - mesh.x[c]!, mesh.y[nb]! - mesh.y[c]!);
      const climb = Math.abs(hydro.elevation[nb]! - hydro.elevation[c]!);
      let w = d * (1 + climb * 22 + Math.max(0, hydro.elevation[nb]! - 0.22) * 9);
      if (terrain.coastDistance[nb] === 1) w += d * 0.25;
      if (built.has(mesh.adjEdge[k]!)) w = Math.max(d * 0.4, w * 0.4);
      const next = best.get(c)! + w;
      if (next < (best.get(nb) ?? Infinity)) {
        best.set(nb, next);
        prev.set(nb, c);
        heap.push(next + h(nb), nb);
      }
    }
  }
  const path = [to];
  for (let c = to; c !== from;) {
    c = prev.get(c)!;
    path.push(c);
  }
  return path.reverse();
}

export function buildRoads(mesh: Mesh, terrain: Terrain, hydro: Hydrology, cities: readonly City[]): Road[] {
  const links: { a: City; b: City; d: number }[] = [];
  for (const a of cities) {
    for (const b of cities) {
      if (a.id < b.id) links.push({ a, b, d: Math.hypot(a.x - b.x, a.y - b.y) });
    }
  }
  links.sort((p, q) => p.d - q.d || p.a.id - q.a.id || p.b.id - q.b.id);
  const group = cities.map((c) => c.id);
  const find = (i: number): number => {
    while (group[i] !== i) i = group[i]!;
    return i;
  };
  const built = new Map<number, boolean>();
  const builtKeys = new Set<number>();
  const degree = new Map<number, number>();
  const lay = (link: { a: City; b: City }): void => {
    const path = findPath(mesh, terrain, hydro, builtKeys, link.a.cell, link.b.cell);
    if (path === null) return;
    const major = link.a.rank + link.b.rank <= 3;
    let length = 0;
    for (let i = 1; i < path.length; i++) {
      length += Math.hypot(mesh.x[path[i]!]! - mesh.x[path[i - 1]!]!, mesh.y[path[i]!]! - mesh.y[path[i - 1]!]!);
    }
    if (length > 3.2 * Math.hypot(link.a.x - link.b.x, link.a.y - link.b.y)) return;
    for (let i = 1; i < path.length; i++) {
      const e = edgeBetween(mesh, path[i - 1]!, path[i]!);
      built.set(e, (built.get(e) ?? false) || major);
      builtKeys.add(e);
    }
    group[find(link.a.id)] = find(link.b.id);
    degree.set(link.a.id, (degree.get(link.a.id) ?? 0) + 1);
    degree.set(link.b.id, (degree.get(link.b.id) ?? 0) + 1);
  };
  for (const link of links) if (link.d < 300 && find(link.a.id) !== find(link.b.id)) lay(link);
  for (const link of links) {
    if (link.d > 150 || (link.a.rank === 3 && link.b.rank === 3)) continue;
    if ((degree.get(link.a.id) ?? 0) < 2 || (degree.get(link.b.id) ?? 0) < 2) lay(link);
  }

  // Union the paths into one graph and cut it at towns and junctions, so a
  // stretch shared by several routes is drawn exactly once.
  const at = new Map<number, number[]>();
  for (const e of built.keys()) {
    for (const c of [mesh.edgeA[e]!, mesh.edgeB[e]!]) {
      const list = at.get(c);
      if (list === undefined) at.set(c, [e]);
      else list.push(e);
    }
  }
  const town = new Set(cities.map((c) => c.cell));
  const node = (c: number): boolean => town.has(c) || at.get(c)!.length !== 2;
  const used = new Set<number>();
  const roads: Road[] = [];
  for (const [start, list] of at) {
    if (!node(start)) continue;
    for (const first of list) {
      if (used.has(first)) continue;
      const cells = [start];
      const edges: number[] = [];
      let e = first;
      let c = start;
      let major = true;
      for (;;) {
        used.add(e);
        edges.push(e);
        major = major && built.get(e)!;
        c = mesh.edgeA[e] === c ? mesh.edgeB[e]! : mesh.edgeA[e]!;
        cells.push(c);
        if (node(c)) break;
        const pair = at.get(c)!;
        e = pair[0] === e ? pair[1]! : pair[0]!;
      }
      // Passing through the dual midpoints keeps the line inside its own cells.
      const raw: Point[] = [];
      cells.forEach((cell, i) => {
        if (i > 0) raw.push(dualMidpoint(mesh, edges[i - 1]!));
        raw.push({ x: mesh.x[cell]!, y: mesh.y[cell]! });
      });
      roads.push({ points: thin(chaikin(relaxLine(raw, 3), 2, false), 0.09), cells, major });
    }
  }
  return roads;
}
