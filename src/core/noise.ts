import { RNG, type Seed } from './rng.ts';

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Value noise with a hashed integer lattice. Deterministic for a given seed;
// smooth (C1) because of the quintic fade, which is enough for terrain and
// avoids the checkerboard artefacts of raw interpolated noise.
export class ValueNoise {
  private perm: Uint8Array;
  private grad: Float32Array;

  constructor(seed: Seed | RNG) {
    const rng = seed instanceof RNG ? seed : new RNG(seed);
    this.perm = new Uint8Array(512);
    const p: number[] = [];
    for (let i = 0; i < 256; i++) p.push(i);
    rng.shuffle(p);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255] as number;
    const g = new Float32Array(256);
    for (let i = 0; i < 256; i++) g[i] = rng.fork('grad' + i).range(-1, 1);
    this.grad = g;
  }

  private lattice(ix: number, iy: number): number {
    const a = this.perm[(ix & 255) + (this.perm[iy & 255] as number)] as number;
    return this.grad[a] as number;
  }

  noise2(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const a = this.lattice(ix, iy);
    const b = this.lattice(ix + 1, iy);
    const c = this.lattice(ix, iy + 1);
    const d = this.lattice(ix + 1, iy + 1);
    const ux = fade(fx);
    const uy = fade(fy);
    return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
  }

  fbm(x: number, y: number, octaves: number, lacunarity = 2.02, gain = 0.5): number {
    let amp = 0.5;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.noise2(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  ridged(x: number, y: number, octaves: number, lacunarity = 2.1, gain = 0.5): number {
    let amp = 0.5;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const n = this.noise2(x * freq, y * freq);
      sum += amp * (1 - Math.abs(n)) * (1 - Math.abs(n));
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  // Fractal noise remapped to [0, 1].
  fbm01(x: number, y: number, octaves: number): number {
    return this.fbm(x, y, octaves) * 0.5 + 0.5;
  }
}

export function warp2(
  noise: ValueNoise,
  x: number,
  y: number,
  strength: number,
): [number, number] {
  const qx = noise.fbm(x + 5.2, y + 1.3, 3);
  const qy = noise.fbm(x + 1.7, y + 9.2, 3);
  return [x + strength * qx, y + strength * qy];
}
