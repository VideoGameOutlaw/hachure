import { RNG } from './rng.ts';
import { f, smoothPath } from './svgUtil.ts';
import type { Point } from './types.ts';

export interface Glyph {
  kind: 'mountain' | 'hill' | 'conifer' | 'round';
  /** Centre of the base line. */
  x: number;
  y: number;
  w: number;
  h: number;
  seed: number;
}

export interface Ink {
  body: string;
  light: string;
  heavy: string;
  hachure: string;
}

function sample(line: readonly Point[], t: number): Point {
  const s = Math.max(0, Math.min(1, t)) * (line.length - 1);
  const i = Math.min(line.length - 2, Math.floor(s));
  const a = line[i]!;
  const b = line[i + 1]!;
  return { x: a.x + (b.x - a.x) * (s - i), y: a.y + (b.y - a.y) * (s - i) };
}

/** A stroke that is widest where it starts and runs out to nothing, as a graver cuts it. */
function taper(a: Point, b: Point, width: number, bow: number): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const nx = (-dy / length) * width * 0.5;
  const ny = (dx / length) * width * 0.5;
  const mx = a.x + dx * 0.5 + (-dy / length) * bow;
  const my = a.y + dy * 0.5 + (dx / length) * bow;
  return `M${f(a.x + nx)} ${f(a.y + ny)}Q${f(mx + nx * 0.7)} ${f(my + ny * 0.7)} ${f(b.x)} ${f(b.y)}Q${f(mx - nx * 0.7)} ${f(my - ny * 0.7)} ${f(a.x - nx)} ${f(a.y - ny)}z`;
}

/** One flank from base to summit: concave overall, with a break of slope or two. */
function flank(from: Point, to: Point, knots: number, rng: RNG, rough: number): Point[] {
  const out: Point[] = [from];
  const power = rng.range(1.12, 1.42);
  for (let k = 1; k <= knots; k++) {
    const t = (k + rng.range(-0.22, 0.22)) / (knots + 1);
    out.push({
      x: from.x + (to.x - from.x) * (t + rng.range(-rough, rough)),
      y: from.y + (to.y - from.y) * Math.pow(t, power) + rng.range(-rough, rough) * (from.y - to.y) * 0.4,
    });
  }
  out.push(to);
  return out;
}

export function mountainInk(g: Glyph): Ink {
  const rng = new RNG('m' + g.seed);
  const { x, y, w, h } = g;
  const summit = { x: x + rng.range(-0.09, 0.05) * w, y: y - h };
  const knots = h > 30 ? 4 : h > 20 ? 3 : 2;
  const left = flank({ x: x - w * rng.range(0.47, 0.53), y: y + rng.range(-1, 1.5) }, summit, knots, rng, 0.045);
  const right = flank({ x: x + w * rng.range(0.47, 0.55), y: y + rng.range(-1, 1.5) }, summit, knots, rng, 0.05);
  const down = right.slice().reverse();

  // Ridge: wanders from the summit to somewhere inside the base.
  const ridge: Point[] = [summit];
  const foot = { x: x + rng.range(-0.1, 0.06) * w, y: y - h * rng.range(0.02, 0.12) };
  const bends = h > 22 ? 4 : 3;
  let side = rng.chance(0.5) ? 1 : -1;
  for (let k = 1; k <= bends; k++) {
    const t = k / (bends + 1);
    ridge.push({
      x: summit.x + (foot.x - summit.x) * t + side * w * rng.range(0.03, 0.075) * (0.5 + t),
      y: summit.y + (foot.y - summit.y) * (t + rng.range(-0.03, 0.03)),
    });
    side = -side;
  }
  ridge.push(foot);

  const body = `${smoothPath(left)}${smoothPath(down).replace('M', 'L')}Q${f(x)} ${f(y + h * 0.09)} ${f(left[0]!.x)} ${f(left[0]!.y)}z`;
  const light = smoothPath(left) + smoothPath(ridge.slice(0, -1));
  const heavy = smoothPath(down);

  // Shaded face: fall lines interpolated between the ridge and the right flank.
  let hachure = '';
  const face = (u: number, t: number): Point => {
    const a = sample(ridge, t);
    const b = sample(down, t);
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
  };
  // Two courses: a few long cuts from the summit, then a wider course lower
  // down, where the face is broad enough to need more lines to keep its tone.
  const weight = 0.72 + h / 80;
  const upper = Math.max(3, Math.round(w / 9));
  for (let j = 0; j < upper; j++) {
    const u = (j + 0.6) / (upper + 0.15);
    const t0 = 0.05 + rng.range(0, 0.06) + (j % 2) * 0.07;
    hachure += taper(face(u, t0), face(u, t0 + rng.range(0.26, 0.42)), weight, rng.range(-0.4, 0.4));
  }
  const lower = Math.max(4, Math.round(w / 4.6));
  for (let j = 0; j < lower; j++) {
    const u = (j + 0.65) / (lower + 0.3);
    const t0 = 0.36 + rng.range(-0.05, 0.1) + (1 - u) * 0.1;
    const t1 = t0 + rng.range(0.24, 0.42);
    hachure += taper(face(u, t0), face(u, Math.min(0.97, t1)), weight * 0.9, rng.range(-0.5, 0.5));
    if (u > 0.45 && t1 < 0.84) hachure += taper(face(u + 0.02, t1 + 0.04), face(u, Math.min(0.98, t1 + 0.18)), weight * 0.7, 0);
  }
  // Short strokes hanging off the ridge on the lit side.
  const ticks = h > 30 ? 3 : h > 20 ? 2 : 1;
  for (let k = 0; k < ticks; k++) {
    const a = sample(ridge, 0.14 + k * 0.2 + rng.range(0, 0.08));
    const b = sample(left.slice().reverse(), 0.36 + k * 0.2 + rng.range(0, 0.1));
    const to = { x: a.x + (b.x - a.x) * 0.42, y: a.y + (b.y - a.y) * 0.42 + h * 0.07 };
    hachure += taper(a, to, 0.75, 0.4);
  }
  return { body, light, heavy, hachure };
}

export function hillInk(g: Glyph): Ink {
  const rng = new RNG('h' + g.seed);
  const { x, y, w, h } = g;
  const l = { x: x - w / 2, y: y + rng.range(-0.6, 0.6) };
  const r = { x: x + w / 2, y: y + rng.range(-0.4, 1) };
  const top = { x: x + rng.range(-0.1, 0.04) * w, y: y - h };
  const arc: Point[] = [
    l,
    { x: l.x + (top.x - l.x) * 0.45, y: y - h * rng.range(0.66, 0.78) },
    top,
    { x: r.x + (top.x - r.x) * 0.5, y: y - h * rng.range(0.6, 0.74) },
    r,
  ];
  const body = `${smoothPath(arc)}Q${f(x)} ${f(y + h * 0.2)} ${f(l.x)} ${f(l.y)}z`;
  let hachure = '';
  const strokes = rng.intRange(4, 6);
  for (let k = 0; k < strokes; k++) {
    const t = 0.52 + (k / strokes) * 0.4;
    const a = sample(arc, t);
    const length = h * rng.range(0.42, 0.62) * (1 - Math.abs(t - 0.68) * 1.2);
    hachure += taper({ x: a.x - 0.2, y: a.y + 0.8 }, { x: a.x + w * 0.03 + (t - 0.5) * w * 0.12, y: a.y + 0.8 + length }, 0.85, 0.3);
  }
  return { body, light: smoothPath(arc), heavy: '', hachure };
}

/** Trees are a single path: filled crown, open trunk, shading and shadow strokes. */
export function treePath(g: Glyph): string {
  const rng = new RNG('t' + g.seed);
  const { x, y, w, h } = g;
  if (g.kind === 'conifer') {
    const tiers = 3;
    let left = '';
    let rightSide = '';
    for (let k = tiers; k >= 1; k--) {
      const half = (w / 2) * (k / tiers) * rng.range(0.85, 1.08);
      const yy = y - h * 0.14 - (h * 0.86 * (tiers - k)) / tiers;
      left += `${k === tiers ? 'M' : 'L'}${f(x - half)} ${f(yy)}`;
      if (k > 1) left += `L${f(x - half * 0.42)} ${f(yy - h * 0.13)}`;
      rightSide = `L${f(x + half * 0.98)} ${f(yy)}` + rightSide;
      if (k > 1) rightSide = `L${f(x + half * 0.42)} ${f(yy - h * 0.13)}` + rightSide;
    }
    // rightSide was prepended from the base up, so it already runs top to base.
    return (
      `${left}L${f(x)} ${f(y - h)}${rightSide}z` +
      `M${f(x + 0.2)} ${f(y - h * 0.14)}V${f(y)}` +
      `M${f(x + w * 0.1)} ${f(y - h * 0.62)}V${f(y - h * 0.2)}M${f(x + w * 0.24)} ${f(y - h * 0.4)}V${f(y - h * 0.18)}` +
      `M${f(x + 0.4)} ${f(y + 0.2)}h${f(w * 0.55)}`
    );
  }
  const r = w / 2;
  const cy = y - h + r;
  const lobes = 6;
  let d = '';
  const phase = rng.range(0, 1);
  for (let k = 0; k <= lobes; k++) {
    const a = ((k + phase) / lobes) * Math.PI * 2;
    const px = x + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r * 0.86;
    d += k === 0 ? `M${f(px)} ${f(py)}` : `A${f(r * 0.56)} ${f(r * 0.56)} 0 0 1 ${f(px)} ${f(py)}`;
  }
  return (
    `${d}zM${f(x)} ${f(cy + r * 0.8)}V${f(y)}` +
    `M${f(x + r * 0.55)} ${f(cy - r * 0.45)}q${f(r * 0.3)} ${f(r * 0.6)} ${f(-r * 0.2)} ${f(r * 1.05)}` +
    `M${f(x + r * 0.2)} ${f(cy - r * 0.1)}q${f(r * 0.22)} ${f(r * 0.42)} ${f(-r * 0.1)} ${f(r * 0.7)}` +
    `M${f(x + 0.3)} ${f(y + 0.2)}h${f(w * 0.6)}`
  );
}
