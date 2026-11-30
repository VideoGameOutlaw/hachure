import { chainEdges, regionLoops, smoothLoop, chaikin, thin } from './geometry.ts';
import { MinHeap } from './heap.ts';
import { components } from './terrain.ts';
import { makeLanguage, realmName, townName, uniqueName } from './names.ts';
import { ValueNoise } from './noise.ts';
import type { RNG } from './rng.ts';
import {
  MAP_HEIGHT, MAP_WIDTH,
  type Border, type City, type HachureOptions, type Hydrology, type Mesh, type Realm, type River, type Terrain, type TownKind,
} from './types.ts';

export interface SiteFacts {
  port: boolean;
  river: boolean;
  mouth: boolean;
  confluence: boolean;
  lake: boolean;
  hill: boolean;
  score: number;
}

function surveySites(
  mesh: Mesh, terrain: Terrain, hydro: Hydrology, rivers: readonly River[], rng: RNG,
): Map<number, SiteFacts> {
  const { land } = terrain;
  const arms = new Map<number, number>();
  const mouths = new Set<number>();
  for (const r of rivers) {
    for (const c of r.cells) arms.set(c, (arms.get(c) ?? 0) + 1);
    if (r.endKind === 'river') arms.set(r.end, (arms.get(r.end) ?? 0) + 1);
    else mouths.add(r.cells[r.cells.length - 1]!);
  }
  let maxFlux = 1;
  for (let i = 0; i < mesh.n; i++) if (land[i] === 1) maxFlux = Math.max(maxFlux, hydro.flux[i]!);
  const sites = new Map<number, SiteFacts>();
  for (let i = 0; i < mesh.n; i++) {
    if (land[i] === 0 || hydro.lakeOf[i]! >= 0) continue;
    let sea = 0;
    let lake = false;
    let slope = 0;
    let degree = 0;
    for (let k = mesh.adjStart[i]!; k < mesh.adjStart[i + 1]!; k++) {
      const nb = mesh.adj[k]!;
      degree++;
      if (land[nb] === 0) sea++;
      else {
        if (hydro.lakeOf[nb]! >= 0) lake = true;
        slope = Math.max(slope, Math.abs(hydro.elevation[nb]! - hydro.elevation[i]!));
      }
    }
    const e = hydro.elevation[i]!;
    const river = (arms.get(i) ?? 0) > 0;
    const confluence = (arms.get(i) ?? 0) > 1;
    const mouth = mouths.has(i);
    const port = sea > 0;
    // Sheltered coast: between a third and two thirds of the ring is water.
    const shelter = port ? 1 - Math.abs(sea / degree - 0.4) * 2 : 0;
    const score =
      (river ? 0.6 + 1.2 * Math.sqrt(hydro.flux[i]! / maxFlux) : 0) +
      (confluence ? 0.7 : 0) + (mouth ? 0.7 : 0) + (port ? 0.35 + 0.5 * shelter : 0) + (lake ? 0.5 : 0) -
      slope * 7 - Math.max(0, e - 0.16) * 5 + rng.range(0, 0.55);
    sites.set(i, { port, river, mouth, confluence, lake, hill: e > 0.2 || slope > 0.07, score });
  }
  return sites;
}

function pickTowns(mesh: Mesh, sites: Map<number, SiteFacts>, landCells: number): number[] {
  const ranked = [...sites.keys()].sort((a, b) => sites.get(b)!.score - sites.get(a)!.score || a - b);
  const want = Math.max(12, Math.min(44, Math.round(landCells / 74)));
  const spacing = 54;
  const chosen: number[] = [];
  for (const c of ranked) {
    if (chosen.length >= want) break;
    // Sea margin guarantees room, but keep symbols clear of the frame.
    if (mesh.x[c]! < 80 || mesh.x[c]! > MAP_WIDTH - 80 || mesh.y[c]! < 80 || mesh.y[c]! > MAP_HEIGHT - 80) continue;
    const near = chosen.some((o) => Math.hypot(mesh.x[o]! - mesh.x[c]!, mesh.y[o]! - mesh.y[c]!) < spacing);
    if (!near) chosen.push(c);
  }
  return chosen;
}

/** Grow realms outward from their capitals over a cost surface. */
function growRealms(
  mesh: Mesh, terrain: Terrain, hydro: Hydrology, riverCells: Set<number>, capitals: number[], rng: RNG,
): Int32Array {
  const owner = new Int32Array(mesh.n).fill(-1);
  const cost = new Float64Array(mesh.n).fill(Infinity);
  const noise = new ValueNoise(rng.fork('marches'));
  const heap = new MinHeap();
  capitals.forEach((c, r) => {
    owner[c] = r;
    cost[c] = 0;
    heap.push(0, c);
  });
  for (;;) {
    const top = heap.pop();
    if (top === null) break;
    const c = top.value;
    if (top.key > cost[c]!) continue;
    for (let k = mesh.adjStart[c]!; k < mesh.adjStart[c + 1]!; k++) {
      const nb = mesh.adj[k]!;
      const d = Math.hypot(mesh.x[nb]! - mesh.x[c]!, mesh.y[nb]! - mesh.y[c]!);
      let w = d * (1 + 0.7 * noise.fbm(mesh.x[nb]! / 70, mesh.y[nb]! / 70, 3));
      if (terrain.land[nb] === 0) w = d * 1.8;
      else {
        w += Math.max(0, hydro.elevation[nb]! - 0.2) * 130;
        w += Math.abs(hydro.elevation[nb]! - hydro.elevation[c]!) * 90;
        if (riverCells.has(nb) && !riverCells.has(c)) w += 34;
        if (hydro.lakeOf[nb]! >= 0) w += 20;
      }
      const next = cost[c]! + Math.max(1, w);
      if (next < cost[nb]!) {
        cost[nb] = next;
        owner[nb] = owner[c]!;
        heap.push(next, nb);
      }
    }
  }
  for (let i = 0; i < mesh.n; i++) if (terrain.land[i] === 0) owner[i] = -1;
  return owner;
}

/** Give crumbs cut off from their realm to whichever realm surrounds them. */
function absorbExclaves(mesh: Mesh, terrain: Terrain, owner: Int32Array, capitals: number[]): void {
  for (let pass = 0; pass < 4; pass++) {
    const seen = new Uint8Array(mesh.n);
    let changed = false;
    for (let i = 0; i < mesh.n; i++) {
      if (seen[i] === 1 || terrain.land[i] === 0) continue;
      const cells = [i];
      seen[i] = 1;
      const rim = new Map<number, number>();
      for (let k = 0; k < cells.length; k++) {
        const c = cells[k]!;
        for (let j = mesh.adjStart[c]!; j < mesh.adjStart[c + 1]!; j++) {
          const nb = mesh.adj[j]!;
          if (terrain.land[nb] === 0) continue;
          if (owner[nb] === owner[i]) {
            if (seen[nb] === 0) {
              seen[nb] = 1;
              cells.push(nb);
            }
          } else rim.set(owner[nb]!, (rim.get(owner[nb]!) ?? 0) + 1);
        }
      }
      if (rim.size === 0 || cells.length > 30 || cells.some((c) => capitals.includes(c))) continue;
      let best = -1;
      for (const [r, v] of rim) if (best < 0 || v > rim.get(best)! || (v === rim.get(best)! && r < best)) best = r;
      for (const c of cells) owner[c] = best;
      changed = true;
    }
    if (!changed) break;
  }
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

function describe(kind: SiteFacts, realm: Realm, rank: number, rng: RNG, dx: number, dy: number): string {
  const where = kind.mouth ? 'at a river mouth'
    : kind.confluence ? 'where two rivers meet'
      : kind.lake ? 'beside the lake'
        : kind.port ? 'on the open coast'
          : kind.river ? 'at a river crossing'
            : kind.hill ? 'on high ground' : 'in the open country';
  if (rank === 1) return `Capital of ${realm.name}, ${where}. ${rng.intRange(3, 9)} parishes and a customs house.`;
  const bearing = COMPASS[Math.round((Math.atan2(dx, -dy) / (Math.PI * 2)) * 8 + 8) % 8]!;
  const trade = rng.pick(
    kind.port ? ['Salt and herring', 'Shipwrights', 'Rope and sailcloth', 'Cod and train oil']
      : kind.river ? ['Corn mills', 'Tanneries', 'Barge tolls', 'Fulling mills']
        : kind.hill ? ['Slate and wool', 'Lead mines', 'Summer pasture', 'Charcoal']
          : ['Barley and horses', 'A cattle fair', 'Flax and linen', 'A hiring market'],
  );
  return `${rank === 2 ? 'Market town' : 'Village'} in the ${bearing} of ${realm.name}, ${where}. ${trade}.`;
}

export interface Settlement {
  cities: City[];
  realms: Realm[];
  realmOf: Int32Array;
  borders: Border[];
}

export function settle(
  options: HachureOptions, mesh: Mesh, terrain: Terrain, hydro: Hydrology, rivers: readonly River[], rng: RNG,
): Settlement {
  let landCells = 0;
  for (let i = 0; i < mesh.n; i++) landCells += terrain.land[i]!;
  const sites = surveySites(mesh, terrain, hydro, rivers, rng.fork('sites'));
  const towns = pickTowns(mesh, sites, landCells);
  // Capitals: strong sites, each as far as possible from the ones before it.
  // A capital needs a hinterland, so small islands are passed over.
  const mass = new Int32Array(mesh.n);
  for (const cells of components(mesh, (c) => terrain.land[c] === 1)) for (const c of cells) mass[c] = cells.length;
  const capitals: number[] = [];
  const count = Math.min(options.realms, towns.length);
  while (capitals.length < count) {
    let best = -1;
    let bestScore = -Infinity;
    towns.forEach((c, i) => {
      if (capitals.includes(c)) return;
      let gap = 420;
      for (const o of capitals) gap = Math.min(gap, Math.hypot(mesh.x[o]! - mesh.x[c]!, mesh.y[o]! - mesh.y[c]!));
      const score = gap - i * 3.2 + (terrain.coastDistance[c]! > 2 ? 18 : 0) - (mass[c]! < landCells * 0.1 ? 500 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    });
    capitals.push(best);
  }
  const riverCells = new Set<number>();
  for (const r of rivers) if (r.cells.length > 6) for (const c of r.cells) riverCells.add(c);
  const realmOf = growRealms(mesh, terrain, hydro, riverCells, capitals, rng.fork('realms'));
  absorbExclaves(mesh, terrain, realmOf, capitals);

  const nameRng = rng.fork('names');
  const used = new Set<string>();
  const families = nameRng.shuffle([0, 1, 2, 3, 4]);
  const realms: Realm[] = capitals.map((capital, id) => {
    const language = makeLanguage(nameRng.fork('lang' + id), families[id % families.length]!);
    const name = uniqueName(used, () => realmName(language, nameRng));
    const cells: number[] = [];
    for (let i = 0; i < mesh.n; i++) if (realmOf[i] === id) cells.push(i);
    const loops = regionLoops(mesh, (c) => realmOf[c] === id).map((l) => smoothLoop(l.points));
    return { id, name, capital, cells, loops, language };
  });

  const cities: City[] = towns.map((cell, i) => {
    const realm = realms[realmOf[cell]!]!;
    const facts = sites.get(cell)!;
    const capital = capitals.includes(cell);
    const rank: 1 | 2 | 3 = capital ? 1 : i < towns.length * 0.42 ? 2 : 3;
    const kind: TownKind = facts.port ? 'port' : facts.lake ? 'lake' : facts.river ? 'river' : facts.hill ? 'hill' : 'plain';
    const name = uniqueName(used, () => townName(realm.language, nameRng, kind));
    const entry = describe(facts, realm, rank, nameRng, mesh.x[cell]! - mesh.x[realm.capital]!, mesh.y[cell]! - mesh.y[realm.capital]!);
    return { id: i, cell, x: mesh.x[cell]!, y: mesh.y[cell]!, rank, name, realm: realm.id, entry };
  });

  const frontier: number[] = [];
  for (let e = 0; e < mesh.edgeCount; e++) {
    const a = mesh.edgeA[e]!;
    const b = mesh.edgeB[e]!;
    if (realmOf[a]! < 0 || realmOf[b]! < 0 || realmOf[a] === realmOf[b]) continue;
    if (hydro.lakeOf[a]! >= 0 || hydro.lakeOf[b]! >= 0) continue;
    frontier.push(e);
  }
  const borders = chainEdges(mesh, frontier).map((c) => ({ edges: c.edges, points: thin(chaikin(c.points, 2, false), 0.09) }));
  return { cities, realms, realmOf, borders };
}
