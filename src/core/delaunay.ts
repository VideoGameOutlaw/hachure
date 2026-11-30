import { orient, incircleCCW } from './predicates.ts';

export interface Site {
  x: number;
  y: number;
}

export interface TriangleMesh {
  A: Int32Array;
  B: Int32Array;
  C: Int32Array;
  N: Int32Array;
  count: number;
}

export interface Triangulation {
  n: number;
  triangles: TriangleMesh;
  adjacent: Int32Array[];
  hull: number[];
}

// Incremental Delaunay triangulation: point insertion with Lawson flips.
//
// Input points are snapped to integers with |coord| < 2^22, so `orient` is
// exact in float64 and `incircleCCW` falls back to exact BigInt arithmetic
// near degeneracy. Cocircular points never flip, which still yields a valid
// triangulation (just an arbitrary diagonal choice), so degenerate sets
// cannot break the structure: splits of non-degenerate triangles by an
// interior (or on-edge) point always produce non-degenerate children.
//
// Insertion order uses a deterministic bit-reversal permutation, which
// spreads consecutive insertions across the domain and keeps point location
// by triangle walking fast without any randomness.

function reversedBits(i: number, bits: number): number {
  let r = 0;
  for (let b = 0; b < bits; b++) {
    r = (r << 1) | ((i >>> b) & 1);
  }
  return r;
}

export function insertionOrder(n: number): number[] {
  const bits = Math.max(1, Math.ceil(Math.log2(n)));
  const order: number[] = [];
  const seen = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const j = reversedBits(i, bits);
    if (j < n && seen[j] === 0) {
      seen[j] = 1;
      order.push(j);
    }
  }
  for (let i = 0; i < n; i++) if (seen[i] === 0) order.push(i);
  return order;
}

export function triangulate(sites: readonly Site[]): Triangulation {
  const n = sites.length;
  if (n < 3) throw new Error('triangulate needs at least 3 points');

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of sites) {
    if (s.x < minX) minX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.x > maxX) maxX = s.x;
    if (s.y > maxY) maxY = s.y;
  }

  const px: number[] = [];
  const py: number[] = [];
  for (const s of sites) {
    px.push(Math.round(s.x));
    py.push(Math.round(s.y));
  }

  // Supertriangle, counter-clockwise, strictly containing the bbox.
  const S = 3000000;
  const sA = n;
  const sB = n + 1;
  const sC = n + 2;
  px.push(minX - S, maxX + S, (minX + maxX) / 2);
  py.push(minY - S, minY - S, maxY + S);

  const TA: number[] = [sA];
  const TB: number[] = [sB];
  const TC: number[] = [sC];
  const N0: number[] = [-1];
  const N1: number[] = [-1];
  const N2: number[] = [-1];

  const edgeU = (t: number, e: number): number =>
    (e === 0 ? TA[t]! : e === 1 ? TB[t]! : TC[t]!);
  const edgeV = (t: number, e: number): number =>
    (e === 0 ? TB[t]! : e === 1 ? TC[t]! : TA[t]!);
  const thirdV = (t: number, e: number): number =>
    (e === 0 ? TC[t]! : e === 1 ? TA[t]! : TB[t]!);

  function setNeigh(t: number, e: number, g: number): void {
    if (e === 0) N0[t] = g;
    else if (e === 1) N1[t] = g;
    else N2[t] = g;
  }
  function getNeigh(t: number, e: number): number {
    return e === 0 ? N0[t]! : e === 1 ? N1[t]! : N2[t]!;
  }
  function addTri(a: number, b: number, c: number): number {
    TA.push(a);
    TB.push(b);
    TC.push(c);
    N0.push(-1);
    N1.push(-1);
    N2.push(-1);
    return TA.length - 1;
  }

  // Redirect neighbour g's edge (v,u) to point at t.
  function relinkAcross(g: number, u: number, v: number, t: number): void {
    if (g < 0) return;
    for (let f = 0; f < 3; f++) {
      if (edgeU(g, f) === v && edgeV(g, f) === u) {
        setNeigh(g, f, t);
        return;
      }
    }
  }

  function findEdge(g: number, u: number, v: number): number {
    for (let f = 0; f < 3; f++) {
      if (edgeU(g, f) === u && edgeV(g, f) === v) return f;
    }
    return -1;
  }

  const flipStack: number[] = [];

  function tryFlip(t: number, e: number): void {
    const g = getNeigh(t, e);
    if (g < 0) return;
    const u = edgeU(t, e);
    const v = edgeV(t, e);
    const w = thirdV(t, e);
    const f = findEdge(g, v, u);
    if (f < 0) return;
    const x = thirdV(g, f);
    // (u,v,w) is CCW because it is a cyclic rotation of t's vertices.
    if (incircleCCW(px[u]!, py[u]!, px[v]!, py[v]!, px[w]!, py[w]!, px[x]!, py[x]!) <= 0) {
      return;
    }
    const tE1 = (e + 1) % 3;
    const tE2 = (e + 2) % 3;
    const fE1 = (f + 1) % 3;
    const fE2 = (f + 2) % 3;
    const nTU = getNeigh(t, tE2); // across (w,u)
    const nTV = getNeigh(t, tE1); // across (v,w)
    const nGU = getNeigh(g, fE1); // across (u,x)
    const nGX = getNeigh(g, fE2); // across (x,v)
    // New triangles (u,x,w) and (v,w,x), both CCW.
    TA[t] = u; TB[t] = x; TC[t] = w;
    TA[g] = v; TB[g] = w; TC[g] = x;
    setNeigh(t, 0, nGU);
    setNeigh(t, 1, g);
    setNeigh(t, 2, nTU);
    setNeigh(g, 0, nTV);
    setNeigh(g, 1, t);
    setNeigh(g, 2, nGX);
    relinkAcross(nGU, u, x, t);
    relinkAcross(nTU, w, u, t);
    relinkAcross(nTV, v, w, g);
    relinkAcross(nGX, x, v, g);
    flipStack.push(t, 0, t, 2, g, 0, g, 2);
  }

  function drainFlips(): void {
    while (flipStack.length > 0) {
      const e = flipStack.pop();
      const t = flipStack.pop();
      if (t === undefined || e === undefined) break;
      if (t >= TA.length) continue;
      tryFlip(t, e);
    }
  }

  function locate(pi: number): { t: number; onEdge: number } {
    let t = hint;
    if (t < 0 || t >= TA.length) t = 0;
    let steps = 0;
    for (;;) {
      let moved = false;
      for (let e = 0; e < 3; e++) {
        const u = edgeU(t, e);
        const v = edgeV(t, e);
        const o = orient(px[u]!, py[u]!, px[v]!, py[v]!, px[pi]!, py[pi]!);
        if (o < 0) {
          t = getNeigh(t, e);
          if (t < 0) t = 0;
          moved = true;
          break;
        }
        if (o === 0) {
          // Exactly on the supporting line: check the segment.
          const dux = px[pi]! - px[u]!;
          const duy = py[pi]! - py[u]!;
          const dvx = px[pi]! - px[v]!;
          const dvy = py[pi]! - py[v]!;
          if (dux * dvx + duy * dvy < 0) return { t, onEdge: e };
        }
      }
      if (!moved) return { t, onEdge: -1 };
      steps++;
      if (steps > TA.length + 10) {
        // Paranoia fallback: exact linear scan.
        for (let k = 0; k < TA.length; k++) {
          const a = TA[k]!;
          const b = TB[k]!;
          const c = TC[k]!;
          const o1 = orient(px[a]!, py[a]!, px[b]!, py[b]!, px[pi]!, py[pi]!);
          const o2 = orient(px[b]!, py[b]!, px[c]!, py[c]!, px[pi]!, py[pi]!);
          const o3 = orient(px[c]!, py[c]!, px[a]!, py[a]!, px[pi]!, py[pi]!);
          if (o1 >= 0 && o2 >= 0 && o3 >= 0) return { t: k, onEdge: -1 };
        }
        throw new Error('locate failed: point outside triangulation');
      }
    }
  }

  function splitInterior(t: number, pi: number): void {
    const a = TA[t]!;
    const b = TB[t]!;
    const c = TC[t]!;
    const n0 = N0[t]!;
    const n1 = N1[t]!;
    const n2 = N2[t]!;
    const t2 = addTri(b, c, pi);
    const t3 = addTri(c, a, pi);
    TA[t] = a; TB[t] = b; TC[t] = pi;
    setNeigh(t, 0, n0);
    setNeigh(t, 1, t2);
    setNeigh(t, 2, t3);
    setNeigh(t2, 0, n1);
    setNeigh(t2, 1, t3);
    setNeigh(t2, 2, t);
    setNeigh(t3, 0, n2);
    setNeigh(t3, 1, t);
    setNeigh(t3, 2, t2);
    relinkAcross(n0, a, b, t);
    relinkAcross(n1, b, c, t2);
    relinkAcross(n2, c, a, t3);
    for (const q of [t, t2, t3]) flipStack.push(q, 0, q, 1, q, 2);
    drainFlips();
  }

  function splitOnEdge(t: number, e: number, pi: number): void {
    const g = getNeigh(t, e);
    const u = edgeU(t, e);
    const v = edgeV(t, e);
    const w = thirdV(t, e);
    if (g < 0) throw new Error('splitOnEdge hit hull edge');
    const f = findEdge(g, v, u);
    if (f < 0) throw new Error('splitOnEdge adjacency broken');
    const x = thirdV(g, f);
    const tEU1 = (e + 1) % 3;
    const tEU2 = (e + 2) % 3;
    const gEU1 = (f + 1) % 3;
    const gEU2 = (f + 2) % 3;
    const nTW = getNeigh(t, tEU1); // across (v,w)
    const nTU = getNeigh(t, tEU2); // across (w,u)
    const nGX = getNeigh(g, gEU1); // across (u,x)
    const nGV = getNeigh(g, gEU2); // across (x,v)
    // T -> (u,p,w),(p,v,w); G -> (v,p,x),(p,u,x). All CCW.
    const t2 = addTri(pi, v, w);
    const g2 = addTri(pi, u, x);
    TA[t] = u; TB[t] = pi; TC[t] = w;
    TA[g] = v; TB[g] = pi; TC[g] = x;
    setNeigh(t, 0, g2);
    setNeigh(t, 1, t2);
    setNeigh(t, 2, nTU);
    setNeigh(t2, 0, g);
    setNeigh(t2, 1, nTW);
    setNeigh(t2, 2, t);
    setNeigh(g, 0, t2);
    setNeigh(g, 1, g2);
    setNeigh(g, 2, nGV);
    setNeigh(g2, 0, t);
    setNeigh(g2, 1, nGX);
    setNeigh(g2, 2, g);
    relinkAcross(nTU, w, u, t);
    relinkAcross(nTW, v, w, t2);
    relinkAcross(nGV, x, v, g);
    relinkAcross(nGX, u, x, g2);
    for (const q of [t, t2, g, g2]) flipStack.push(q, 0, q, 1, q, 2);
    drainFlips();
  }

  let hint = 0;
  const order = insertionOrder(n);
  for (const pi of order) {
    const { t, onEdge } = locate(pi);
    if (onEdge >= 0) splitOnEdge(t, onEdge, pi);
    else splitInterior(t, pi);
    hint = TA.length - 1;
  }

  // Drop supertriangle vertices and rebuild adjacency among survivors.
  const keep: number[] = [];
  const remap = new Int32Array(TA.length).fill(-1);
  for (let t = 0; t < TA.length; t++) {
    if (TA[t]! < n && TB[t]! < n && TC[t]! < n) {
      remap[t] = keep.length;
      keep.push(t);
    }
  }
  const m = keep.length;
  const A = new Int32Array(m);
  const B = new Int32Array(m);
  const C = new Int32Array(m);
  const NN = new Int32Array(m * 3).fill(-1);
  const edgeMap = new Map<number, { t: number; e: number }>();
  for (let k = 0; k < m; k++) {
    const t = keep[k]!;
    A[k] = TA[t]!;
    B[k] = TB[t]!;
    C[k] = TC[t]!;
    const vs = [A[k]!, B[k]!, C[k]!];
    for (let e = 0; e < 3; e++) {
      const u = vs[e]!;
      const v = vs[(e + 1) % 3]!;
      const key = u < v ? u * n + v : v * n + u;
      const prev = edgeMap.get(key);
      if (prev === undefined) {
        edgeMap.set(key, { t: k, e });
      } else {
        NN[k * 3 + e] = prev.t;
        NN[prev.t * 3 + prev.e] = k;
        edgeMap.delete(key);
      }
    }
  }

  const adjSets: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let k = 0; k < m; k++) {
    adjSets[A[k]!]!.add(B[k]!); adjSets[A[k]!]!.add(C[k]!);
    adjSets[B[k]!]!.add(A[k]!); adjSets[B[k]!]!.add(C[k]!);
    adjSets[C[k]!]!.add(A[k]!); adjSets[C[k]!]!.add(B[k]!);
  }
  const adjacent = adjSets.map((s) => Int32Array.from(s).sort());

  // Hull: boundary edges chained into loop(s).
  const hullNext = new Map<number, number>();
  for (const { t, e } of edgeMap.values()) {
    const vs = [A[t]!, B[t]!, C[t]!];
    hullNext.set(vs[e]!, vs[(e + 1) % 3]!);
  }
  const hull: number[] = [];
  if (hullNext.size > 0) {
    const start = hullNext.keys().next().value;
    if (start !== undefined) {
      let cur = start;
      do {
        hull.push(cur);
        const next = hullNext.get(cur);
        if (next === undefined) break;
        cur = next;
      } while (cur !== start && hull.length <= n + 1);
    }
  }

  return { n, triangles: { A, B, C, N: NN, count: m }, adjacent, hull };
}
