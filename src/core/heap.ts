// Binary min-heap keyed by a number, carrying an integer payload. Stable
// enough for terrain work (ties are broken by insertion order).

export class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  private seq: number[] = [];
  private counter = 0;

  get size(): number {
    return this.keys.length;
  }

  push(key: number, value: number): void {
    this.keys.push(key);
    this.vals.push(value);
    this.seq.push(this.counter++);
    this.up(this.keys.length - 1);
  }

  pop(): { key: number; value: number } | null {
    const n = this.keys.length;
    if (n === 0) return null;
    const key = this.keys[0] as number;
    const value = this.vals[0] as number;
    const lastKey = this.keys.pop() as number;
    const lastVal = this.vals.pop() as number;
    const lastSeq = this.seq.pop() as number;
    if (n > 1) {
      this.keys[0] = lastKey;
      this.vals[0] = lastVal;
      this.seq[0] = lastSeq;
      this.down(0);
    }
    return { key, value };
  }

  private less(a: number, b: number): boolean {
    const ka = this.keys[a] as number;
    const kb = this.keys[b] as number;
    if (ka !== kb) return ka < kb;
    return (this.seq[a] as number) < (this.seq[b] as number);
  }

  private swap(a: number, b: number): void {
    const k = this.keys[a] as number;
    const v = this.vals[a] as number;
    const s = this.seq[a] as number;
    this.keys[a] = this.keys[b] as number;
    this.vals[a] = this.vals[b] as number;
    this.seq[a] = this.seq[b] as number;
    this.keys[b] = k;
    this.vals[b] = v;
    this.seq[b] = s;
  }

  private up(i: number): void {
    let idx = i;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (!this.less(idx, parent)) break;
      this.swap(idx, parent);
      idx = parent;
    }
  }

  private down(i: number): void {
    let idx = i;
    const n = this.keys.length;
    for (;;) {
      const left = idx * 2 + 1;
      const right = left + 1;
      let smallest = idx;
      if (left < n && this.less(left, smallest)) smallest = left;
      if (right < n && this.less(right, smallest)) smallest = right;
      if (smallest === idx) break;
      this.swap(idx, smallest);
      idx = smallest;
    }
  }
}
