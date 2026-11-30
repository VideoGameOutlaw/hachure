import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, encodeState, parseState } from '../src/core/hash.ts';
import { LAYER_IDS, STYLE_IDS } from '../src/core/types.ts';

describe('shareable URL state', () => {
  it('round-trips the default state', () => {
    const state = defaultState();
    const parsed = parseState(encodeState(state));
    assert.deepEqual(parsed.options, state.options);
    assert.equal(parsed.style, state.style);
    assert.deepEqual(parsed.layers, state.layers);
  });

  it('clamps malformed and out-of-range values', () => {
    const parsed = parseState('#s=<script>&l=999&r=-40&w=abc&e=200&n=99&st=wat&ly=relief,not-a-layer,rivers');
    assert.ok(parsed.options.land <= 0.68);
    assert.ok(parsed.options.ruggedness >= 0);
    assert.ok(parsed.options.erosion <= 1);
    assert.equal(parsed.options.realms, 8);
    assert.equal(parsed.style, 'copperplate');
    assert.deepEqual(parsed.layers, ['relief', 'rivers']);
    assert.ok(!parsed.options.seed.includes('<'));
  });

  it('keeps style and layer choices stable through encoding', () => {
    for (const style of STYLE_IDS) {
      const state = {
        options: { seed: 'hash-test', land: 0.44, ruggedness: 0.61, wetness: 0.39, erosion: 0.7, realms: 3 },
        style,
        layers: LAYER_IDS.filter((l) => l !== 'roads' && l !== 'forests'),
      };
      const parsed = parseState(encodeState(state));
      assert.equal(parsed.style, style);
      assert.deepEqual(parsed.layers, state.layers);
      assert.equal(parsed.options.seed, state.options.seed);
      assert.equal(parsed.options.realms, 3);
    }
  });

  it('rejects unknown values without throwing', () => {
    assert.doesNotThrow(() => parseState(''));
    assert.doesNotThrow(() => parseState('#%%%'));
    assert.doesNotThrow(() => parseState('#ly='));
  });

  it('produces a compact hash', () => {
    const hash = encodeState(defaultState());
    assert.ok(hash.startsWith('#s='));
    assert.ok(hash.length < 100);
  });
});
