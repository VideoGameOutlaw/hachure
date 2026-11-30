import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ValueNoise } from '../src/core/noise.ts';
import { RNG } from '../src/core/rng.ts';

describe('ValueNoise', () => {
  it('is deterministic for the same seed', () => {
    const a = new ValueNoise(new RNG('n1'));
    const b = new ValueNoise(new RNG('n1'));
    for (let i = 0; i < 200; i++) {
      const x = i * 0.37 - 5;
      const y = i * 0.11 + 2;
      assert.equal(a.noise2(x, y), b.noise2(x, y));
      assert.equal(a.fbm(x, y, 4), b.fbm(x, y, 4));
      assert.equal(a.ridged(x, y, 4), b.ridged(x, y, 4));
    }
  });

  it('stays within [-1, 1] for noise and fbm', () => {
    const n = new ValueNoise(new RNG('bounds'));
    for (let i = 0; i < 2000; i++) {
      const x = (i % 53) * 0.731 - 19;
      const y = Math.floor(i / 53) * 0.917 - 4;
      const v = n.noise2(x, y);
      assert.ok(v >= -1 && v <= 1, `noise ${v}`);
      const f = n.fbm(x, y, 5);
      assert.ok(f >= -1 && f <= 1, `fbm ${f}`);
      const r = n.ridged(x, y, 5);
      assert.ok(r >= 0 && r <= 1, `ridged ${r}`);
    }
  });

  it('is continuous: nearby samples are close', () => {
    const n = new ValueNoise(new RNG('smooth'));
    let worst = 0;
    for (let i = 0; i < 500; i++) {
      const x = (i * 0.613) % 20 - 10;
      const y = (i * 0.377) % 20 - 10;
      const d = Math.abs(n.fbm(x, y, 4) - n.fbm(x + 0.01, y + 0.01, 4));
      if (d > worst) worst = d;
    }
    assert.ok(worst < 0.05, `worst step ${worst}`);
  });

  it('fbm variance shrinks toward the mean far from structure (sanity: not constant)', () => {
    const n = new ValueNoise(new RNG('varied'));
    const vals = [];
    for (let i = 0; i < 500; i++) vals.push(n.fbm(i * 0.43, i * 0.19, 4));
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const v = vals.reduce((a, b) => a + (b - mean) * (b - mean), 0) / vals.length;
    assert.ok(v > 0.005, `variance ${v} suspiciously small`);
  });
});
