import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dualMidpoint, edgeBetween, isSimple, regionLoops } from '../src/core/geometry.ts';
import { buildMesh } from '../src/core/mesh.ts';
import { generateWorld, normalizeOptions } from '../src/core/pipeline.ts';
import { RNG } from '../src/core/rng.ts';
import { components } from '../src/core/terrain.ts';
import { SEA_MARGIN, MAP_HEIGHT, MAP_WIDTH, type World } from '../src/core/types.ts';

const SEEDS = ['sunderland', 'kestrel', 'marrow'];
const worlds: World[] = [];
before(() => {
  for (const seed of SEEDS) worlds.push(generateWorld(normalizeOptions({ seed })));
});

describe('mesh', () => {
  it('has about seven thousand cells and even spacing', () => {
    const mesh = buildMesh(new RNG('mesh-test'));
    assert.ok(mesh.n > 6300 && mesh.n < 8200, `${mesh.n} cells`);
    let shortest = Infinity;
    for (let e = 0; e < mesh.edgeCount; e++) {
      const a = mesh.edgeA[e]!;
      const b = mesh.edgeB[e]!;
      if (mesh.boundary[a] === 1 || mesh.boundary[b] === 1) continue;
      shortest = Math.min(shortest, Math.hypot(mesh.x[a]! - mesh.x[b]!, mesh.y[a]! - mesh.y[b]!));
    }
    assert.ok(shortest > mesh.meanSpacing * 0.4, `closest pair ${shortest}`);
  });

  it('puts each dual vertex at equal distance from the three sites around it', () => {
    const { mesh } = worlds[0]!;
    for (let t = 0; t < mesh.triCount; t++) {
      const d = [0, 1, 2].map((k) => {
        const s = mesh.triangles[t * 3 + k]!;
        return Math.hypot(mesh.x[s]! - mesh.circX[t]!, mesh.y[s]! - mesh.circY[t]!);
      });
      assert.ok(Math.max(...d) - Math.min(...d) < 1e-6 * (1 + d[0]!));
    }
  });

  it('locates the nearest site', () => {
    const { mesh } = worlds[0]!;
    const rng = new RNG('locate');
    for (let k = 0; k < 200; k++) {
      const x = rng.range(0, MAP_WIDTH);
      const y = rng.range(0, MAP_HEIGHT);
      const got = mesh.locate(x, y);
      let best = Infinity;
      for (let i = 0; i < mesh.n; i++) best = Math.min(best, Math.hypot(mesh.x[i]! - x, mesh.y[i]! - y));
      assert.equal(Math.hypot(mesh.x[got]! - x, mesh.y[got]! - y), best);
    }
  });
});

describe('land', () => {
  it('matches the land slider and keeps the sheet margin open', () => {
    for (const share of [0.3, 0.45, 0.6]) {
      const w = generateWorld(normalizeOptions({ seed: 'share', land: share }));
      assert.ok(Math.abs(w.terrain.landShare - share) < 0.04, `asked ${share}, got ${w.terrain.landShare}`);
      for (let i = 0; i < w.mesh.n; i++) {
        const d = Math.min(w.mesh.x[i]!, w.mesh.y[i]!, MAP_WIDTH - w.mesh.x[i]!, MAP_HEIGHT - w.mesh.y[i]!);
        if (d < SEA_MARGIN) assert.equal(w.terrain.land[i], 0);
      }
    }
  });

  it('has three to eight islands, no crumbs and no enclosed sea', () => {
    for (const w of worlds) {
      const masses = components(w.mesh, (c) => w.terrain.land[c] === 1);
      assert.ok(masses.length - 1 >= 3 && masses.length - 1 <= 8, `${w.seed}: ${masses.length - 1} islands`);
      for (const m of masses) assert.ok(m.length >= 4);
      assert.equal(components(w.mesh, (c) => w.terrain.land[c] === 0).length, 1);
    }
  });

  it('draws every coast as a closed simple loop with short segments', () => {
    for (const w of worlds) {
      const loops = regionLoops(w.mesh, (c) => w.terrain.land[c] === 1);
      assert.equal(loops.length, w.coast.length);
      // One outline per land mass and none inside, since no sea is enclosed.
      assert.equal(loops.length, w.stats.islandCount + 1);
      const shore = new Set<number>();
      for (let e = 0; e < w.mesh.edgeCount; e++) {
        if (w.terrain.land[w.mesh.edgeA[e]!] !== w.terrain.land[w.mesh.edgeB[e]!]) shore.add(e);
      }
      const walked = loops.flatMap((l) => l.edges);
      assert.equal(walked.length, shore.size, 'each shore edge is walked exactly once');
      assert.equal(new Set(walked).size, shore.size);
      for (const loop of w.coast) {
        assert.ok(loop.length >= 8);
        assert.ok(isSimple(loop), `${w.seed}: coast crosses itself`);
        for (let i = 0; i < loop.length; i++) {
          const a = loop[i]!;
          const b = loop[(i + 1) % loop.length]!;
          assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 3 * w.mesh.meanSpacing);
        }
      }
    }
  });

  it('can tell a crossing loop from a simple one', () => {
    assert.equal(isSimple([{ x: 0, y: 0 }, { x: 30, y: 30 }, { x: 30, y: 0 }, { x: 0, y: 30 }]), false);
    assert.equal(isSimple([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }]), true);
  });
});

describe('water', () => {
  it('drains every land cell to the sea', () => {
    for (const w of worlds) {
      for (let i = 0; i < w.mesh.n; i++) {
        if (w.terrain.land[i] === 0) continue;
        let c = i;
        let steps = 0;
        while (w.terrain.land[c] === 1) {
          const r = w.hydro.receiver[c]!;
          assert.ok(edgeBetween(w.mesh, c, r) >= 0, 'receiver is a neighbour');
          c = r;
          assert.ok(++steps <= w.mesh.n, 'cycle');
        }
      }
    }
  });

  it('conserves rain: what falls on land reaches the sea', () => {
    for (const w of worlds) {
      let fallen = 0;
      let arrived = 0;
      for (let i = 0; i < w.mesh.n; i++) {
        if (w.terrain.land[i] === 1) fallen += w.terrain.rainfall[i]!;
        else arrived += w.hydro.flux[i]!;
      }
      assert.ok(Math.abs(fallen - arrived) < 1e-6 * fallen, `${fallen} fell, ${arrived} arrived`);
    }
  });

  it('keeps rivers downhill, connected and out of the sea', () => {
    for (const w of worlds) {
      assert.ok(w.rivers.length >= 10, `${w.rivers.length} rivers`);
      for (const r of w.rivers) {
        for (let i = 0; i < r.cells.length; i++) {
          const c = r.cells[i]!;
          assert.equal(w.terrain.land[c], 1);
          assert.equal(w.hydro.lakeOf[c], -1);
          const next = i + 1 < r.cells.length ? r.cells[i + 1]! : r.end;
          assert.equal(w.hydro.receiver[c], next);
          const below = w.terrain.land[next] === 1 ? w.hydro.filled[next]! : 0;
          assert.ok(w.hydro.filled[c]! > below, 'flows downhill');
          assert.ok(w.hydro.flux[next]! >= w.hydro.flux[c]!, 'never loses water');
        }
        for (let i = 1; i < r.points.length; i++) {
          assert.ok(Math.hypot(r.points[i]!.x - r.points[i - 1]!.x, r.points[i]!.y - r.points[i - 1]!.y) < 3 * w.mesh.meanSpacing);
        }
        if (r.endKind === 'sea') {
          assert.equal(w.terrain.land[r.end], 0);
          const mouth = dualMidpoint(w.mesh, edgeBetween(w.mesh, r.cells[r.cells.length - 1]!, r.end));
          const last = r.points[r.points.length - 1]!;
          assert.ok(Math.hypot(mouth.x - last.x, mouth.y - last.y) < 1e-6, 'ends exactly on the shore');
        }
      }
    }
  });

  it('joins tributaries into a tree', () => {
    for (const w of worlds) {
      const owner = new Map<number, number>();
      w.rivers.forEach((r, i) => r.cells.forEach((c) => {
        assert.ok(!owner.has(c), 'a cell belongs to one river');
        owner.set(c, i);
      }));
      for (const r of w.rivers) if (r.endKind === 'river') assert.ok(owner.has(r.end));
      assert.ok(w.rivers.filter((r) => r.endKind === 'river').length >= 3, 'some tributaries');
    }
  });

  it('gives each lake one connected body and one outlet', () => {
    for (const w of worlds) {
      assert.ok(w.hydro.lakes.length <= 5);
      for (const lake of w.hydro.lakes) {
        assert.ok(lake.cells.length >= 4 && lake.cells.length <= 60);
        assert.equal(components(w.mesh, (c) => w.hydro.lakeOf[c] === lake.id).length, 1);
        const exits = lake.cells.filter((c) => w.hydro.lakeOf[w.hydro.receiver[c]!] !== lake.id);
        assert.deepEqual(exits, [lake.outlet]);
        for (const loop of lake.loops) assert.ok(isSimple(loop));
      }
    }
  });
});

describe('settlement', () => {
  it('gives all land to a realm and draws borders on dry land only', () => {
    for (const w of worlds) {
      for (let i = 0; i < w.mesh.n; i++) assert.equal(w.realmOf[i]! >= 0, w.terrain.land[i] === 1);
      assert.equal(w.realms.length, 5);
      for (const b of w.borders) {
        for (const e of b.edges) {
          for (const c of [w.mesh.edgeA[e]!, w.mesh.edgeB[e]!]) {
            assert.equal(w.terrain.land[c], 1);
            assert.equal(w.hydro.lakeOf[c], -1);
          }
          assert.notEqual(w.realmOf[w.mesh.edgeA[e]!], w.realmOf[w.mesh.edgeB[e]!]);
        }
      }
    }
  });

  it('routes roads over land between neighbouring cells', () => {
    for (const w of worlds) {
      assert.ok(w.roads.length > 10);
      for (const r of w.roads) {
        r.cells.forEach((c, i) => {
          assert.equal(w.terrain.land[c], 1);
          assert.equal(w.hydro.lakeOf[c], -1);
          if (i > 0) assert.ok(edgeBetween(w.mesh, r.cells[i - 1]!, c) >= 0);
        });
      }
    }
  });

  it('places towns apart, with one capital in every realm', () => {
    for (const w of worlds) {
      for (const a of w.cities) {
        for (const b of w.cities) if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 54);
      }
      for (const realm of w.realms) {
        const capitals = w.cities.filter((c) => c.realm === realm.id && c.rank === 1);
        assert.deepEqual(capitals.map((c) => c.cell), [realm.capital]);
      }
    }
  });
});
