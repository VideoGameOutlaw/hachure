import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { triangulate, type Site, type Triangulation } from '../src/core/delaunay.ts';
import { incircleCCW, orient } from '../src/core/predicates.ts';
import { RNG } from '../src/core/rng.ts';

function intSites(rng: RNG, n: number, span = 400000): Site[] {
  const seen = new Set<string>();
  const pts: Site[] = [];
  while (pts.length < n) {
    const x = Math.floor(rng.range(-span, span));
    const y = Math.floor(rng.range(-span, span));
    const k = `${x},${y}`;
    if (seen.has(k)) continue;
    seen.add(k);
    pts.push({ x, y });
  }
  return pts;
}

function checkEmptyCircle(sites: readonly Site[], mesh: Triangulation): void {
  const { A, B, C, N, count } = mesh.triangles;
  const px = sites.map((s) => s.x);
  const py = sites.map((s) => s.y);
  for (let t = 0; t < count; t++) {
    const a = A[t]!;
    const b = B[t]!;
    const c = C[t]!;
    assert.notEqual(orient(px[a]!, py[a]!, px[b]!, py[b]!, px[c]!, py[c]!), 0, 'degenerate triangle emitted');
    for (let e = 0; e < 3; e++) {
      const g = N[t * 3 + e]!;
      if (g < 0) continue;
      const ga = A[g]!;
      const gb = B[g]!;
      const gc = C[g]!;
      const x = ga !== a && ga !== b && ga !== c ? ga : gb !== a && gb !== b && gb !== c ? gb : gc;
      assert.ok(
        incircleCCW(px[a]!, py[a]!, px[b]!, py[b]!, px[c]!, py[c]!, px[x]!, py[x]!) <= 0,
        `Delaunay violated at tri ${t}`,
      );
    }
  }
}

function checkAdjacencySymmetric(mesh: Triangulation): void {
  for (let i = 0; i < mesh.n; i++) {
    for (const j of mesh.adjacent[i]!) {
      assert.ok(mesh.adjacent[j]!.includes(i), `asymmetric adjacency ${i}-${j}`);
    }
  }
}

function checkEuler(mesh: Triangulation): void {
  const { A, B, C, count } = mesh.triangles;
  const edges = new Set<number>();
  for (let t = 0; t < count; t++) {
    const vs = [A[t]!, B[t]!, C[t]!];
    for (let e = 0; e < 3; e++) {
      const u = vs[e]!;
      const v = vs[(e + 1) % 3]!;
      edges.add(u < v ? u * mesh.n + v : v * mesh.n + u);
    }
  }
  const h = mesh.hull.length;
  assert.equal(count * 3, edges.size * 2 - h, 'edge count relation');
  assert.equal(mesh.n - edges.size + count, 1, 'Euler characteristic');
  assert.ok(h >= 3);
}

describe('Delaunay', () => {
  it('empty circumcircle on random sets', () => {
    for (const seed of ['d1', 'd2', 'd3']) {
      const rng = new RNG(seed);
      const sites = intSites(rng, 300);
      const mesh = triangulate(sites);
      checkEmptyCircle(sites, mesh);
      checkAdjacencySymmetric(mesh);
      checkEuler(mesh);
    }
  });

  it('handles a larger random set', () => {
    const rng = new RNG('d-big');
    const sites = intSites(rng, 1200);
    const mesh = triangulate(sites);
    checkEmptyCircle(sites, mesh);
    checkEuler(mesh);
  });

  it('handles degenerate sets: grid and cocircular', () => {
    const grid: Site[] = [];
    for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) grid.push({ x: i * 1000, y: j * 1000 });
    const gm = triangulate(grid);
    checkEmptyCircle(grid, gm);
    checkEuler(gm);
    assert.equal(gm.triangles.count, 2 * 144 - 2 - 44);

    const circle: Site[] = [];
    for (let i = 0; i < 24; i++) {
      circle.push({
        x: Math.round(100000 * Math.cos((2 * Math.PI * i) / 24)),
        y: Math.round(100000 * Math.sin((2 * Math.PI * i) / 24)),
      });
    }
    const cm = triangulate(circle);
    checkEmptyCircle(circle, cm);
  });

  it('handles collinear-plus-one and tiny inputs', () => {
    const pts: Site[] = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 2000, y: 0 },
      { x: 1000, y: 1000 },
    ];
    const m = triangulate(pts);
    checkEmptyCircle(pts, m);

    const tri = triangulate([
      { x: 0, y: 0 },
      { x: 5000, y: 0 },
      { x: 0, y: 5000 },
    ]);
    assert.equal(tri.triangles.count, 1);
    assert.deepEqual([...tri.hull].sort((a, b) => a - b), [0, 1, 2]);
  });
});
