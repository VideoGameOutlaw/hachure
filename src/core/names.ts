import type { RNG } from './rng.ts';
import type { LanguageInfo, TownKind } from './types.ts';

interface Family {
  onsets: string[];
  middles: string[];
  vowels: string[];
  codas: string[];
  endings: string[];
  suffixes: Record<TownKind, string[]>;
}

// Each family is a small phonology: what may open a word, what may join two
// syllables, which vowels and final consonants occur, and the place endings.
const FAMILIES: Family[] = [
  {
    onsets: ['h', 'b', 'br', 'd', 'th', 'w', 'st', 'g', 'r', 'l', 'm', 'k', 'f', 's', 'c'],
    middles: ['l', 'r', 'n', 'd', 'ld', 'rn', 'th', 'lm', 'st', 'v', 'nd', 'm'],
    vowels: ['a', 'e', 'o', 'i', 'u', 'a', 'e', 'o', 'ea'],
    codas: ['n', 'r', 'l', 'm', 'd', 'th', 'ld', 'rn', 's', 'k'],
    endings: ['ham', 'wold', 'mark', 'ric', 'land', 'ness'],
    suffixes: {
      port: ['haven', 'wick', 'mouth', 'ness'], river: ['ford', 'bridge', 'wade'], hill: ['don', 'fell', 'cleve'],
      lake: ['mere', 'water'], plain: ['ham', 'ton', 'stead', 'ley', 'worth'],
    },
  },
  {
    onsets: ['l', 'm', 'v', 's', 'c', 'b', 't', 'r', 'p', 'al', 'or', 'el', 'f', 'g', 'n', 'd'],
    middles: ['r', 'l', 'n', 'v', 's', 'm', 'nt', 'rd', 'll', 'ss', 'd', 'st'],
    vowels: ['a', 'e', 'i', 'o', 'a', 'o', 'ia', 'e', 'io'],
    codas: ['', '', 'n', 's', 'r', '', 'l'],
    endings: ['ia', 'ona', 'ara', 'enza', 'ora', 'ano'],
    suffixes: {
      port: ['mar', 'porto', 'ola'], river: ['ponte', 'riva'], hill: ['monte', 'alta'],
      lake: ['lago', 'ena'], plain: ['ino', 'ara', 'ella', 'ate'],
    },
  },
  {
    onsets: ['ll', 'c', 'p', 'tr', 'g', 'gl', 'm', 'b', 'd', 'r', 'n', 'h', 'ar', 'el', 'br'],
    middles: ['r', 'l', 'n', 'dd', 'w', 'rn', 'g', 'nn', 'v', 'lw'],
    vowels: ['a', 'e', 'y', 'o', 'i', 'a', 'e', 'ae', 'wy'],
    codas: ['n', 'r', 'th', 'n', 'l', 'g', 'dd', 'd', 'c'],
    endings: ['ion', 'wen', 'ydd', 'oth', 'arth', 'ain'],
    suffixes: {
      port: ['porth', 'aber', 'mor'], river: ['nant', 'pont', 'rhyd'], hill: ['bryn', 'garth', 'mon'],
      lake: ['lyn', 'mere'], plain: ['an', 'dre', 'wen', 'faen'],
    },
  },
  {
    onsets: ['k', 'v', 's', 'm', 'r', 't', 'zh', 'b', 'dr', 'p', 'ch', 'st', 'n', 'g', 'l', 'z'],
    middles: ['r', 'l', 'v', 'n', 'sk', 'd', 'z', 'm', 'rn', 'st', 'k', 'ch'],
    vowels: ['a', 'e', 'o', 'i', 'a', 'o', 'u', 'ye'],
    codas: ['n', 'r', 'v', 'sk', 'k', 'l', '', 'd'],
    endings: ['ava', 'ovia', 'esk', 'enia', 'iza', 'ograd'],
    suffixes: {
      port: ['mor', 'stan', 'port'], river: ['brod', 'most'], hill: ['gora', 'vrh', 'hum'],
      lake: ['ezer', 'ovo'], plain: ['ov', 'ino', 'ets', 'grad', 'pol'],
    },
  },
  {
    onsets: ['s', 'm', 't', 'k', 'n', 'h', 'r', 'j', 'sh', 'l', 'd', 'b', 'q', 'az', 'an', 'is'],
    middles: ['r', 'm', 'l', 'sh', 'n', 'd', 'z', 'h', 'rm', 'f', 'b', 'nd'],
    vowels: ['a', 'i', 'u', 'a', 'a', 'e', 'i', 'o'],
    codas: ['n', 'r', 'm', 'd', 'sh', 'l', 's', 'b'],
    endings: ['ar', 'istan', 'an', 'iya', 'und', 'ad'],
    suffixes: {
      port: ['bandar', 'mina'], river: ['rud', 'pul', 'ab'], hill: ['kuh', 'tepe', 'dagh'],
      lake: ['gul', 'darya'], plain: ['abad', 'shar', 'an', 'kand', 'un'],
    },
  },
];

/** Two or three syllables, four to nine letters, no run of three vowels or consonants. */
export function isPronounceable(word: string): boolean {
  if (!/^[a-z]{4,9}$/.test(word)) return false;
  if (/[aeiouy]{3}/.test(word) || /[^aeiouy]{3}/.test(word)) return false;
  if (/(.)\1\1/.test(word) || /[qjxw]$/.test(word) || /([aeiouy])\1/.test(word)) return false;
  if (/^(.)\1/.test(word) && !word.startsWith('ll')) return false;
  const groups = word.match(/[aeiouy]+/g) ?? [];
  return groups.length >= 2 && groups.length <= 3;
}

const BLOCKED = /fuk|fuc|shit|cunt|dik|dic[ks]|nig|fag|rape|tit|ass|cum|anus|nazi|kkk|poo|pis|piss|sex|coc[ks]|kok|hoe|arse|wank|gay|jew|isis/;

export function makeLanguage(rng: RNG, family: number): LanguageInfo {
  const f = FAMILIES[((family % FAMILIES.length) + FAMILIES.length) % FAMILIES.length]!;
  const some = (list: string[], share: number): string[] => {
    const copy = rng.shuffle(list.slice());
    return copy.slice(0, Math.max(3, Math.round(copy.length * share)));
  };
  return {
    family: family % FAMILIES.length,
    onsets: some(f.onsets, 0.75),
    middles: some(f.middles, 0.75),
    vowels: some(f.vowels, 0.8),
    codas: some(f.codas, 0.8),
    endings: some(f.endings, 0.7),
    suffixes: f.suffixes,
  };
}

function attempt(lang: LanguageInfo, rng: RNG, ending: string): string {
  let word = rng.pick(lang.onsets);
  if (/[aeiouy]/.test(word[0]!)) word += '';
  word += rng.pick(lang.vowels);
  if (ending === '') {
    word += rng.pick(lang.middles) + rng.pick(lang.vowels);
    if (rng.chance(0.25)) word += rng.pick(lang.middles) + rng.pick(lang.vowels);
    word += rng.pick(lang.codas);
  } else {
    word += /^[aeiouy]/.test(ending) ? rng.pick(lang.middles) : rng.chance(0.5) ? rng.pick(lang.codas) : '';
    word += ending;
  }
  return word;
}

function coin(lang: LanguageInfo, rng: RNG, endings: readonly string[], chance: number, maxLength = 9): string {
  for (let i = 0; i < 400; i++) {
    const ending = endings.length > 0 && rng.chance(chance) ? rng.pick(endings) : '';
    const word = attempt(lang, rng, ending);
    if (word.length <= maxLength && isPronounceable(word) && !BLOCKED.test(word)) return word;
  }
  return 'alder';
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function rootName(lang: LanguageInfo, rng: RNG, maxLength = 8): string {
  return capitalize(coin(lang, rng, [], 0, maxLength));
}

export function realmName(lang: LanguageInfo, rng: RNG): string {
  return capitalize(coin(lang, rng, lang.endings, 0.8));
}

export function townName(lang: LanguageInfo, rng: RNG, kind: TownKind): string {
  return capitalize(coin(lang, rng, lang.suffixes[kind], 0.5));
}

export function uniqueName(used: Set<string>, make: () => string): string {
  let name = make();
  for (let i = 0; i < 60 && used.has(name); i++) name = make();
  used.add(name);
  return name;
}

export function inventedDate(rng: RNG): string {
  return `Anno ${rng.intRange(1702, 1798)}`;
}
