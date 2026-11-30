import { seaRoom } from './layout.ts';
import type { LabelSet } from './labels.ts';
import { RNG } from './rng.ts';
import type { Palette } from './style.ts';
import { f, overlaps } from './svgUtil.ts';
import { FRAME_INSET, MAP_HEIGHT, MAP_WIDTH, type Box, type World } from './types.ts';

export interface Ornament {
  kind: 'ship' | 'serpent';
  x: number;
  y: number;
  flip: boolean;
  box: Box;
}

const SIZE = { ship: { w: 56, h: 56 }, serpent: { w: 78, h: 44 } } as const;

/** Two ships and a serpent, each in the roomiest water still unclaimed. */
export function placeOrnaments(world: World, set: LabelSet): Ornament[] {
  const rng = new RNG(world.seed + '|ornaments');
  const room = seaRoom(world);
  const taken: Box[] = [...set.layout.reserved, ...set.labels.flatMap((l) => l.boxes)];
  const out: Ornament[] = [];
  for (const kind of ['ship', 'serpent', 'ship'] as const) {
    const { w, h } = SIZE[kind];
    let best: Ornament | null = null;
    let bestScore = -Infinity;
    for (let k = 0; k < 1200; k++) {
      const x = rng.range(FRAME_INSET + w / 2 + 8, MAP_WIDTH - FRAME_INSET - w / 2 - 8);
      const y = rng.range(FRAME_INSET + h / 2 + 8, MAP_HEIGHT - FRAME_INSET - h / 2 - 8);
      const flip = rng.chance(0.5);
      const box = { x: x - w / 2, y: y - h / 2, w, h };
      let d = Infinity;
      for (const [u, v] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]] as const) d = Math.min(d, room(box.x + w * u, box.y + h * v));
      if (d < 12 || taken.some((b) => overlaps(box, b, 8))) continue;
      let apart = 320;
      for (const o of out) apart = Math.min(apart, Math.hypot(o.x - x, o.y - y));
      const score = Math.min(d, 60) + apart * 0.3 + rng.range(0, 14);
      if (score > bestScore) {
        bestScore = score;
        best = { kind, x, y, flip, box };
      }
    }
    if (best !== null) {
      out.push(best);
      taken.push(best.box);
    }
  }
  return out;
}

// A three-masted ship, drawn about (0, 0) with the waterline at y = 18.
function ship(pal: Palette): string {
  const hull = 'M-22 9C-18 10 -14 11.5 -8 11.8L14 11.5C18 11 21 9 24 5.5L22.5 13C21 17 18 19.5 14 20H-13C-18 19 -21 15 -22 9z';
  const castle = 'M-22 9L-23.5 3L-16 4.5L-15 11M15 11.3L17 6.5L24 5.5';
  const wales = 'M-21 12.4C-12 15 8 15.2 22.4 11.2M-19.6 15.2C-10 17.6 8 17.8 20.6 15';
  const ports = 'M-12 13.2v1.6M-8 13.6v1.6M-4 13.8v1.6M0 13.9v1.6M4 13.8v1.6M8 13.5v1.6M12 13v1.6';
  const masts = 'M-14 6V-18M0 11.6V-25M12 11V-16M24 5.5L34 -1';
  const sails =
    'M-19 -15C-14.5 -13.4 -12 -13.4 -8.6 -15C-5.8 -11 -5.6 -8.4 -7.4 -5C-11 -6.4 -15 -6.4 -19.6 -5C-17.2 -8.6 -17 -11.4 -19 -15z' +
    'M-18.6 -3.4C-14 -2 -11.4 -2 -8 -3.4C-5.4 0.4 -5.4 2.6 -7 5.4C-11 4.2 -15 4.2 -19 5.4C-16.8 2 -16.8 -0.2 -18.6 -3.4z' +
    'M-5.6 -21.6C0 -20 3 -20 7.4 -21.6C11 -17 11 -13.6 8.8 -9.6C4 -11.2 -1 -11.2 -6.4 -9.6C-3.4 -13.6 -3.4 -17.4 -5.6 -21.6z' +
    'M-6.4 -7.8C-0.4 -6.2 3.6 -6.2 8.8 -7.8C13 -2.6 12.8 1.8 10 7C4.4 5 -1.4 5 -7.4 7C-3.8 1.6 -3.8 -2.8 -6.4 -7.8z' +
    'M9.4 -13.6C13 -12.4 15.4 -12.4 18.2 -13.6C21 -10 21 -7.2 19.4 -4C16 -5.2 13 -5.2 10.4 -4.2C12 -7.6 11.6 -10.4 9.4 -13.6z' +
    'M20.4 4.4L32.6 -0.2C28 -3.2 24.4 -6.4 22 -10.8C22.6 -5.6 22 -0.6 20.4 4.4z';
  let shade = '';
  for (const [x, y, n, s] of [[-7.9, -13, 4, 1.7], [-7.5, -1.4, 4, 1.5], [8.4, -18, 5, 1.8], [10.4, -4, 6, 1.8], [19, -11, 4, 1.7]] as const) {
    for (let k = 0; k < n; k++) shade += `M${f(x + Math.sin((k / n) * 3) * 0.9)} ${f(y + k * s)}q-1.6 0.5 -3.6 0.3`;
  }
  for (let k = 0; k < 7; k++) shade += `M${f(4 + k * 2.4)} ${f(18.8 - k * 0.35)}l1.6 -2.2`;
  const flags = 'M-14 -18c3 -2 5 1 8.6 -1.4c-1 2.6 -0.6 3 -0.4 3.6c-3 1.4 -5 -0.6 -8.2 0.4zM0 -25c4 -2.4 6 1.4 10.6 -1.8c-1 2.8 -0.8 3.4 -0.4 4.4c-4 1.6 -6 -0.8 -10.2 0.4zM12 -16c2.6 -1.6 4 1 7 -1c-0.8 2 -0.4 2.6 0 3c-2.6 1 -4.4 -0.6 -7 0.4z';
  const waves = 'M-33 21q3.4 -3 6.8 0t6.8 0t6.8 0t6.8 0t6.8 0t6.8 0t6.8 0t6.8 0t6.8 0M-26 24.2q3.4 -2.6 6.8 0t6.8 0t6.8 0M4 24.4q3.4 -2.6 6.8 0t6.8 0M-8 27.2q3 -2 6 0t6 0';
  return (
    `<path d="${masts}" stroke="${pal.ink}" stroke-width="1" fill="none" stroke-linecap="round"/>` +
    `<path d="${sails}" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="0.8" stroke-linejoin="round"/>` +
    `<path d="${hull}" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="1" stroke-linejoin="round"/>` +
    `<path d="${castle}${wales}" fill="none" stroke="${pal.ink}" stroke-width="0.8"/>` +
    `<path d="${ports}" stroke="${pal.ink}" stroke-width="1.5"/>` +
    `<path d="${shade}" stroke="${pal.ink}" stroke-width="0.55" fill="none" stroke-linecap="round"/>` +
    `<path d="${flags}" fill="${pal.capital}" stroke="${pal.ink}" stroke-width="0.4"/>` +
    `<path d="${waves}" fill="none" stroke="${pal.ink}" stroke-width="0.7" stroke-linecap="round"/>`
  );
}

// Head, three coils and a fluked tail breaking the surface at y = 12.
function serpent(pal: Palette): string {
  const coil = (x: number, r: number, t: number): string =>
    `M${f(x - r)} 12C${f(x - r)} ${f(12 - r * 1.75)} ${f(x + r)} ${f(12 - r * 1.75)} ${f(x + r)} 12L${f(x + r - t)} 12C${f(x + r - t)} ${f(12 - (r - t) * 1.6)} ${f(x - r + t)} ${f(12 - (r - t) * 1.6)} ${f(x - r + t)} 12z`;
  const body = coil(0, 9.6, 6) + coil(17, 7, 4.6) + coil(29, 4, 2.8);
  const head =
    // Neck rises, arches forward, and ends in a long jawed head with a crest.
    'M-18.5 12C-17.6 5.5 -18.2 1 -21 -3.2C-23.4 -6.6 -23.6 -9 -22.4 -11C-25.6 -9.6 -29.6 -9.4 -33.4 -8.2L-36.6 -5.4L-32.6 -5.2C-30.8 -4.9 -29.4 -4.6 -28.2 -4.2L-34.2 -2.6C-32 -0.6 -28.6 -0.6 -26 -1.8C-27.4 3 -27.4 7.4 -27 12z' +
    'M-33.4 -8.2C-34 -9.8 -33 -11 -31.4 -10.6C-30.6 -13.4 -28 -15.8 -24.4 -16L-25 -20L-21.6 -16.2L-19.4 -18.8L-18.6 -14.4L-15.4 -15.4L-16.4 -11L-13.2 -10.4L-15.6 -7L-13 -5L-16 -2.6C-13.2 2 -12.4 7 -12.6 12H-18.5C-17.6 5.5 -18.2 1 -21 -3.2C-23.4 -6.6 -23.6 -9 -22.4 -11C-25.6 -9.6 -29.6 -9.4 -33.4 -8.2z';
  const tail = 'M33.4 12C34 7 34.6 3 33.6 -1.6C31 -2.6 29.4 -5 29.6 -8C32 -6.4 33.6 -5.6 34.8 -4.4C35.8 -6.4 37.6 -7.6 40 -8C39.8 -4.6 38.4 -2.4 36.2 -1.4C37.2 3 37 7.6 36.6 12z';
  let scales = '';
  for (const [x, r] of [[0, 7.4], [17, 5.4], [29, 3]] as const) {
    for (let k = 1; k < 9; k++) {
      const a = Math.PI + (k / 9) * Math.PI;
      scales += `M${f(x + Math.cos(a) * (r + 1.4))} ${f(12 + Math.sin(a) * (r + 1.4) * 1.28)}L${f(x + Math.cos(a) * (r - 1.2))} ${f(12 + Math.sin(a) * (r - 1.2) * 1.28)}`;
    }
  }
  for (let k = 0; k < 6; k++) scales += `M${f(-26.8 + (k > 4 ? 1.4 : 0))} ${f(9.6 - k * 2.4)}l${f(6.6 - k * 0.7)} 0.6M${f(-17.4 - k * 0.5)} ${f(9.6 - k * 2.6)}l3.4 -1`;
  const fins = 'M-5.6 1l1 -4.4l2.6 2.4l1.8 -3.8l2 3.4l2.8 -2.6l0.6 4.4M13 5l1.2 -3.4l2 1.8l1.6 -2.8l1.4 2.8l2 -1.6l0.4 3';
  const waves = 'M-41 12.4q3 -2.6 6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0M-36 15.6q3 -2.2 6 0t6 0t6 0M-6 15.8q3 -2.2 6 0t6 0t6 0M22 15.4q3 -2.2 6 0t6 0M-22 18.6q3 -2 6 0t6 0M8 18.8q3 -2 6 0t6 0';
  return (
    `<path d="${fins}" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="0.7" stroke-linejoin="round"/>` +
    `<path d="${body}${head}${tail}" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="1" stroke-linejoin="round"/>` +
    `<path d="${scales}" stroke="${pal.ink}" stroke-width="0.55"/>` +
    `<circle cx="-26.4" cy="-12.2" r="1" fill="${pal.ink}"/><path d="M-32.6 -5.2c-2.4 1 -4.4 0.6 -6 1.8M-38.6 -3.4l-1.6 -0.2M-38.6 -3.4l-0.6 1.4M-28.6 -14.2c1 -1 2.6 -1.2 3.8 -0.4" fill="none" stroke="${pal.ink}" stroke-width="0.6"/>` +
    `<path d="${waves}" fill="none" stroke="${pal.ink}" stroke-width="0.7" stroke-linecap="round"/>`
  );
}

export function drawOrnaments(list: readonly Ornament[], pal: Palette): string {
  return list
    .map((o) => `<g class="ornament ornament-${o.kind}" transform="translate(${f(o.x)} ${f(o.y)})${o.flip ? ' scale(-1 1)' : ''}">${o.kind === 'ship' ? ship(pal) : serpent(pal)}</g>`)
    .join('');
}
