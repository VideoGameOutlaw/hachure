import { MinHeap } from './heap.ts';
import { regionLoops, smoothLoop } from './geometry.ts';
import { components } from './terrain.ts';
import type { Hydrology, Lake, Mesh, Terrain } from './types.ts';

const EPSILON = 1e-6;
const LAKE_DEPTH = 0.02;
const LAKE_MIN = 4;
const LAKE_MAX = 60;
const MAX_LAKES = 5;
/** Upstream rain, in units of one average cell, that makes a visible river. */
const RIVER_THRESHOLD = 5;

/**
 * Barnes priority-flood with epsilon. Cells leave the queue in order of their
 * spill height, so every land cell ends strictly above the cell that reached it.
 */
export function priorityFlood(mesh: Mesh, land: Uint8Array, elevation: Float64Array): Float64Array {
  const filled = new Float64Array(mesh.n);
  const seen = new Uint8Array(mesh.n);
  const heap = new MinHeap();
  for (let i = 0; i < mesh.n; i++) {
    if (land[i] === 1) continue;
    seen[i] = 1;
    filled[i] = elevation[i]!;
    heap.push(0, i);
  }
  for (;;) {
    const top = heap.pop();
    if (top === null) break;
    const c = top.value;
    const level = land[c] === 1 ? filled[c]! : 0;
    for (let k = mesh.adjStart[c]!; k < mesh.adjStart[c + 1]!; k++) {
      const nb = mesh.adj[k]!;
      if (seen[nb] === 1) continue;
      seen[nb] = 1;
      filled[nb] = Math.max(elevation[nb]!, level + EPSILON);
      heap.push(filled[nb]!, nb);
    }
  }
  return filled;
}

/** Steepest way down on the filled surface. Sea cells have no receiver. */
function lowestNeighbours(mesh: Mesh, land: Uint8Array, filled: Float64Array): Int32Array {
  const receiver = new Int32Array(mesh.n).fill(-1);
  for (let i = 0; i < mesh.n; i++) {
    if (land[i] === 0) continue;
    let best = land[i] === 1 ? filled[i]! : 0;
    for (let k = mesh.adjStart[i]!; k < mesh.adjStart[i + 1]!; k++) {
      const nb = mesh.adj[k]!;
      const h = land[nb] === 1 ? filled[nb]! : 0;
      if (h < best) {
        best = h;
        receiver[i] = nb;
      }
    }
  }
  return receiver;
}

/** Upstream-first order by counting donors (Kahn), so it also proves acyclicity. */
function topological(mesh: Mesh, land: Uint8Array, receiver: Int32Array): Int32Array {
  const donors = new Int32Array(mesh.n);
  let total = 0;
  for (let i = 0; i < mesh.n; i++) {
    if (land[i] === 0) continue;
    total++;
    donors[receiver[i]!]!++;
  }
  const order = new Int32Array(total);
  let tail = 0;
  for (let i = 0; i < mesh.n; i++) if (land[i] === 1 && donors[i] === 0) order[tail++] = i;
  for (let head = 0; head < tail; head++) {
    const r = receiver[order[head]!]!;
    if (land[r] === 1 && --donors[r]! === 0) order[tail++] = r;
  }
  if (tail !== total) throw new Error('drainage contains a cycle');
  return order;
}

function accumulate(mesh: Mesh, order: Int32Array, receiver: Int32Array, rainfall: Float64Array): Float64Array {
  const flux = Float64Array.from(rainfall);
  for (const c of order) flux[receiver[c]!]! += flux[c]!;
  return flux;
}

function findLakes(
  mesh: Mesh, land: Uint8Array, elevation: Float64Array, filled: Float64Array, receiver: Int32Array,
): { lakes: Lake[]; lakeOf: Int32Array } {
  const lakeOf = new Int32Array(mesh.n).fill(-1);
  const wet = components(mesh, (c) => land[c] === 1 && filled[c]! - elevation[c]! > EPSILON * 400);
  const coastal = (c: number): boolean => {
    for (let k = mesh.adjStart[c]!; k < mesh.adjStart[c + 1]!; k++) if (land[mesh.adj[k]!] === 0) return true;
    return false;
  };
  const lakes: Lake[] = [];
  for (const cells of wet) {
    if (lakes.length >= MAX_LAKES || cells.length < LAKE_MIN || cells.length > LAKE_MAX) continue;
    if (!cells.some((c) => filled[c]! - elevation[c]! > LAKE_DEPTH) || cells.some(coastal)) continue;
    const id = lakes.length;
    for (const c of cells) lakeOf[c] = id;
    // The spill cell is the lowest; everything else in the lake drains to it.
    let outlet = cells[0]!;
    for (const c of cells) if (filled[c]! < filled[outlet]!) outlet = c;
    let exit = -1;
    for (let k = mesh.adjStart[outlet]!; k < mesh.adjStart[outlet + 1]!; k++) {
      const nb = mesh.adj[k]!;
      if (lakeOf[nb] !== id && filled[nb]! < filled[outlet]! && (exit < 0 || filled[nb]! < filled[exit]!)) exit = nb;
    }
    receiver[outlet] = exit;
    const queue = [outlet];
    const reached = new Set(queue);
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q]!;
      for (let k = mesh.adjStart[c]!; k < mesh.adjStart[c + 1]!; k++) {
        const nb = mesh.adj[k]!;
        if (lakeOf[nb] !== id || reached.has(nb)) continue;
        reached.add(nb);
        receiver[nb] = c;
        queue.push(nb);
      }
    }
    const loops = regionLoops(mesh, (c) => lakeOf[c] === id).map((l) => smoothLoop(l.points));
    lakes.push({ id, cells, outlet, loops, name: '' });
  }
  return { lakes, lakeOf };
}

export function buildHydrology(mesh: Mesh, terrain: Terrain, erosion: number): Hydrology {
  const { land, rainfall } = terrain;
  const elevation = Float64Array.from(terrain.elevation);
  let filled = priorityFlood(mesh, land, elevation);
  for (let round = 0; round < 3; round++) {
    const receiver = lowestNeighbours(mesh, land, filled);
    const order = topological(mesh, land, receiver);
    const flux = accumulate(mesh, order, receiver, rainfall);
    // Implicit-style stream power, mouth first: a cell may be cut towards its
    // receiver but never below it. Cells under standing water are left alone.
    for (let k = order.length - 1; k >= 0; k--) {
      const c = order[k]!;
      if (filled[c]! > elevation[c]!) continue;
      const r = receiver[c]!;
      const base = land[r] === 1 ? Math.max(elevation[r]!, 0) : 0;
      const factor = Math.min(0.6, erosion * 0.06 * Math.sqrt(flux[c]!));
      const drop = elevation[c]! - base;
      if (drop > 0) elevation[c] = elevation[c]! - drop * factor;
    }
    filled = priorityFlood(mesh, land, elevation);
  }
  const receiver = lowestNeighbours(mesh, land, filled);
  const { lakes, lakeOf } = findLakes(mesh, land, elevation, filled, receiver);
  const order = topological(mesh, land, receiver);
  const flux = accumulate(mesh, order, receiver, rainfall);
  // Depressions too small to draw as lakes become plain ground at spill level.
  for (let i = 0; i < mesh.n; i++) if (land[i] === 1 && lakeOf[i]! < 0) elevation[i] = filled[i]!;
  return { elevation, filled, receiver, order, flux, lakeOf, lakes, riverThreshold: RIVER_THRESHOLD };
}
