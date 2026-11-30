import { chaikin, regionLoops } from './geometry.ts';
import { cartouche, compass, frame, graticule, scaleBar } from './furniture.ts';
import { hillInk, mountainInk, treePath, type Glyph } from './glyphs.ts';
import { placeLabels, placeSoundings, type LabelSet, type PlacedLabel, type Soundings } from './labels.ts';
import { drawOrnaments, placeOrnaments, type Ornament } from './ornaments.ts';
import { placeRelief } from './relief.ts';
import { riverOutline } from './rivers.ts';
import { PALETTES, type Palette } from './style.ts';
import { FONT, esc, f, pathOf } from './svgUtil.ts';
import { BIOME, MAP_HEIGHT, MAP_WIDTH, type City, type StyleId, type World } from './types.ts';

export interface Sheet {
  labels: LabelSet;
  glyphs: Glyph[];
  ornaments: Ornament[];
  soundings: Soundings[];
}

const sheets = new WeakMap<World, Sheet>();

/** Everything placed on the sheet. Independent of style, so it is kept per world. */
export function composeSheet(world: World): Sheet {
  const known = sheets.get(world);
  if (known !== undefined) return known;
  const labels = placeLabels(world);
  const glyphs = placeRelief(world, labels);
  const ornaments = placeOrnaments(world, labels);
  const soundings = placeSoundings(world, labels, ornaments.map((o) => o.box));
  const sheet = { labels, glyphs, ornaments, soundings };
  sheets.set(world, sheet);
  return sheet;
}

function washes(world: World, pal: Palette): string {
  if (pal.washes.length === 0) return '';
  let out = '';
  for (const biome of Object.values(BIOME)) {
    if (biome === BIOME.sea) continue;
    const loops = regionLoops(world.mesh, (c) => world.biome[c] === biome);
    if (loops.length === 0) continue;
    const d = loops.map((l) => pathOf(chaikin(l.points, 1, true), true)).join('');
    out += `<path d="${d}" fill="${pal.washes[biome]!}" stroke="${pal.washes[biome]!}" stroke-width="3"/>`;
  }
  return `<g clip-path="url(#land-clip)"><g filter="url(#wash)" opacity="${pal.washOpacity}">${out}</g></g>`;
}

/**
 * Each ripple is the coast stroked wide in ink and again, slightly narrower,
 * in the sea colour: what is left is a line at an exact offset from the shore.
 */
function ripples(pal: Palette): string {
  const offsets = [3.2, 7, 11.6, 17, 23.2];
  let out = '';
  for (let k = offsets.length - 1; k >= 0; k--) {
    const line = 0.85 - k * 0.08;
    out += `<use href="#coast" stroke="${pal.ripples[k]!}" stroke-width="${f(offsets[k]! * 2 + line)}"/>`;
    out += `<use href="#coast" stroke="${pal.sea}" stroke-width="${f(offsets[k]! * 2 - line)}"/>`;
  }
  return `<g clip-path="url(#sea-clip)" fill="none" stroke-linejoin="round">${out}</g>`;
}

function lakes(world: World, pal: Palette): string {
  let out = '';
  world.hydro.lakes.forEach((lake, i) => {
    const d = lake.loops.map((l) => pathOf(l, true)).join('');
    out += `<clipPath id="lake-${i}"><path d="${d}"/></clipPath><path d="${d}" fill="${pal.lake}"/>`;
    let rings = '';
    [7, 3.4].forEach((o, k) => {
      rings += `<path d="${d}" stroke="${pal.ripples[2 - k]!}" stroke-width="${f(o * 2 + 0.6)}"/><path d="${d}" stroke="${pal.lake}" stroke-width="${f(o * 2 - 0.6)}"/>`;
    });
    out += `<g clip-path="url(#lake-${i})" fill="none">${rings}</g><path d="${d}" fill="none" stroke="${pal.ink}" stroke-width="0.95" stroke-linejoin="round"/>`;
  });
  return out;
}

function realmTints(world: World, pal: Palette): string {
  let out = '';
  world.realms.forEach((realm, i) => {
    const d = realm.loops.map((l) => pathOf(l, true)).join('');
    const tint = pal.realm[i % pal.realm.length]!;
    out +=
      `<clipPath id="realm-${i}"><path d="${d}" clip-rule="evenodd"/></clipPath><g clip-path="url(#realm-${i})" fill="none" stroke="${tint}" stroke-linejoin="round" stroke-opacity="${pal.realmOpacity}">` +
      `<path d="${d}" stroke-width="22" stroke-opacity="${f(pal.realmOpacity * 0.55)}"/><path d="${d}" stroke-width="9"/></g>`;
  });
  return `<g clip-path="url(#dry-clip)">${out}</g>`;
}

function rivers(world: World, pal: Palette): string {
  const d = world.rivers.map((r) => pathOf(riverOutline(r), true)).join('');
  // Reaches wide enough to show both banks are opened up with a lighter core.
  let core = '';
  for (const r of world.rivers) {
    const from = r.half.findIndex((h) => h > 0.85);
    if (from < 0) continue;
    core += pathOf(riverOutline({ ...r, points: r.points.slice(from), half: r.half.slice(from) }, 0.55), true);
  }
  return (
    `<g clip-path="url(#land-clip)"><path d="${d}" fill="${pal.river}" stroke="${pal.river}" stroke-width="0.35" stroke-linejoin="round"/>` +
    `<path d="${core}" fill="${pal.lake}"/></g>`
  );
}

function roads(world: World, pal: Palette): string {
  let major = '';
  let minor = '';
  for (const r of world.roads) {
    if (r.major) major += pathOf(r.points, false);
    else minor += pathOf(r.points, false);
  }
  return (
    `<g clip-path="url(#dry-clip)" fill="none" stroke="${pal.road}" stroke-linecap="butt" stroke-linejoin="round">` +
    `<path d="${major}" stroke-width="1.15" stroke-dasharray="5 2.2"/>` +
    `<path d="${minor}" stroke-width="0.85" stroke-dasharray="2.6 2.2"/></g>`
  );
}

function borders(world: World, pal: Palette): string {
  const d = world.borders.map((b) => pathOf(b.points, false)).join('');
  return `<path d="${d}" fill="none" stroke="${pal.border}" stroke-width="1.2" stroke-dasharray="5 2.4 1 2.4" stroke-linejoin="round"/>`;
}

/** Draw glyphs back to front; runs of a kind share a group so layers can be toggled. */
function relief(glyphs: readonly Glyph[], pal: Palette): string {
  let out = '';
  let open = '';
  for (const g of glyphs) {
    const tree = g.kind === 'conifer' || g.kind === 'round';
    const want = tree ? 'sub-forests' : 'sub-relief';
    if (want !== open) {
      if (open !== '') out += '</g>';
      out += tree
        ? `<g class="sub-forests" fill="${pal.treeFill}" stroke="${pal.treeInk}" stroke-width="0.6" stroke-linejoin="round" stroke-linecap="round">`
        : `<g class="sub-relief">`;
      open = want;
    }
    if (tree) {
      out += `<path class="tree" d="${treePath(g)}"/>`;
      continue;
    }
    const ink = g.kind === 'hill' ? hillInk(g) : mountainInk(g);
    const w = g.kind === 'hill' ? 0.8 : 0.6 + g.h / 95;
    out +=
      `<g class="${g.kind}"><path d="${ink.body}" fill="${pal.glyphFill}"/>` +
      `<path d="${ink.hachure}" fill="${pal.hachure}"/>` +
      `<path d="${ink.light}" fill="none" stroke="${pal.hachure}" stroke-width="${f(w)}" stroke-linecap="round"/>` +
      (ink.heavy === '' ? '' : `<path d="${ink.heavy}" fill="none" stroke="${pal.hachure}" stroke-width="${f(w * 1.5)}" stroke-linecap="round"/>`) +
      `</g>`;
  }
  return open === '' ? out : `${out}</g>`;
}

function townSymbol(city: City, pal: Palette): string {
  const x = f(city.x);
  const y = f(city.y);
  let shape: string;
  if (city.rank === 1) {
    // A walled city: ring, three towers and a flag-red heart.
    const { x: cx, y: cy } = city;
    shape =
      `<circle cx="${x}" cy="${y}" r="5.4" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="1.3"/>` +
      `<circle cx="${x}" cy="${y}" r="2.6" fill="${pal.capital}" stroke="${pal.ink}" stroke-width="0.6"/>` +
      `<path d="M${f(cx - 4.6)} ${f(cy - 4.2)}v-5h2v1.6h1.6v-3.2h2v3.2h1.6v-1.6h2v5" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="0.9" stroke-linejoin="round"/>`;
  } else if (city.rank === 2) {
    shape = `<circle cx="${x}" cy="${y}" r="3.5" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="1.1"/><circle cx="${x}" cy="${y}" r="1.2" fill="${pal.ink}"/>`;
  } else {
    shape = `<circle cx="${x}" cy="${y}" r="2.2" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="1"/>`;
  }
  const focus = city.rank <= 2 ? ' tabindex="0" role="img"' : '';
  return (
    `<g class="town town-rank-${city.rank}" data-name="${esc(city.name)}" data-realm="${city.realm}" data-rank="${city.rank}"` +
    ` data-entry="${esc(`${city.name}. ${city.entry}`)}"${focus}><title>${esc(city.name)}</title>${shape}` +
    `<circle cx="${x}" cy="${y}" r="9" fill="transparent"/></g>`
  );
}

function labelText(label: PlacedLabel, world: World, pal: Palette): string {
  const water = label.kind === 'sea' || label.kind === 'lake' || label.kind === 'river';
  const fill = label.kind === 'sea' ? pal.seaText : water ? pal.river : label.kind === 'range' ? pal.inkSoft : pal.ink;
  let halo = pal.land;
  if (label.kind === 'sea') halo = pal.sea;
  if (label.kind === 'town') {
    const b = label.boxes[0]!;
    const mid = world.mesh.locate(b.x + b.w / 2, b.y + b.h / 2);
    if (world.terrain.land[mid] === 0) halo = pal.sea;
  }
  const haloWidth = label.kind === 'realm' ? 4.6 : label.kind === 'town' ? 3.2 : 2.8;
  const place = label.letters === null
    ? `x="${f(label.x)}" y="${f(label.y)}" textLength="${f(label.length)}"`
    : `x="${label.letters.map((l) => f(l.x)).join(' ')}" y="${label.letters.map((l) => f(l.y)).join(' ')}" rotate="${label.letters.map((l) => f((l.r * 180) / Math.PI)).join(' ')}"`;
  const face = `font-size="${f(label.size)}"${label.italic ? ' font-style="italic"' : ''}${label.bold ? ' font-weight="600"' : ''}`;
  const text = esc(label.text);
  // Halo and ink are separate runs so a halo never covers a neighbouring letter.
  return (
    `<text aria-hidden="true" ${place} ${face} fill="${halo}" stroke="${halo}" stroke-width="${haloWidth}" stroke-opacity="0.82" stroke-linejoin="round">${text}</text>` +
    `<text class="label label-${label.kind}" ${place} ${face} fill="${fill}">${text}</text>`
  );
}

function soundingText(list: readonly Soundings[], pal: Palette): string {
  const items = list.map((s) => `<text x="${f(s.x)}" y="${f(s.y)}">${s.fathoms}</text>`).join('');
  return `<g font-family="${FONT}" font-size="9.5" font-style="italic" text-anchor="middle" fill="${pal.seaText}" opacity="0.8">${items}</g>`;
}

export function renderMap(world: World, style: StyleId): string {
  const pal = PALETTES[style];
  const sheet = composeSheet(world);
  const { layout, labels } = sheet.labels;
  const land = world.coast.map((l) => pathOf(l, true)).join('');
  const W = MAP_WIDTH;
  const H = MAP_HEIGHT;
  const defs =
    `<path id="coast" d="${land}"/>` +
    `<clipPath id="land-clip"><use href="#coast" clip-rule="evenodd"/></clipPath>` +
    `<clipPath id="dry-clip"><path d="${land}${world.hydro.lakes.flatMap((l) => l.loops.map((p) => pathOf(p, true))).join('')}" clip-rule="evenodd"/></clipPath>` +
    `<clipPath id="sea-clip"><path d="M0 0H${W}V${H}H0z${land}" clip-rule="evenodd"/></clipPath>` +
    `<filter id="wash" x="0" y="0" width="${W}" height="${H}" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="5"/></filter>` +
    `<radialGradient id="vignette" cx="50%" cy="50%" r="72%"><stop offset="55%" stop-color="${pal.vignette}" stop-opacity="0"/><stop offset="100%" stop-color="${pal.vignette}" stop-opacity="0.14"/></radialGradient>`;
  const layer = (id: string, stage: string, body: string): string => `<g class="layer layer-${id}" data-stage="${stage}">${body}</g>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="map-title" data-seed="${esc(world.seed)}" data-style="${style}">` +
    `<title id="map-title">A map of ${esc(world.title)}</title>` +
    `<desc>An engraved atlas sheet of an invented country, generated from seed ${esc(world.seed)}.</desc>` +
    `<defs>${defs}</defs>` +
    `<rect width="${W}" height="${H}" fill="${pal.sea}"/>` +
    layer('water', 'coast', ripples(pal)) +
    layer('graticule', 'coast', `<g clip-path="url(#sea-clip)">${graticule(layout, pal)}</g>`) +
    `<g class="layer layer-ground" data-stage="coast"><use href="#coast" fill="${pal.land}" fill-rule="evenodd"/>${washes(world, pal)}</g>` +
    layer('rivers', 'rivers', rivers(world, pal) + lakes(world, pal)) +
    `<use href="#coast" fill="none" stroke="${pal.ink}" stroke-width="1.45" stroke-linejoin="round"/>` +
    layer('roads', 'names', roads(world, pal)) +
    `<g class="layer layer-terrain" data-stage="hills">${relief(sheet.glyphs, pal)}</g>` +
    // Markers: the toggles for these two act on the sub-groups above.
    layer('relief', 'hills', '') +
    layer('forests', 'hills', '') +
    `<g class="layer layer-borders" data-stage="names" style="mix-blend-mode:${pal.blend}">${realmTints(world, pal)}${borders(world, pal)}</g>` +
    layer('towns', 'names', world.cities.map((c) => townSymbol(c, pal)).join('')) +
    layer('labels', 'names', `<g font-family="${FONT}">${labels.map((l) => labelText(l, world, pal)).join('')}</g>${soundingText(sheet.soundings, pal)}`) +
    `<rect width="${W}" height="${H}" fill="url(#vignette)" pointer-events="none"/>` +
    layer('ornaments', 'names', drawOrnaments(sheet.ornaments, pal) + compass(layout, pal) + scaleBar(layout, pal) + cartouche(layout, pal)) +
    `<g class="sheet-frame">${frame(pal)}</g>` +
    `</svg>`
  );
}
