import type { Layout } from './layout.ts';
import type { Palette } from './style.ts';
import { FONT, esc, f, textWidth } from './svgUtil.ts';
import { FRAME_INSET, MAP_HEIGHT, MAP_WIDTH } from './types.ts';

const OUTER = 10;
const BAND = 8;

/** Neat line, graduated border and degree figures. */
export function frame(pal: Palette): string {
  const W = MAP_WIDTH;
  const H = MAP_HEIGHT;
  const a = OUTER;
  const b = FRAME_INSET - BAND;
  const c = FRAME_INSET;
  const ring = (d: number): string => `M${d} ${d}H${W - d}V${H - d}H${d}z`;
  let out = `<path d="${ring(0)}${ring(c)}" fill="${pal.paper}" fill-rule="evenodd"/>`;
  out += `<path d="${ring(b)}${ring(c)}" fill="${pal.frameLight}" fill-rule="evenodd"/>`;
  let dark = '';
  let ticks = '';
  let text = '';
  const segX = 28;
  const segY = 20;
  const lenX = (W - 2 * c) / segX;
  const lenY = (H - 2 * c) / segY;
  for (let i = 0; i < segX; i++) {
    const x = c + i * lenX;
    if (i % 2 === 0) dark += `M${f(x)} ${b}h${f(lenX)}v${BAND}h${f(-lenX)}z`;
    else dark += `M${f(x)} ${H - c}h${f(lenX)}v${BAND}h${f(-lenX)}z`;
    if (i % 4 === 2) {
      ticks += `M${f(x)} ${a + 5}V${b}M${f(x)} ${H - a - 5}V${H - b}`;
      text += `<text x="${f(x + 3)}" y="${b - 4.5}">${10 + i / 2}°</text><text x="${f(x + 3)}" y="${H - b + 10.5}">${10 + i / 2}°</text>`;
    }
  }
  for (let i = 0; i < segY; i++) {
    const y = c + i * lenY;
    if (i % 2 === 0) dark += `M${b} ${f(y)}h${BAND}v${f(lenY)}h${-BAND}z`;
    else dark += `M${W - c} ${f(y)}h${BAND}v${f(lenY)}h${-BAND}z`;
    if (i % 4 === 2) {
      ticks += `M${a + 5} ${f(y)}H${b}M${W - a - 5} ${f(y)}H${W - b}`;
      const label = `${52 - i / 2}°`;
      text += `<text transform="translate(${b - 5} ${f(y - 3)}) rotate(-90)">${label}</text><text transform="translate(${W - b + 11} ${f(y - 3)}) rotate(-90)">${label}</text>`;
    }
  }
  out += `<path d="${dark}" fill="${pal.frameDark}"/>`;
  out += `<path d="${ring(b)}${ring(c)}" fill="none" stroke="${pal.frameDark}" stroke-width="0.9"/>`;
  out += `<path d="${ring(a)}" fill="none" stroke="${pal.frameDark}" stroke-width="2.6"/>`;
  out += `<path d="${ring(a + 4)}" fill="none" stroke="${pal.frameDark}" stroke-width="0.6"/>`;
  out += `<path d="${ticks}" fill="none" stroke="${pal.frameDark}" stroke-width="0.6"/>`;
  out += `<g font-family="${FONT}" font-size="9" font-style="italic" fill="${pal.inkSoft}">${text}</g>`;
  return out;
}

/** Meridians, parallels and rhumb lines, all to be clipped to open water. */
export function graticule(layout: Layout, pal: Palette): string {
  const c = FRAME_INSET;
  const lenX = (MAP_WIDTH - 2 * c) / 28;
  const lenY = (MAP_HEIGHT - 2 * c) / 20;
  let grid = '';
  for (let i = 2; i < 28; i += 4) grid += `M${f(c + i * lenX)} ${c}V${MAP_HEIGHT - c}`;
  for (let i = 2; i < 20; i += 4) grid += `M${c} ${f(c + i * lenY)}H${MAP_WIDTH - c}`;
  let rhumb = '';
  const { x, y, r } = layout.compass;
  for (let k = 0; k < 32; k++) {
    const a = (k / 32) * Math.PI * 2;
    const start = r + (k % 2 === 0 ? 10 : 22);
    rhumb += `M${f(x + Math.cos(a) * start)} ${f(y + Math.sin(a) * start)}L${f(x + Math.cos(a) * 1600)} ${f(y + Math.sin(a) * 1600)}`;
  }
  return (
    `<path d="${grid}" fill="none" stroke="${pal.inkFaint}" stroke-width="0.5" opacity="0.4"/>` +
    `<path d="${rhumb}" fill="none" stroke="${pal.inkFaint}" stroke-width="0.45" opacity="0.5"/>`
  );
}

export function compass(layout: Layout, pal: Palette): string {
  const { x, y, r } = layout.compass;
  let out = `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r + 3)}" fill="${pal.sea}" opacity="0.85"/>`;
  const ring = (rr: number, w: number): string => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rr)}" fill="none" stroke="${pal.ink}" stroke-width="${w}"/>`;
  out += ring(r * 0.8, 0.9) + ring(r * 0.74, 0.5) + ring(r * 0.34, 0.6);
  let ticks = '';
  for (let k = 0; k < 64; k++) {
    const a = (k / 64) * Math.PI * 2;
    ticks += `M${f(x + Math.cos(a) * r * 0.74)} ${f(y + Math.sin(a) * r * 0.74)}L${f(x + Math.cos(a) * r * 0.8)} ${f(y + Math.sin(a) * r * 0.8)}`;
  }
  out += `<path d="${ticks}" stroke="${pal.ink}" stroke-width="0.6"/>`;
  let light = '';
  let dark = '';
  const points: [number, number, number][] = [];
  for (let k = 0; k < 8; k++) points.push([((k + 0.5) / 8) * Math.PI * 2, 0.6, 0.1]);
  for (let k = 0; k < 4; k++) points.push([((k + 0.5) / 4) * Math.PI * 2, 0.8, 0.15]);
  for (let k = 0; k < 4; k++) points.push([(k / 4) * Math.PI * 2, 1, 0.17]);
  for (const [a, length, half] of points) {
    const tip = `${f(x + Math.cos(a) * r * length)} ${f(y + Math.sin(a) * r * length)}`;
    const spread = (s: number): string => {
      const angle = a + s * (Math.PI / 4);
      return `${f(x + Math.cos(angle) * r * half)} ${f(y + Math.sin(angle) * r * half)}`;
    };
    light += `M${f(x)} ${f(y)}L${spread(-1)}L${tip}z`;
    dark += `M${f(x)} ${f(y)}L${spread(1)}L${tip}z`;
  }
  // Short points first, so the cardinals lie on top.
  const layer = (from: number, to: number): string =>
    `<path d="${light.split('z').slice(from, to).join('z')}z" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="0.7" stroke-linejoin="round"/>` +
    `<path d="${dark.split('z').slice(from, to).join('z')}z" fill="${pal.ink}" stroke="${pal.ink}" stroke-width="0.7" stroke-linejoin="round"/>`;
  out += layer(0, 8) + layer(8, 12) + layer(12, 16);
  out += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.06)}" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="0.8"/>`;
  // Fleur-de-lis on the north point.
  const n = y - r;
  const s = r / 50;
  const fleur =
    `M${f(x)} ${f(n - 17 * s)}c${f(4 * s)} ${f(5 * s)} ${f(4 * s)} ${f(9 * s)} 0 ${f(14 * s)}c${f(-4 * s)} ${f(-5 * s)} ${f(-4 * s)} ${f(-9 * s)} 0 ${f(-14 * s)}z` +
    `M${f(x + 1 * s)} ${f(n - 4 * s)}c${f(2 * s)} ${f(-7 * s)} ${f(9 * s)} ${f(-8 * s)} ${f(9 * s)} ${f(-3 * s)}c0 ${f(3 * s)} ${f(-4 * s)} ${f(2 * s)} ${f(-3 * s)} 0` +
    `M${f(x - 1 * s)} ${f(n - 4 * s)}c${f(-2 * s)} ${f(-7 * s)} ${f(-9 * s)} ${f(-8 * s)} ${f(-9 * s)} ${f(-3 * s)}c0 ${f(3 * s)} ${f(4 * s)} ${f(2 * s)} ${f(3 * s)} 0` +
    `M${f(x - 5 * s)} ${f(n - 2.6 * s)}h${f(10 * s)}`;
  out += `<path d="${fleur}" fill="${pal.ink}" stroke="${pal.ink}" stroke-width="${f(0.9)}" stroke-linecap="round"/>`;
  return out;
}

export function scaleBar(layout: Layout, pal: Palette): string {
  const { x, y, w } = layout.scaleBar;
  const left = x + 8;
  const top = y + 20;
  const part = (w - 16) / 5;
  let dark = '';
  for (let i = 0; i < 5; i += 2) dark += `M${f(left + i * part)} ${f(top)}h${f(part)}v5h${f(-part)}z`;
  let fine = '';
  for (let i = 1; i < 5; i++) fine += `M${f(left + (i * part) / 5)} ${f(top)}v5`;
  const light = `M${f(left)} ${f(top)}h${f(part * 5)}v5h${f(-part * 5)}z`;
  let text = '';
  for (let i = 0; i <= 5; i++) text += `<text x="${f(left + i * part)}" y="${f(top + 15)}" text-anchor="middle">${i * 10}</text>`;
  const caption = 'English Leagues';
  return (
    `<path d="${light}" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="0.8"/><path d="${dark}" fill="${pal.ink}"/>` +
    `<path d="${fine}" stroke="${pal.paper}" stroke-width="0.6"/>` +
    `<g font-family="${FONT}" font-size="10" fill="${pal.ink}">${text}</g>` +
    `<text x="${f(x + w / 2)}" y="${f(y + 13)}" font-family="${FONT}" font-size="12" font-style="italic" text-anchor="middle" fill="${pal.ink}">${caption}</text>`
  );
}

/** Title panel: notched plate, inner rule, engraved shadow, shell and drop. */
export function cartouche(layout: Layout, pal: Palette): string {
  const { box, scale, lines } = layout.cartouche;
  const w = box.w / scale;
  const h = box.h / scale;
  const plate = (d: number, n: number): string =>
    `M${f(d + n)} ${f(d)}H${f(w - d - n)}A${n} ${n} 0 0 0 ${f(w - d)} ${f(d + n)}V${f(h - d - n)}A${n} ${n} 0 0 0 ${f(w - d - n)} ${f(h - d)}H${f(d + n)}A${n} ${n} 0 0 0 ${f(d)} ${f(h - d - n)}V${f(d + n)}A${n} ${n} 0 0 0 ${f(d + n)} ${f(d)}z`;
  let out = `<g transform="translate(${f(box.x)} ${f(box.y)}) scale(${scale.toFixed(2)})">`;
  out += `<path d="${plate(1.5, 16)}" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="2"/>`;
  out += `<path d="${plate(7, 16)}" fill="none" stroke="${pal.ink}" stroke-width="0.7"/>`;
  out += `<path d="${plate(10.5, 16)}" fill="none" stroke="${pal.ink}" stroke-width="1.1"/>`;
  // Engraved moulding between the rules: short strokes, heavier away from the light.
  let shade = '';
  for (let x = 26; x < w - 26; x += 2.6) shade += `M${f(x)} ${f(h - 7)}v-3.2`;
  for (let y = 26; y < h - 26; y += 2.6) shade += `M${f(w - 7)} ${f(y)}h-3.2`;
  out += `<path d="${shade}" stroke="${pal.ink}" stroke-width="0.7"/>`;
  let pale = '';
  for (let x = 26; x < w - 26; x += 7.8) pale += `M${f(x)} 7v3.2`;
  for (let y = 26; y < h - 26; y += 7.8) pale += `M7 ${f(y)}h3.2`;
  out += `<path d="${pale}" stroke="${pal.ink}" stroke-width="0.5"/>`;
  for (const [cx, cy] of [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]] as const) {
    out += `<circle cx="${f(cx)}" cy="${f(cy)}" r="2.6" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="0.8"/><circle cx="${f(cx)}" cy="${f(cy)}" r="0.9" fill="${pal.ink}"/>`;
  }
  // Scallop shell at the head.
  const mx = w / 2;
  let shell = '';
  for (let k = -5; k <= 5; k++) {
    const a = -Math.PI / 2 + (k / 5) * 1.25;
    shell += `M${f(mx)} 27L${f(mx + Math.cos(a) * 15)} ${f(27 + Math.sin(a) * 14)}`;
  }
  let rim = `M${f(mx + Math.cos(-Math.PI / 2 - 1.38) * 15)} ${f(27 + Math.sin(-Math.PI / 2 - 1.38) * 14)}`;
  for (let k = -5; k <= 5; k++) {
    const a = -Math.PI / 2 + ((k + 0.5) / 5) * 1.25;
    rim += `A3 3 0 0 1 ${f(mx + Math.cos(a) * 15)} ${f(27 + Math.sin(a) * 14)}`;
  }
  out += `<path d="${rim}L${f(mx)} 28z" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="1" stroke-linejoin="round"/><path d="${shell}" stroke="${pal.ink}" stroke-width="0.6"/>`;
  const scroll = (s: number): string =>
    `M${f(mx + s * 19)} 23c${s * 12} -8 ${s * 24} -5 ${s * 34} 0c${s * 5} 2.5 ${s * 10} 0 ${s * 8} -4c${s * -2} -3 ${s * -6} -1 ${s * -5} 1.5`;
  out += `<path d="${scroll(1)}${scroll(-1)}" fill="none" stroke="${pal.ink}" stroke-width="1" stroke-linecap="round"/>`;
  for (const line of lines) {
    const length = textWidth(line.text, line.size, line.spacing);
    out +=
      `<text x="${f(mx - length / 2)}" y="${f(line.y)}" textLength="${f(length)}" font-family="${FONT}" font-size="${line.size}"` +
      `${line.italic ? ' font-style="italic"' : ' font-weight="600"'} fill="${pal.ink}">${esc(line.text)}</text>`;
  }
  // Swelled rule at the foot.
  const y = h - 22;
  out += `<path d="M${f(mx - 48)} ${f(y)}Q${f(mx - 20)} ${f(y - 2.6)} ${f(mx)} ${f(y - 2.6)}T${f(mx + 48)} ${f(y)}Q${f(mx + 20)} ${f(y + 0.6)} ${f(mx)} ${f(y + 0.6)}T${f(mx - 48)} ${f(y)}z" fill="${pal.ink}"/>`;
  return `${out}</g>`;
}
