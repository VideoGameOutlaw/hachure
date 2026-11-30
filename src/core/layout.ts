import { RNG } from './rng.ts';
import { inBox, overlaps, textWidth } from './svgUtil.ts';
import { FRAME_INSET, MAP_HEIGHT, MAP_WIDTH, type Box, type World } from './types.ts';

export interface TitleLine {
  text: string;
  size: number;
  spacing: number;
  italic: boolean;
  /** Baseline offset from the top of the cartouche, before scaling. */
  y: number;
}

export interface Cartouche {
  box: Box;
  scale: number;
  lines: TitleLine[];
}

export interface Layout {
  cartouche: Cartouche;
  compass: { x: number; y: number; r: number };
  scaleBar: Box;
  reserved: Box[];
}

/** Pixel distance from a sea point to the nearest shore; negative on land. */
export function seaRoom(world: World): (x: number, y: number) => number {
  const { mesh, terrain } = world;
  const depth = new Float64Array(mesh.n).fill(-1);
  const queue: number[] = [];
  for (let i = 0; i < mesh.n; i++) {
    if (terrain.land[i] === 1) {
      depth[i] = 0;
      queue.push(i);
    }
  }
  for (let k = 0; k < queue.length; k++) {
    const c = queue[k]!;
    for (let j = mesh.adjStart[c]!; j < mesh.adjStart[c + 1]!; j++) {
      const nb = mesh.adj[j]!;
      if (depth[nb]! < 0) {
        depth[nb] = depth[c]! + 1;
        queue.push(nb);
      }
    }
  }
  return (x, y) => {
    const d = depth[mesh.locate(x, y)]!;
    return d === 0 ? -1 : (d - 0.5) * mesh.meanSpacing * 0.86;
  };
}

export function boxIsSea(world: World, box: Box): boolean {
  const { mesh, terrain } = world;
  const step = mesh.meanSpacing * 0.45;
  const nx = Math.max(1, Math.ceil(box.w / step));
  const ny = Math.max(1, Math.ceil(box.h / step));
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      if (terrain.land[mesh.locate(box.x + (box.w * i) / nx, box.y + (box.h * j) / ny)] === 1) return false;
    }
  }
  // The coast is drawn finer than the sampling, so check its points as well.
  for (const loop of world.coast) for (const p of loop) if (inBox(box, p.x, p.y, 1)) return false;
  return true;
}

function titleLines(world: World): { lines: TitleLine[]; w: number; h: number } {
  const lines: TitleLine[] = [];
  let y = 34;
  const add = (text: string, size: number, spacing: number, italic: boolean, gap: number): void => {
    y += gap;
    lines.push({ text, size, spacing, italic, y });
  };
  add('A New and Accurate', 15, 0.6, true, 8);
  add('MAP', 30, 9, false, 32);
  add(world.realms.length > 1 ? 'of the Realms of' : 'of the Realm of', 14, 0.5, true, 23);
  // Break the list of realms into balanced lines of capitals.
  const words = world.title.replace(/ and /, ' & ').toUpperCase().split(' ');
  const full = textWidth(words.join(' '), 17, 2);
  const rows = Math.max(1, Math.min(4, Math.ceil(full / 250)));
  // Try every way of cutting the words into that many rows; keep the narrowest.
  let out: string[] = [];
  let narrowest = Infinity;
  for (let cut = 0; cut < 1 << (words.length - 1); cut++) {
    const trial = [words[0]!];
    for (let i = 1; i < words.length; i++) {
      if ((cut >> (i - 1)) & 1) trial.push(words[i]!);
      else trial[trial.length - 1] += ` ${words[i]!}`;
    }
    if (trial.length !== rows || trial.some((t) => t.endsWith('&'))) continue;
    const widest = Math.max(...trial.map((t) => textWidth(t, 17, 2)));
    if (widest < narrowest) {
      narrowest = widest;
      out = trial;
    }
  }
  out.forEach((t, i) => add(t, 17, 2, false, i === 0 ? 27 : 22));
  add('from the latest Surveys', 13, 0.5, true, 27);
  add(world.date, 13, 0.8, true, 18);
  let w = 0;
  for (const l of lines) w = Math.max(w, textWidth(l.text, l.size, l.spacing));
  return { lines, w: w + 74, h: y + 36 };
}

export function planLayout(world: World): Layout {
  const { mesh, terrain } = world;
  const pad = FRAME_INSET + 12;
  const { lines, w, h } = titleLines(world);
  const corner = (cx: number, cy: number, s: number): Box => ({
    x: cx === 0 ? pad : MAP_WIDTH - pad - w * s,
    y: cy === 0 ? pad : MAP_HEIGHT - pad - h * s,
    w: w * s,
    h: h * s,
  });
  // Each corner is tried at shrinking sizes until it covers no land. The corner
  // that allows the largest plate wins, and land nearby breaks a tie.
  let best: [number, number] = [0, 0];
  let scale = 0;
  let least = Infinity;
  for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    let s = 1;
    while (s > 0.12 && !boxIsSea(world, corner(cx, cy, s))) s -= 0.02;
    const b = corner(cx, cy, 1);
    let count = 0;
    for (let i = 0; i < mesh.n; i++) if (terrain.land[i] === 1 && inBox(b, mesh.x[i]!, mesh.y[i]!, 40)) count++;
    if (s > scale || (s === scale && count < least)) {
      scale = s;
      least = count;
      best = [cx, cy];
    }
  }
  const box = corner(best[0], best[1], scale);

  const room = seaRoom(world);
  const rng = new RNG(world.seed + '|layout');
  const barW = 178;
  const barH = 40;
  let scaleBar: Box | null = null;
  const bars: Box[] = [];
  for (const y of [MAP_HEIGHT - pad - barH, pad]) {
    for (const x of [pad, MAP_WIDTH - pad - barW, (MAP_WIDTH - barW) / 2, 300, MAP_WIDTH - 300 - barW]) bars.push({ x, y, w: barW, h: barH });
  }
  // Prefer a bar directly under or over the cartouche, where an engraver puts it.
  const cx = box.x + box.w / 2 - barW / 2;
  if (best[1] === 0) bars.unshift({ x: cx, y: box.y + box.h + 10, w: barW, h: barH });
  else bars.unshift({ x: cx, y: box.y - barH - 10, w: barW, h: barH });
  for (const b of bars) {
    if (b.x < pad - 1 || b.x + b.w > MAP_WIDTH - pad + 1) continue;
    if (!overlaps(b, box, 4) && boxIsSea(world, b)) {
      scaleBar = b;
      break;
    }
  }
  if (scaleBar === null) scaleBar = { x: (MAP_WIDTH - barW) / 2, y: MAP_HEIGHT - FRAME_INSET - barH, w: barW, h: barH };

  let compass = { x: MAP_WIDTH / 2, y: FRAME_INSET + 26, r: 20 };
  search: for (let r = 56; r >= 22; r -= 6) {
    let bestScore = -Infinity;
    for (let k = 0; k < 900; k++) {
      const x = rng.range(FRAME_INSET + r + 16, MAP_WIDTH - FRAME_INSET - r - 16);
      const y = rng.range(FRAME_INSET + r + 24, MAP_HEIGHT - FRAME_INSET - r - 16);
      const d = room(x, y);
      if (d < r + 24) continue;
      const own = { x: x - r - 12, y: y - r - 20, w: r * 2 + 24, h: r * 2 + 32 };
      if (overlaps(own, box, 24) || overlaps(own, scaleBar, 12)) continue;
      const score = Math.min(d, 130) + 0.12 * Math.hypot(x - box.x, y - box.y);
      if (score > bestScore) {
        bestScore = score;
        compass = { x, y, r };
      }
    }
    if (bestScore > -Infinity) break search;
  }
  const compassBox = { x: compass.x - compass.r - 8, y: compass.y - compass.r - 18, w: compass.r * 2 + 16, h: compass.r * 2 + 26 };
  return { cartouche: { box, scale, lines }, compass, scaleBar, reserved: [box, compassBox, scaleBar] };
}
