// Seeded pseudo-random numbers. The hash and generator are separated so a
// single seed string yields a stable stream on every platform.

export type Seed = string | number;

export function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function next(): number {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

export function mulberry32(a: number): () => number {
  let state = a | 0;
  return function next(): number {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RNG {
  private nextValue: () => number;
  private spare: number | null = null;

  constructor(seed: Seed) {
    this.nextValue = mulberry32(xmur3(String(seed))());
  }

  next(): number {
    return this.nextValue();
  }

  uint32(): number {
    return (this.next() * 4294967296) >>> 0;
  }

  float(): number {
    return this.next();
  }

  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  intRange(a: number, b: number): number {
    return a + Math.floor(this.next() * (b - a + 1));
  }

  pick<T>(arr: readonly T[]): T {
    const item = arr[this.int(arr.length)];
    if (item === undefined) throw new Error('pick from empty array');
    return item;
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  gauss(): number {
    if (this.spare !== null) {
      const v = this.spare;
      this.spare = null;
      return v;
    }
    let u = 0;
    do {
      u = this.next();
    } while (u === 0);
    const v = this.next();
    const m = Math.sqrt(-2 * Math.log(u));
    this.spare = m * Math.sin(2 * Math.PI * v);
    return m * Math.cos(2 * Math.PI * v);
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const t = arr[i] as T;
      arr[i] = arr[j] as T;
      arr[j] = t;
    }
    return arr;
  }

  fork(salt: Seed): RNG {
    return new RNG(this.uint32() ^ xmur3(String(salt))());
  }
}

export function makeRng(seed: Seed): RNG {
  return new RNG(seed);
}
