import { catmullRom, dualMidpoint, edgeBetween, hash01 } from './geometry.ts';
import { ValueNoise } from './noise.ts';
import type { RNG } from './rng.ts';
import type { Hydrology, Mesh, Point, River } from './types.ts';

const MIN_HALF = 0.28;
const MAX_HALF = 2.1;

interface Stem {
  cells: number[];
  end: number;
  endKind: 'sea' | 'lake' | 'river';
}

/** Follow the larger donor upstream from each mouth, then do the same for every tributary. */
export function traceStems(mesh: Mesh, land: Uint8Array, hydro: Hydrology): Stem[] {
  const { receiver, flux, lakeOf, riverThreshold } = hydro;
  const isRiver = (c: number): boolean => land[c] === 1 && lakeOf[c]! < 0 && flux[c]! >= riverThreshold;
  const donors = new Map<number, number[]>();
  const mouths: number[] = [];
  for (let c = 0; c < mesh.n; c++) {
    if (!isRiver(c)) continue;
    const r = receiver[c]!;
    if (!isRiver(r)) mouths.push(c);
    else {
      const list = donors.get(r);
      if (list === undefined) donors.set(r, [c]);
      else list.push(c);
    }
  }
  mouths.sort((a, b) => flux[b]! - flux[a]! || a - b);
  const stems: Stem[] = [];
  const drawn = new Set<number>();
  const pending: { cell: number; end: number }[] = mouths.map((cell) => ({ cell, end: receiver[cell]! }));
  for (let k = 0; k < pending.length; k++) {
    const { cell, end } = pending[k]!;
    const up: number[] = [];
    let c = cell;
    for (;;) {
      up.push(c);
      const list = donors.get(c);
      if (list === undefined) break;
      list.sort((a, b) => flux[b]! - flux[a]! || a - b);
      for (let i = 1; i < list.length; i++) pending.push({ cell: list[i]!, end: c });
      c = list[0]!;
    }
    const fromLake = lakeFeeding(mesh, hydro, c) >= 0;
    // A spring of one or two cells reads as a tick, not a river.
    const keep = fromLake || up.length >= (land[end] === 0 ? 6 : 3);
    const endKind = land[end] === 0 ? 'sea' : lakeOf[end]! >= 0 ? 'lake' : 'river';
    if (!keep || (endKind === 'river' && !drawn.has(end))) continue;
    for (const cellInStem of up) drawn.add(cellInStem);
    stems.push({ cells: up.reverse(), end, endKind });
  }
  return stems;
}

/** The lake cell that spills into this cell, or -1. */
export function lakeFeeding(mesh: Mesh, hydro: Hydrology, cell: number): number {
  for (const lake of hydro.lakes) if (hydro.receiver[lake.outlet] === cell) return lake.outlet;
  return -1;
}

/** Pull each interior point towards its neighbours to take the zigzag out of the mesh. */
export function relaxLine(points: Point[], rounds: number): Point[] {
  let cur = points;
  for (let r = 0; r < rounds; r++) {
    cur = cur.map((p, i) => {
      const a = cur[i - 1];
      const b = cur[i + 1];
      if (a === undefined || b === undefined) return p;
      return { x: p.x * 0.5 + (a.x + b.x) * 0.25, y: p.y * 0.5 + (a.y + b.y) * 0.25 };
    });
  }
  return cur;
}

export function buildRivers(mesh: Mesh, land: Uint8Array, hydro: Hydrology, rng: RNG): River[] {
  const stems = traceStems(mesh, land, hydro);
  let maxFlux = 1;
  for (const s of stems) maxFlux = Math.max(maxFlux, hydro.flux[s.cells[s.cells.length - 1]!]!);
  const halfAt = (c: number): number =>
    Math.max(MIN_HALF, Math.min(MAX_HALF, 0.2 + 1.9 * Math.pow(Math.max(0, hydro.flux[c]! - hydro.riverThreshold) / maxFlux, 0.62)));
  const bend = new ValueNoise(rng.fork('meander'));
  // Where each river cell ended up after smoothing, so tributaries can meet it.
  const placed = new Map<number, Point>();
  const rivers: River[] = [];
  for (const stem of stems) {
    const control: Point[] = [];
    const half: number[] = [];
    const first = stem.cells[0]!;
    const spill = lakeFeeding(mesh, hydro, first);
    if (spill >= 0) {
      control.push(dualMidpoint(mesh, edgeBetween(mesh, spill, first)));
      half.push(halfAt(first));
    }
    for (const c of stem.cells) {
      control.push({
        x: mesh.x[c]! + (hash01(c, 11, 3) - 0.5) * mesh.meanSpacing * 0.3,
        y: mesh.y[c]! + (hash01(c, 12, 5) - 0.5) * mesh.meanSpacing * 0.3,
      });
      half.push(halfAt(c));
    }
    if (spill < 0) half[0] = MIN_HALF * 0.6;
    let ghost: Point | null = null;
    if (stem.endKind === 'river') {
      control.push(placed.get(stem.end)!);
      half.push(half[half.length - 1]!);
      const down = hydro.receiver[stem.end]!;
      ghost = placed.get(down) ?? null;
    } else {
      const last = stem.cells[stem.cells.length - 1]!;
      control.push(dualMidpoint(mesh, edgeBetween(mesh, last, stem.end)));
      half.push(half[half.length - 1]! * 1.15);
    }
    const eased = relaxLine(control, 1);
    stem.cells.forEach((c, i) => placed.set(c, eased[i + (spill >= 0 ? 1 : 0)]!));
    const curve = catmullRom(eased, 3.2, ghost);
    const total = curve.points.length;
    const points = curve.points.map((p, i) => {
      const a = curve.points[Math.max(0, i - 1)]!;
      const b = curve.points[Math.min(total - 1, i + 1)]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const fade = Math.min(1, i / 4, (total - 1 - i) / 4);
      const nearKnot = Math.sin(Math.PI * (curve.at[i]! % 1)) ** 2;
      const sway = bend.noise2(p.x / 9, p.y / 9) * 1.5 * fade * nearKnot;
      return { x: p.x - ((b.y - a.y) / length) * sway, y: p.y + ((b.x - a.x) / length) * sway };
    });
    const widths = curve.at.map((t) => {
      const i = Math.floor(t);
      const h0 = half[i]!;
      const h1 = half[Math.min(half.length - 1, i + 1)]!;
      return h0 + (h1 - h0) * (t - i);
    });
    rivers.push({
      cells: stem.cells, end: stem.end, endKind: stem.endKind,
      flux: hydro.flux[stem.cells[stem.cells.length - 1]!]!,
      points, half: widths, name: '',
    });
  }
  return rivers;
}

/** Closed outline of a tapered river. */
export function riverOutline(river: River, inset = 0): Point[] {
  const left: Point[] = [];
  const right: Point[] = [];
  const n = river.points.length;
  for (let i = 0; i < n; i++) {
    const a = river.points[Math.max(0, i - 1)]!;
    const b = river.points[Math.min(n - 1, i + 1)]!;
    const p = river.points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / length;
    const ny = (b.x - a.x) / length;
    const w = Math.max(0, river.half[i]! - inset);
    left.push({ x: p.x + nx * w, y: p.y + ny * w });
    right.push({ x: p.x - nx * w, y: p.y - ny * w });
  }
  return [...left, ...right.reverse()];
}

