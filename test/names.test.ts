import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { inventedDate, isPronounceable, makeLanguage, realmName, rootName, townName } from '../src/core/names.ts';
import { RNG } from '../src/core/rng.ts';

describe('names', () => {
  it('builds the same language from the same seed', () => {
    assert.deepEqual(makeLanguage(new RNG('lang-a'), 2), makeLanguage(new RNG('lang-a'), 2));
    assert.notDeepEqual(makeLanguage(new RNG('lang-a'), 2), makeLanguage(new RNG('lang-a'), 3));
  });

  it('coins names of two or three syllables and four to nine letters, without long runs', () => {
    for (let family = 0; family < 5; family++) {
      const rng = new RNG(`family-${family}`);
      const lang = makeLanguage(rng, family);
      const seen = new Set<string>();
      for (let i = 0; i < 300; i++) {
        for (const name of [rootName(lang, rng), realmName(lang, rng), townName(lang, rng, i % 2 === 0 ? 'port' : 'hill')]) {
          assert.match(name, /^[A-Z][a-z]{3,8}$/);
          assert.doesNotMatch(name.toLowerCase(), /[aeiouy]{3}/, name);
          assert.doesNotMatch(name.toLowerCase(), /[^aeiouy]{3}/, name);
          const syllables = name.toLowerCase().match(/[aeiouy]+/g)!.length;
          assert.ok(syllables >= 2 && syllables <= 3, name);
          seen.add(name);
        }
      }
      assert.ok(seen.size > 300, `family ${family} made only ${seen.size} names`);
    }
  });

  it('rejects what cannot be said', () => {
    for (const bad of ['strngth', 'aeiou', 'ox', 'abc', 'bcdfg', 'extraordinary']) assert.equal(isPronounceable(bad), false, bad);
    for (const good of ['barmar', 'steamwold', 'elento']) assert.equal(isPronounceable(good), true, good);
  });

  it('invents an eighteenth century date', () => {
    assert.match(inventedDate(new RNG('date')), /^Anno 17\d\d$/);
  });
});
