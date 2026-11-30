import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RNG } from '../src/core/rng.ts';

describe('RNG', () => {
  it('is deterministic for the same seed', () => {
    const a = new RNG('hachure-7');
    const b = new RNG('hachure-7');
    for (let i = 0; i < 1000; i++) assert.equal(a.float(), b.float());
  });

  it('differs across seeds', () => {
    const a = new RNG('a');
    const b = new RNG('b');
    let same = 0;
    for (let i = 0; i < 50; i++) if (a.float() === b.float()) same++;
    assert.ok(same < 5);
  });

  it('stays inside requested ranges', () => {
    const r = new RNG('ranges');
    for (let i = 0; i < 5000; i++) {
      const f = r.float();
      assert.ok(f >= 0 && f < 1);
      const v = r.range(-3, 7);
      assert.ok(v >= -3 && v < 7);
      const n = r.int(10);
      assert.ok(Number.isInteger(n) && n >= 0 && n < 10);
    }
  });

  it('gaussian has mean near 0 and variance near 1', () => {
    const r = new RNG('gauss');
    const n = 20000;
    let m = 0;
    let m2 = 0;
    for (let i = 0; i < n; i++) {
      const g = r.gauss();
      m += g;
      m2 += g * g;
    }
    m /= n;
    const v = m2 / n - m * m;
    assert.ok(Math.abs(m) < 0.05, `mean ${m}`);
    assert.ok(Math.abs(v - 1) < 0.1, `var ${v}`);
  });

  it('fork is deterministic and independent', () => {
    const a = new RNG('parent');
    const b = new RNG('parent');
    const fa = a.fork('child');
    const fb = b.fork('child');
    for (let i = 0; i < 100; i++) assert.equal(fa.float(), fb.float());
    const other = a.fork('other');
    assert.notEqual(fa.float(), other.float());
  });
});
