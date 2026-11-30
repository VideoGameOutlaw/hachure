import { normalizeOptions } from './pipeline.ts';
import {
  DEFAULT_OPTIONS,
  LAYER_IDS,
  STYLE_IDS,
  type HachureOptions,
  type LayerId,
  type StyleId,
} from './types.ts';

export interface AppState {
  options: HachureOptions;
  style: StyleId;
  layers: LayerId[];
}

const STYLE_CODE: Record<StyleId, string> = {
  copperplate: 'c',
  survey: 's',
  night: 'n',
};

const CODE_STYLE: Record<string, StyleId> = {
  c: 'copperplate',
  s: 'survey',
  n: 'night',
};

export function defaultState(): AppState {
  return {
    options: { ...DEFAULT_OPTIONS },
    style: 'copperplate',
    layers: [...LAYER_IDS],
  };
}

export function encodeState(state: AppState): string {
  const o = normalizeOptions(state.options);
  const params = new URLSearchParams();
  params.set('s', o.seed);
  params.set('l', String(Math.round(o.land * 100)));
  params.set('r', String(Math.round(o.ruggedness * 100)));
  params.set('w', String(Math.round(o.wetness * 100)));
  params.set('e', String(Math.round(o.erosion * 100)));
  params.set('n', String(o.realms));
  params.set('st', STYLE_CODE[state.style]);
  const layers = LAYER_IDS.filter((id) => state.layers.includes(id));
  if (layers.length !== LAYER_IDS.length) params.set('ly', layers.join(','));
  return '#' + params.toString();
}

export function parseState(hash: string): AppState {
  const fallback = defaultState();
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const num = (key: string, lo: number, hi: number, def: number): number => {
    const raw = params.get(key);
    if (raw === null) return def;
    const n = Number(raw);
    if (!Number.isFinite(n)) return def;
    return Math.max(lo, Math.min(hi, n));
  };
  const seedRaw = params.get('s') ?? fallback.options.seed;
  const options = normalizeOptions({
    seed: seedRaw,
    land: num('l', 28, 68, Math.round(fallback.options.land * 100)) / 100,
    ruggedness: num('r', 0, 100, Math.round(fallback.options.ruggedness * 100)) / 100,
    wetness: num('w', 0, 100, Math.round(fallback.options.wetness * 100)) / 100,
    erosion: num('e', 0, 100, Math.round(fallback.options.erosion * 100)) / 100,
    realms: num('n', 1, 8, fallback.options.realms),
  });
  const style = CODE_STYLE[params.get('st') ?? 'c'] ?? fallback.style;
  const layerRaw = params.get('ly');
  let layers: LayerId[] = [...LAYER_IDS];
  if (layerRaw !== null) {
    const valid = new Set<string>(LAYER_IDS);
    layers = layerRaw
      .split(',')
      .map((s) => s.trim())
      .filter((s): s is LayerId => valid.has(s));
  }
  if (!STYLE_IDS.includes(style)) return { ...fallback, options };
  return { options, style, layers };
}
