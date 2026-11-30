import { BIOME, type Hydrology, type Mesh, type Terrain } from './types.ts';

export function classifyBiomes(mesh: Mesh, terrain: Terrain, hydro: Hydrology): Uint8Array {
  const biome = new Uint8Array(mesh.n);
  for (let i = 0; i < mesh.n; i++) {
    if (terrain.land[i] === 0) continue;
    const e = hydro.elevation[i]!;
    const wet = terrain.rainfall[i]!;
    const warm = terrain.temperature[i]!;
    if (e > 0.52) biome[i] = BIOME.alpine;
    else if (e > 0.36) biome[i] = BIOME.moor;
    else if (e < 0.06 && wet > 1.25 && hydro.flux[i]! > hydro.riverThreshold) biome[i] = BIOME.marsh;
    else if (wet < 0.62) biome[i] = warm > 0.45 ? BIOME.dry : BIOME.moor;
    else if (wet < 0.9) biome[i] = BIOME.grass;
    else biome[i] = warm < 0.42 ? BIOME.conifer : BIOME.wood;
  }
  // One majority pass so washes have broad, hand-laid edges.
  const out = Uint8Array.from(biome);
  for (let i = 0; i < mesh.n; i++) {
    if (terrain.land[i] === 0) continue;
    const votes = new Map<number, number>([[biome[i]!, 2]]);
    for (let k = mesh.adjStart[i]!; k < mesh.adjStart[i + 1]!; k++) {
      const b = biome[mesh.adj[k]!]!;
      if (b !== BIOME.sea) votes.set(b, (votes.get(b) ?? 0) + 1);
    }
    let best = biome[i]!;
    for (const [b, v] of votes) if (v > votes.get(best)! || (v === votes.get(best)! && b < best)) best = b;
    out[i] = best;
  }
  return out;
}
