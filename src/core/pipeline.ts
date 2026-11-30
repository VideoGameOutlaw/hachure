import { classifyBiomes } from './biomes.ts';
import { regionLoops, smoothLoop } from './geometry.ts';
import { buildHydrology } from './hydrology.ts';
import { buildMesh } from './mesh.ts';
import { inventedDate, rootName, uniqueName } from './names.ts';
import { buildRivers } from './rivers.ts';
import { buildRoads } from './roads.ts';
import { RNG } from './rng.ts';
import { settle } from './settlements.ts';
import { buildTerrain, components } from './terrain.ts';
import { DEFAULT_OPTIONS, MAP_HEIGHT, MAP_WIDTH, type HachureOptions, type World } from './types.ts';

export type Phase = 'terrain' | 'water' | 'settlement' | 'finishing';

function listNames(names: readonly string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]!}`;
}

export function generateWorld(
  options: HachureOptions,
  onProgress?: (phase: Phase, fraction: number) => void,
): World {
  const root = new RNG(options.seed);
  onProgress?.('terrain', 0.04);
  const mesh = buildMesh(root.fork('mesh'));
  onProgress?.('terrain', 0.2);
  const terrain = buildTerrain(mesh, options, root.fork('terrain'));
  onProgress?.('water', 0.4);
  const hydro = buildHydrology(mesh, terrain, options.erosion);
  const rivers = buildRivers(mesh, terrain.land, hydro, root.fork('rivers'));
  const coast = regionLoops(mesh, (c) => terrain.land[c] === 1).map((l) => smoothLoop(l.points));
  onProgress?.('water', 0.6);
  const biome = classifyBiomes(mesh, terrain, hydro);
  const settled = settle(options, mesh, terrain, hydro, rivers, root.fork('settlement'));
  const roads = buildRoads(mesh, terrain, hydro, settled.cities);
  onProgress?.('settlement', 0.8);

  const nameRng = root.fork('toponyms');
  const used = new Set<string>([...settled.realms.map((r) => r.name), ...settled.cities.map((c) => c.name)]);
  const fallback = settled.realms[0]!.language;
  const languageAt = (cell: number) => settled.realms[settled.realmOf[cell] ?? -1]?.language ?? fallback;
  const coined = (cell: number): string => uniqueName(used, () => rootName(languageAt(cell), nameRng));
  for (const river of rivers) river.name = `R. ${coined(river.cells[river.cells.length - 1]!)}`;
  for (const lake of hydro.lakes) lake.name = `L. ${coined(lake.outlet)}`;
  const rangeNames = terrain.ridges.map((line) => {
    const p = line[Math.floor(line.length / 2)]!;
    return `${coined(mesh.locate(p.x, p.y))} ${nameRng.pick(['Mountains', 'Hills', 'Heights', 'Range'])}`;
  });
  const sea = coined(settled.realms[0]!.capital);
  const ordered = settled.realms.slice().sort((a, b) => b.cells.length - a.cells.length || a.id - b.id);
  const islandCount = components(mesh, (c) => terrain.land[c] === 1).length - 1;
  let landCells = 0;
  for (let i = 0; i < mesh.n; i++) landCells += terrain.land[i]!;
  onProgress?.('finishing', 0.9);
  return {
    options,
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
    seed: options.seed,
    mesh,
    terrain,
    hydro,
    rivers,
    coast,
    biome,
    cities: settled.cities,
    roads,
    realms: settled.realms,
    realmOf: settled.realmOf,
    borders: settled.borders,
    title: listNames(ordered.map((r) => r.name)),
    date: inventedDate(nameRng),
    seaName: nameRng.chance(0.5) ? `The ${sea} Sea` : `Sea of ${sea}`,
    rangeNames,
    stats: {
      landCells,
      seaCells: mesh.n - landCells,
      riverCount: rivers.length,
      lakeCount: hydro.lakes.length,
      cityCount: settled.cities.length,
      islandCount,
    },
  };
}

export function normalizeOptions(input: Partial<HachureOptions>): HachureOptions {
  const clamp = (v: unknown, lo: number, hi: number, fallback: number): number => {
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  };
  const seedRaw = typeof input.seed === 'string' ? input.seed : DEFAULT_OPTIONS.seed;
  const seed = seedRaw.replace(/[^\w \-]/g, '').trim().slice(0, 48) || DEFAULT_OPTIONS.seed;
  return {
    seed,
    land: clamp(input.land, 0.28, 0.68, DEFAULT_OPTIONS.land),
    ruggedness: clamp(input.ruggedness, 0, 1, DEFAULT_OPTIONS.ruggedness),
    wetness: clamp(input.wetness, 0, 1, DEFAULT_OPTIONS.wetness),
    erosion: clamp(input.erosion, 0, 1, DEFAULT_OPTIONS.erosion),
    realms: Math.round(clamp(input.realms, 1, 8, DEFAULT_OPTIONS.realms)),
  };
}
