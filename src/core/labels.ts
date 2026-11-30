import type { Glyph } from './glyphs.ts';
import { planLayout, seaRoom, type Layout } from './layout.ts';
import { relaxLine } from './rivers.ts';
import { RNG } from './rng.ts';
import { charWidth, overlaps, textWidth } from './svgUtil.ts';
import { FRAME_INSET, MAP_HEIGHT, MAP_WIDTH, type Box, type City, type Point, type World } from './types.ts';

export type LabelKind = 'realm' | 'town' | 'river' | 'sea' | 'lake' | 'range';

export interface PlacedLabel {
  kind: LabelKind;
  text: string;
  size: number;
  italic: boolean;
  bold: boolean;
  /** Straight label: start of the baseline and its set length. */
  x: number;
  y: number;
  length: number;
  /** Curved label: one position and angle per character. */
  letters: { x: number; y: number; r: number }[] | null;
  boxes: Box[];
  ref: number;
}

export interface LabelSet {
  labels: PlacedLabel[];
  layout: Layout;
}

const ASCENT = 0.74;
const DESCENT = 0.24;

class Board {
  boxes: Box[] = [];

  free(b: Box, pad = 2): boolean {
    if (b.x < FRAME_INSET + 6 || b.y < FRAME_INSET + 6) return false;
    if (b.x + b.w > MAP_WIDTH - FRAME_INSET - 6 || b.y + b.h > MAP_HEIGHT - FRAME_INSET - 6) return false;
    return this.boxes.every((o) => !overlaps(b, o, pad));
  }

  add(boxes: readonly Box[]): void {
    this.boxes.push(...boxes);
  }
}

/** Lay text along a curve; null when the curve is too short. */
export function letterAlong(text: string, size: number, spacing: number, curve: readonly Point[], centre: boolean): PlacedLabel['letters'] {
  const at: number[] = [0];
  for (let i = 1; i < curve.length; i++) at.push(at[i - 1]! + Math.hypot(curve[i]!.x - curve[i - 1]!.x, curve[i]!.y - curve[i - 1]!.y));
  const total = at[at.length - 1]!;
  const width = textWidth(text, size, spacing);
  if (width > total) return null;
  let s = centre ? (total - width) / 2 : 0;
  let seg = 0;
  const point = (d: number): { x: number; y: number; r: number } => {
    while (seg > 0 && at[seg]! > d) seg--;
    while (seg < curve.length - 2 && at[seg + 1]! < d) seg++;
    const a = curve[seg]!;
    const b = curve[seg + 1]!;
    const t = (d - at[seg]!) / (at[seg + 1]! - at[seg]! || 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, r: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  const out: { x: number; y: number; r: number }[] = [];
  for (const c of text) {
    const w = charWidth(c, size);
    const mid = point(s + w / 2);
    out.push({ x: mid.x - Math.cos(mid.r) * (w / 2), y: mid.y - Math.sin(mid.r) * (w / 2), r: mid.r });
    s += w + spacing;
  }
  return out;
}

export function letterBoxes(text: string, size: number, letters: { x: number; y: number; r: number }[]): Box[] {
  const out: Box[] = [];
  letters.forEach((l, i) => {
    if (text[i] === ' ') return;
    const w = charWidth(text[i]!, size);
    const cos = Math.cos(l.r);
    const sin = Math.sin(l.r);
    const up = -ASCENT * size;
    const down = DESCENT * size * 0.4;
    const x = l.x + Math.min(0, w * cos) + Math.min(-up * sin, -down * sin);
    const y = l.y + Math.min(0, w * sin) + Math.min(up * cos, down * cos);
    out.push({ x, y, w: Math.abs(w * cos) + Math.abs((down - up) * sin), h: Math.abs(w * sin) + Math.abs((down - up) * cos) });
  });
  return out;
}

function arc(cx: number, cy: number, length: number, angle: number, sag: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24 - 0.5;
    const u = t * length;
    const v = sag * length * (4 * t * t - 0.4);
    out.push({ x: cx + u * Math.cos(angle) - v * Math.sin(angle), y: cy + u * Math.sin(angle) + v * Math.cos(angle) });
  }
  return out;
}

function curved(kind: LabelKind, text: string, size: number, spacing: number, curve: Point[], italic: boolean, bold: boolean, ref: number, centre = true): PlacedLabel | null {
  const letters = letterAlong(text, size, spacing, curve, centre);
  if (letters === null) return null;
  return { kind, text, size, italic, bold, x: 0, y: 0, length: 0, letters, boxes: letterBoxes(text, size, letters), ref };
}

function placeRealms(world: World, board: Board, out: PlacedLabel[]): void {
  const riverPoints = world.rivers.flatMap((r) => r.points.filter((_, i) => i % 4 === 0 && r.half[i]! > 0.4));
  const { mesh, terrain, hydro, realmOf } = world;
  const top = [...hydro.elevation].filter((_, i) => terrain.land[i] === 1).sort((a, b) => b - a);
  const high = top[Math.floor(top.length * 0.2)] ?? 1;
  const order = world.realms.slice().sort((a, b) => b.cells.length - a.cells.length || a.id - b.id);
  for (const realm of order) {
    const text = realm.name.toUpperCase();
    let best = null as PlacedLabel | null;
    let bestScore = -Infinity;
    let mx = 0;
    let my = 0;
    for (const c of realm.cells) {
      mx += mesh.x[c]!;
      my += mesh.y[c]!;
    }
    mx /= realm.cells.length;
    my /= realm.cells.length;
    const base = Math.max(17, Math.min(29, 11 + Math.sqrt(realm.cells.length) * 0.72));
    for (const scale of [1, 0.85, 0.7, 0.58]) {
      const size = Math.max(13, base * scale);
      for (const wide of [0.75, 0.5, 0.28]) {
        const spacing = size * wide;
        const width = textWidth(text, size, spacing);
        for (let k = 0; k < realm.cells.length; k += realm.cells.length > 240 ? 3 : 1) {
          const c = realm.cells[k]!;
          if (terrain.coastDistance[c]! < 2) continue;
          for (const angle of [0, -0.22, 0.22, -0.45, 0.45]) {
            const ex = Math.cos(angle) * width * 0.48;
            const ey = Math.sin(angle) * width * 0.48;
            if (realmOf[mesh.locate(mesh.x[c]! - ex, mesh.y[c]! - ey)] !== realm.id || realmOf[mesh.locate(mesh.x[c]! + ex, mesh.y[c]! + ey)] !== realm.id) continue;
            const sag = angle <= 0 ? 0.07 : -0.07;
            const label = curved('realm', text, size, spacing, arc(mesh.x[c]!, mesh.y[c]! + size * 0.35, width + 4, angle, sag), false, true, realm.id);
            if (label === null) continue;
            let hills = 0;
            const fits = label.boxes.every((b) => {
              for (const [u, v] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]] as const) {
                const cell = mesh.locate(b.x + b.w * u, b.y + b.h * v);
                if (realmOf[cell] !== realm.id || hydro.lakeOf[cell]! >= 0) return false;
                if (hydro.elevation[cell]! > high) hills++;
              }
              return board.free(b, 3);
            });
            if (!fits) continue;
            let wet = 0;
            const dry = width * 0.35 + size * 5 - Math.hypot(mesh.x[c]! - mx, mesh.y[c]! - my) * 0.5 - hills * 5 - Math.abs(angle) * 24;
            if (dry <= bestScore) continue;
            for (const p of riverPoints) if (label.boxes.some((b) => p.x > b.x - 2 && p.x < b.x + b.w + 2 && p.y > b.y - 2 && p.y < b.y + b.h + 2)) wet++;
            const score = dry - wet * 7;
            if (score > bestScore) {
              bestScore = score;
              best = label;
            }
          }
        }
      }
      if (best !== null && bestScore > 60) break;
    }
    if (best !== null) {
      out.push(best);
      board.add(best.boxes);
    }
  }
}

function townCandidates(city: City, size: number, width: number): { x: number; y: number; cost: number }[] {
  const gap = city.rank === 1 ? 9 : city.rank === 2 ? 7 : 5.5;
  const mid = size * 0.3;
  const { x, y } = city;
  return [
    { x: x + gap, y: y + mid, cost: 0 },
    { x: x - gap - width, y: y + mid, cost: 3 },
    { x: x + gap * 0.7, y: y - gap * 0.6, cost: 4 },
    { x: x + gap * 0.7, y: y + gap * 0.6 + size * 0.7, cost: 5 },
    { x: x - gap * 0.7 - width, y: y - gap * 0.6, cost: 6 },
    { x: x - gap * 0.7 - width, y: y + gap * 0.6 + size * 0.7, cost: 7 },
    { x: x - width / 2, y: y - gap - 1, cost: 5 },
    { x: x - width / 2, y: y + gap + size * 0.74, cost: 6 },
    { x: x + gap + 7, y: y - size * 0.7, cost: 12 },
    { x: x + gap + 7, y: y + size * 1.2, cost: 12 },
    { x: x - gap - 7 - width, y: y - size * 0.7, cost: 13 },
    { x: x - gap - 7 - width, y: y + size * 1.2, cost: 13 },
  ];
}

function placeTowns(world: World, board: Board, out: PlacedLabel[], capitals: boolean): void {
  const { mesh, terrain, hydro } = world;
  const riverPoints = world.rivers.flatMap((r) => r.points.filter((_, i) => i % 2 === 0));
  const order = world.cities.filter((c) => (c.rank === 1) === capitals).sort((a, b) => a.rank - b.rank || a.id - b.id);
  for (const city of order) {
    const size = city.rank === 1 ? 18 : city.rank === 2 ? 14.5 : 12.5;
    const width = textWidth(city.name, size);
    let best: PlacedLabel | null = null;
    let bestCost = Infinity;
    for (const cand of townCandidates(city, size, width)) {
      const box = { x: cand.x, y: cand.y - size * ASCENT, w: width, h: size * (ASCENT + DESCENT) };
      if (!board.free(box, 1.2) || out.some((l) => l.boxes.some((b) => overlaps(box, b, 4.5)))) continue;
      let landHits = 0;
      let cost = cand.cost;
      const samples = 7;
      for (let i = 0; i < samples; i++) {
        const c = mesh.locate(box.x + (box.w * i) / (samples - 1), box.y + box.h * 0.5);
        if (terrain.land[c] === 1) {
          landHits++;
          if (hydro.elevation[c]! > 0.3) cost += 1.4;
          if (hydro.lakeOf[c]! >= 0) cost += 2;
        }
      }
      // A name that straddles the shore is harder to read than one on either side.
      cost += Math.min(landHits, samples - landHits) * 2.4;
      for (const p of riverPoints) if (p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h) cost += 0.35;
      if (cost < bestCost) {
        bestCost = cost;
        best = { kind: 'town', text: city.name, size, italic: false, bold: city.rank === 1, x: cand.x, y: cand.y, length: width, letters: null, boxes: [box], ref: city.id };
      }
    }
    if (best !== null) {
      out.push(best);
      board.add(best.boxes);
    }
  }
}

function placeRivers(world: World, board: Board, out: PlacedLabel[]): void {
  const { mesh, terrain } = world;
  const order = world.rivers.map((r, i) => ({ r, i })).filter((o) => o.r.cells.length >= 9).sort((a, b) => b.r.flux - a.r.flux || a.i - b.i);
  for (const { r, i } of order.slice(0, 12)) {
    const size = 11.5;
    const spacing = 1.1;
    const smooth = relaxLine(r.points.filter((_, k) => k % 3 === 0), 5);
    let best: PlacedLabel | null = null;
    let bestScore = -Infinity;
    const width = textWidth(r.name, size, spacing) + 2;
    for (let start = 0; start < smooth.length - 4; start++) {
      let length = 0;
      let end = start;
      while (end < smooth.length - 1 && length < width) {
        length += Math.hypot(smooth[end + 1]!.x - smooth[end]!.x, smooth[end + 1]!.y - smooth[end]!.y);
        end++;
      }
      if (length < width) break;
      const slice = smooth.slice(start, end + 1);
      if (slice[0]!.x > slice[slice.length - 1]!.x) slice.reverse();
      for (const offset of [-5.2, 12]) {
        const curve = slice.map((p, k) => {
          const a = slice[Math.max(0, k - 1)]!;
          const b = slice[Math.min(slice.length - 1, k + 1)]!;
          const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          return { x: p.x - ((b.y - a.y) / l) * offset, y: p.y + ((b.x - a.x) / l) * offset };
        });
        const label = curved('river', r.name, size, spacing, curve, true, false, i, false);
        if (label === null) continue;
        let turn = 0;
        let steep = 0;
        for (let k = 1; k < label.letters!.length; k++) {
          turn += Math.abs(Math.atan2(Math.sin(label.letters![k]!.r - label.letters![k - 1]!.r), Math.cos(label.letters![k]!.r - label.letters![k - 1]!.r)));
          steep = Math.max(steep, Math.abs(label.letters![k]!.r));
        }
        if (turn > 1.5 || steep > 1.75) continue;
        if (!label.boxes.every((b) => board.free(b, 1) && terrain.land[mesh.locate(b.x + b.w / 2, b.y + b.h / 2)] === 1)) continue;
        let high = 0;
        for (const b of label.boxes) high += Math.max(0, world.hydro.elevation[mesh.locate(b.x, b.y)]! - 0.24);
        const score = -turn * 2 - steep - high * 6 + (offset < 0 ? 0.3 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = label;
        }
      }
    }
    if (best !== null) {
      out.push(best);
      board.add(best.boxes);
    }
  }
}

function placeSea(world: World, board: Board, out: PlacedLabel[]): void {
  const room = seaRoom(world);
  const text = world.seaName;
  let best = null as PlacedLabel | null;
  let bestScore = -Infinity;
  for (const size of [34, 29, 25, 21, 18]) {
    for (const wide of [0.4, 0.26, 0.14]) {
      const spacing = size * wide;
      const width = textWidth(text, size, spacing);
      for (let y = 70; y < MAP_HEIGHT - 60; y += 17) {
        for (let x = 70; x < MAP_WIDTH - 60; x += 21) {
          if (room(x, y) < size) continue;
          for (const angle of [0, 0.3, -0.3, 0.75, -0.75, 1.15, -1.15]) {
            if (size * 5 + wide * 60 + 36 - Math.abs(angle) * 34 <= bestScore) continue;
            const ex = Math.cos(angle) * width * 0.48;
            const ey = Math.sin(angle) * width * 0.48;
            if (room(x - ex, y - ey) < 8 || room(x + ex, y + ey) < 8) continue;
            for (const sag of [0.07, -0.07]) {
              const label = curved('sea', text, size, spacing, arc(x, y, width + 4, angle, sag), true, false, 0);
              if (label === null) continue;
              let clear = 60;
              const ok = label.boxes.every((b) => {
                clear = Math.min(clear, room(b.x + b.w / 2, b.y + b.h / 2));
                return clear > 16 && board.free(b, 8);
              });
              if (!ok) continue;
              const score = size * 5 + wide * 60 + clear * 0.6 - Math.abs(angle) * 34;
              if (score > bestScore) {
                bestScore = score;
                best = label;
              }
            }
          }
        }
      }
    }
    if (best !== null) break;
  }
  if (best !== null) {
    out.push(best);
    board.add(best.boxes);
  }
}

function placeLakes(world: World, board: Board, out: PlacedLabel[]): void {
  const { mesh, hydro } = world;
  for (const lake of hydro.lakes) {
    const size = 11.5;
    const width = textWidth(lake.name, size, 0.4);
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of lake.loops.flat()) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    const spots = [[mx - width / 2, my + 4], [mx - width / 2, y0 - 4], [mx - width / 2, y1 + 12], [x1 + 4, my + 4], [x0 - 4 - width, my + 4]] as const;
    for (const [k, [x, y]] of spots.entries()) {
      const box = { x, y: y - size * ASCENT, w: width, h: size * (ASCENT + DESCENT) };
      if (!board.free(box, 2)) continue;
      const inside = [0, 0.5, 1].every((u) => [0, 1].every((v) => hydro.lakeOf[mesh.locate(box.x + box.w * u, box.y + box.h * v)] === lake.id));
      if (k === 0 && !inside) continue;
      if (world.terrain.land[mesh.locate(x, y)] === 0 || world.terrain.land[mesh.locate(x + width, y)] === 0) continue;
      out.push({ kind: 'lake', text: lake.name, size, italic: true, bold: false, x, y, length: width, letters: null, boxes: [box], ref: lake.id });
      board.add([box]);
      break;
    }
  }
}

/** Range names run beside the spine, clear of the peaks where there is room. */
function placeRanges(world: World, board: Board, out: PlacedLabel[]): void {
  const { mesh, terrain, hydro } = world;
  world.terrain.ridges.forEach((line, id) => {
    const name = world.rangeNames[id];
    if (name === undefined || line.length < 9) return;
    const size = 12.5;
    const spacing = 3;
    const width = textWidth(name, size, spacing) + 2;
    const a = line[0]!;
    const b = line[line.length - 1]!;
    let angle = Math.atan2(b.y - a.y, b.x - a.x);
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    angle = Math.max(-1, Math.min(1, angle));
    let best: PlacedLabel | null = null;
    let bestScore = -Infinity;
    for (const off of [34, 42, 50, 60, -44, -54, -66, -78]) {
      for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        const p = line[Math.floor((line.length - 1) * t)]!;
        const label = curved('range', name, size, spacing, arc(p.x - Math.sin(angle) * off, p.y + Math.cos(angle) * off, width, angle, 0.03), true, false, id);
        if (label === null) continue;
        let hills = 0;
        const home = world.realmOf[mesh.locate(p.x, p.y)];
        const ok = label.boxes.every((box) => {
          const c = mesh.locate(box.x + box.w / 2, box.y + box.h / 2);
          if (world.realmOf[c] !== home || terrain.coastDistance[c]! < 2) return false;
          if (hydro.elevation[c]! > 0.22) hills++;
          return terrain.land[c] === 1 && hydro.lakeOf[c]! < 0 && board.free(box, 2);
        });
        if (!ok || hills > name.length * 0.35) continue;
        const score = -hills * 4 - Math.abs(off) * 0.4 - Math.abs(t - 0.5) * 20;
        if (score > bestScore) {
          bestScore = score;
          best = label;
        }
      }
    }
    if (best !== null) {
      out.push(best);
      board.add(best.boxes);
    }
  });
}

export function placeLabels(world: World): LabelSet {
  const layout = planLayout(world);
  const board = new Board();
  board.add(layout.reserved);
  for (const c of world.cities) {
    const r = c.rank === 1 ? 7 : c.rank === 2 ? 5 : 3.6;
    board.add([{ x: c.x - r, y: c.y - r, w: r * 2, h: r * 2 }]);
  }
  const labels: PlacedLabel[] = [];
  // Capitals first: they must be named, and a realm's name can go elsewhere.
  placeTowns(world, board, labels, true);
  placeRealms(world, board, labels);
  placeTowns(world, board, labels, false);
  placeLakes(world, board, labels);
  placeSea(world, board, labels);
  placeRivers(world, board, labels);
  placeRanges(world, board, labels);
  return { labels, layout };
}

/** True when a small glyph would sit under lettering and should be left out. */
export function glyphObstacle(set: LabelSet, g: Glyph): boolean {
  const box = { x: g.x - g.w / 2, y: g.y - g.h, w: g.w, h: g.h };
  return set.labels.some((l) => l.kind !== 'sea' && l.boxes.some((b) => overlaps(b, box, 1)));
}

export interface Soundings {
  x: number;
  y: number;
  fathoms: number;
}

export function placeSoundings(world: World, set: LabelSet, avoid: readonly Box[]): Soundings[] {
  const rng = new RNG(world.seed + '|soundings');
  const room = seaRoom(world);
  const out: Soundings[] = [];
  const taken = [...set.layout.reserved, ...avoid, ...set.labels.flatMap((l) => l.boxes)];
  for (let k = 0; k < 2600 && out.length < 85; k++) {
    const x = rng.range(FRAME_INSET + 14, MAP_WIDTH - FRAME_INSET - 14);
    const y = rng.range(FRAME_INSET + 14, MAP_HEIGHT - FRAME_INSET - 14);
    const d = room(x, y);
    if (d < 30 || d > 88) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 27)) continue;
    const box = { x: x - 7, y: y - 8, w: 14, h: 10 };
    if (taken.some((b) => overlaps(box, b, 3))) continue;
    out.push({ x, y, fathoms: Math.max(2, Math.round(d * 0.22 + rng.range(-2, 3))) });
  }
  return out;
}
