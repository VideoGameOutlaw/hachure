import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateWorld, normalizeOptions } from '../src/core/pipeline.ts';
import { composeSheet, renderMap } from '../src/core/svg.ts';
import { overlaps, inBox } from '../src/core/svgUtil.ts';
import { STYLE_IDS, type World } from '../src/core/types.ts';

const worlds: World[] = [];
before(() => {
  for (const seed of ['sunderland', 'kestrel', 'marrow']) worlds.push(generateWorld(normalizeOptions({ seed })));
});

/** Even-odd ray cast against the drawn coast. */
function onLand(w: World, x: number, y: number): boolean {
  let inside = false;
  for (const loop of w.coast) {
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const a = loop[i]!;
      const b = loop[j]!;
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
  }
  return inside;
}

describe('lettering', () => {
  it('never overlaps two labels, or a label and a town symbol or panel', () => {
    for (const w of worlds) {
      const { labels, layout } = composeSheet(w).labels;
      assert.ok(labels.length > 30, `${labels.length} labels`);
      for (let i = 0; i < labels.length; i++) {
        for (let j = i + 1; j < labels.length; j++) {
          for (const a of labels[i]!.boxes) {
            for (const b of labels[j]!.boxes) {
              assert.ok(!overlaps(a, b), `${w.seed}: "${labels[i]!.text}" meets "${labels[j]!.text}"`);
            }
          }
        }
        for (const b of labels[i]!.boxes) {
          for (const r of layout.reserved) assert.ok(!overlaps(b, r), `"${labels[i]!.text}" under furniture`);
          for (const c of w.cities) assert.ok(!inBox(b, c.x, c.y), `"${labels[i]!.text}" over ${c.name}`);
        }
      }
    }
  });

  it('names every realm inside that realm and clear of its lakes', () => {
    for (const w of worlds) {
      const { labels } = composeSheet(w).labels;
      const named = labels.filter((l) => l.kind === 'realm');
      assert.equal(named.length, w.realms.length);
      for (const l of named) {
        for (const b of l.boxes) {
          const c = w.mesh.locate(b.x + b.w / 2, b.y + b.h / 2);
          assert.equal(w.realmOf[c], l.ref);
          assert.equal(w.hydro.lakeOf[c], -1);
        }
      }
    }
  });

  it('names at least nine towns in ten', () => {
    for (const w of worlds) {
      const named = composeSheet(w).labels.labels.filter((l) => l.kind === 'town').length;
      assert.ok(named >= w.cities.length * 0.9, `${named} of ${w.cities.length}`);
    }
  });
});

describe('furniture', () => {
  it('keeps the cartouche, scale bar, compass and ornaments on open water', () => {
    for (const w of worlds) {
      const sheet = composeSheet(w);
      const boxes = [...sheet.labels.layout.reserved, ...sheet.ornaments.map((o) => o.box)];
      for (const b of boxes) {
        for (const loop of w.coast) for (const p of loop) assert.ok(!inBox(b, p.x, p.y), `${w.seed}: coast inside a panel`);
        for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]] as const) {
          assert.ok(!onLand(w, b.x + b.w * u, b.y + b.h * v), `${w.seed}: panel on land`);
        }
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlaps(boxes[i]!, boxes[j]!));
      }
      assert.equal(sheet.ornaments.filter((o) => o.kind === 'ship').length, 2);
      assert.equal(sheet.ornaments.filter((o) => o.kind === 'serpent').length, 1);
    }
  });

  it('stands every mountain, hill and tree on dry land, back to front', () => {
    for (const w of worlds) {
      const { glyphs } = composeSheet(w);
      let last = -Infinity;
      for (const g of glyphs) {
        const c = w.mesh.locate(g.x, g.y);
        assert.equal(w.terrain.land[c], 1);
        assert.equal(w.hydro.lakeOf[c], -1);
        assert.ok(g.y >= last);
        last = g.y;
      }
      const count = (kinds: string[]): number => glyphs.filter((g) => kinds.includes(g.kind)).length;
      assert.ok(count(['mountain']) > 150, `${w.seed}: ${count(['mountain'])} mountains`);
      assert.ok(count(['conifer', 'round']) > 400, `${w.seed}: ${count(['conifer', 'round'])} trees`);
    }
  });
});

describe('SVG', () => {
  it('is byte-identical for the same seed and differs between seeds and styles', () => {
    const make = (seed: string, style: 'copperplate' | 'night'): string => renderMap(generateWorld(normalizeOptions({ seed })), style);
    const a = make('sunderland', 'copperplate');
    assert.equal(a, make('sunderland', 'copperplate'));
    assert.notEqual(a, make('kestrel', 'copperplate'));
    assert.notEqual(a, make('sunderland', 'night'));
  });

  it('is well formed, with every reference resolved and every number finite', () => {
    for (const style of STYLE_IDS) {
      const svg = renderMap(worlds[0]!, style);
      assert.ok(!/NaN|Infinity|undefined|\[object/.test(svg));
      assert.ok(!/l(?=[zM"])/.test([...svg.matchAll(/ d="([^"]*)/g)].map((m) => `${m[1]}"`).join('')), 'empty path command');
      const ids = new Set([...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
      for (const m of svg.matchAll(/(?:url\(#|href="#)([\w-]+)/g)) assert.ok(ids.has(m[1]), `missing #${m[1]}`);
      const stack: string[] = [];
      for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
        if (m[3] === '/') continue;
        if (m[1] === '/') assert.equal(stack.pop(), m[2]);
        else stack.push(m[2]!);
      }
      assert.deepEqual(stack, []);
    }
  });

  it('draws thirty unrelated seeds and settings without failing', () => {
    for (let k = 0; k < 30; k++) {
      const options = normalizeOptions({
        seed: `trial ${k * 7919}`,
        land: 0.28 + ((k * 13) % 41) / 100,
        ruggedness: (k % 6) / 5,
        wetness: (k % 5) / 4,
        erosion: (k % 4) / 3,
        realms: 1 + (k % 8),
      });
      const w = generateWorld(options);
      const svg = renderMap(w, STYLE_IDS[k % 3]!);
      assert.ok(svg.endsWith('</svg>'));
      assert.ok(!/NaN|Infinity/.test(svg), `trial ${k}`);
      const { layout } = composeSheet(w).labels;
      for (const loop of w.coast) for (const p of loop) assert.ok(!inBox(layout.cartouche.box, p.x, p.y), `trial ${k}: cartouche on land`);
    }
  });
});
