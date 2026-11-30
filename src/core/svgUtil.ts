import type { Box, Point } from './types.ts';

export const FONT = "'Iowan Old Style','Palatino Linotype','Book Antiqua',Palatino,Georgia,serif";

export function f(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
}

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Polyline in relative tenths, which keeps long outlines compact without drift. */
export function pathOf(points: readonly Point[], close: boolean): string {
  if (points.length === 0) return '';
  let px = Math.round(points[0]!.x * 10);
  let py = Math.round(points[0]!.y * 10);
  let d = `M${px / 10} ${py / 10}l`;
  for (let i = 1; i < points.length; i++) {
    const x = Math.round(points[i]!.x * 10);
    const y = Math.round(points[i]!.y * 10);
    if (x === px && y === py) continue;
    d += `${d.endsWith('l') ? '' : ' '}${(x - px) / 10} ${(y - py) / 10}`;
    px = x;
    py = y;
  }
  if (d.endsWith('l')) return '';
  return close ? `${d}z` : d;
}

/** Smooth cubic through the points (Catmull-Rom to Bezier). */
export function smoothPath(points: readonly Point[]): string {
  let d = `M${f(points[0]!.x)} ${f(points[0]!.y)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p0 = points[i - 1] ?? p1;
    const p3 = points[i + 2] ?? p2;
    d += `C${f(p1.x + (p2.x - p0.x) / 6)} ${f(p1.y + (p2.y - p0.y) / 6)} ${f(p2.x - (p3.x - p1.x) / 6)} ${f(p2.y - (p3.y - p1.y) / 6)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return d;
}

const WIDTHS: Record<string, number> = {
  a: 500, b: 553, c: 444, d: 611, e: 479, f: 333, g: 556, h: 582, i: 291, j: 250, k: 556, l: 291, m: 883,
  n: 582, o: 546, p: 601, q: 560, r: 395, s: 424, t: 326, u: 603, v: 565, w: 834, x: 516, y: 556, z: 500,
  A: 778, B: 611, C: 709, D: 774, E: 611, F: 556, G: 763, H: 832, I: 337, J: 333, K: 726, L: 611, M: 946,
  N: 831, O: 786, P: 604, Q: 786, R: 668, S: 525, T: 613, U: 778, V: 722, W: 1000, X: 667, Y: 667, Z: 667,
  ' ': 250, '.': 250, ',': 250, '&': 778, '°': 400, '-': 333, "'": 250,
};

export function charWidth(c: string, size: number): number {
  return ((WIDTHS[c] ?? 520) / 1000) * size * 1.02;
}

export function textWidth(text: string, size: number, spacing = 0): number {
  let w = 0;
  for (const c of text) w += charWidth(c, size) + spacing;
  return w - (text.length > 0 ? spacing : 0);
}

export function overlaps(a: Box, b: Box, pad = 0): boolean {
  return a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
}

export function inBox(b: Box, x: number, y: number, pad = 0): boolean {
  return x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad;
}
