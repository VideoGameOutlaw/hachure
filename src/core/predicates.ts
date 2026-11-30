// Exact geometric predicates for points snapped to an integer lattice.
//
// The Delaunay builder quantises its input to integers with |v| < 2^22.
// On such inputs the orientation test below is exact in plain float64
// arithmetic (every intermediate value is an integer below 2^53), and the
// incircle test combines a floating-point filter (Shewchuk-style error
// bound) with an exact BigInt fallback for near-degenerate cases.
//
// Precondition: all coordinates must be integer-valued with magnitude
// below 2^22. The caller (delaunay.ts) guarantees this by snapping.

export function orient(
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number,
): number {
  const left = (ax - cx) * (by - cy);
  const right = (ay - cy) * (bx - cx);
  if (left > right) return 1;
  if (left < right) return -1;
  return 0;
}

// incircle for a counter-clockwise triangle (a, b, c): returns 1 when d is
// strictly inside the circumcircle, -1 when strictly outside, 0 when
// exactly on it. If orient(a,b,c) < 0 the sign flips; use incircleCCW.
export function incircle(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): number {
  const adx = ax - dx;
  const ady = ay - dy;
  const bdx = bx - dx;
  const bdy = by - dy;
  const cdx = cx - dx;
  const cdy = cy - dy;

  const bdxcdy = bdx * cdy;
  const cdxbdy = cdx * bdy;
  const cdxady = cdx * ady;
  const adxcdy = adx * cdy;
  const adxbdy = adx * bdy;
  const bdxady = bdx * ady;

  const alift = adx * adx + ady * ady;
  const blift = bdx * bdx + bdy * bdy;
  const clift = cdx * cdx + cdy * cdy;

  const ab = bdxcdy - cdxbdy;
  const bc = cdxady - adxcdy;
  const ca = adxbdy - bdxady;
  const det = alift * ab + blift * bc + clift * ca;

  const permanent =
    (Math.abs(bdxcdy) + Math.abs(cdxbdy)) * alift +
    (Math.abs(cdxady) + Math.abs(adxcdy)) * blift +
    (Math.abs(adxbdy) + Math.abs(bdxady)) * clift;
  const errbound = 1.2e-14 * permanent;
  if (det > errbound) return 1;
  if (det < -errbound) return -1;
  if (det !== 0 || permanent !== 0) {
    return incircleExact(ax, ay, bx, by, cx, cy, dx, dy);
  }
  return 0;
}

function incircleExact(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): number {
  const adx = BigInt(ax) - BigInt(dx);
  const ady = BigInt(ay) - BigInt(dy);
  const bdx = BigInt(bx) - BigInt(dx);
  const bdy = BigInt(by) - BigInt(dy);
  const cdx = BigInt(cx) - BigInt(dx);
  const cdy = BigInt(cy) - BigInt(dy);

  const alift = adx * adx + ady * ady;
  const blift = bdx * bdx + bdy * bdy;
  const clift = cdx * cdx + cdy * cdy;

  const det =
    alift * (bdx * cdy - cdx * bdy) +
    blift * (cdx * ady - adx * cdy) +
    clift * (adx * bdy - bdx * ady);
  if (det > 0n) return 1;
  if (det < 0n) return -1;
  return 0;
}

// Orientation-independent wrapper: orients (a,b,c) CCW first.
export function incircleCCW(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): number {
  const o = orient(ax, ay, bx, by, cx, cy);
  if (o === 0) return 0;
  if (o > 0) return incircle(ax, ay, bx, by, cx, cy, dx, dy);
  return incircle(ax, ay, cx, cy, bx, by, dx, dy);
}

export function circumcenter(
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number,
): { x: number; y: number } | null {
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (d === 0) return null;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  return {
    x: (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d,
    y: (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d,
  };
}
