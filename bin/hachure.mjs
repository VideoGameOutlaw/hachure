#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { generateWorld, normalizeOptions } from '../src/core/pipeline.ts';
import { renderMap } from '../src/core/svg.ts';
import { DEFAULT_OPTIONS, STYLE_IDS } from '../src/core/types.ts';

function usage() {
  process.stdout.write(
    `Hachure — generate an engraved atlas sheet as SVG.

Usage:
  node bin/hachure.mjs [options]

Options:
  --seed <text>        Seed string (default: ${DEFAULT_OPTIONS.seed})
  --out <file>         Output SVG path (omit to write to stdout)
  --style <name>       copperplate | survey | night (default: copperplate)
  --land <0..100>      Land coverage percentage (default: ${DEFAULT_OPTIONS.land * 100})
  --ruggedness <0..100>
  --wetness <0..100>
  --erosion <0..100>
  --realms <1..8>
  --help               Show this message

Example:
  node bin/hachure.mjs --seed larkspur --out map.svg
`,
  );
}

const args = process.argv.slice(2);
const values = new Map();
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--help' || arg === '-h') {
    usage();
    process.exit(0);
  }
  if (arg === undefined || !arg.startsWith('--')) {
    process.stderr.write(`Unexpected argument: ${String(arg)}\n`);
    process.exit(2);
  }
  const name = arg.slice(2);
  const value = args[i + 1];
  if (value === undefined) {
    process.stderr.write(`Missing value for --${name}\n`);
    process.exit(2);
  }
  values.set(name, value);
  i++;
}

const style = values.get('style') ?? 'copperplate';
if (!STYLE_IDS.includes(style)) {
  process.stderr.write(`Unknown style "${style}". Choose one of: ${STYLE_IDS.join(', ')}\n`);
  process.exit(2);
}

const percent = (name, fallback) => {
  const raw = values.get(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    process.stderr.write(`--${name} must be a number\n`);
    process.exit(2);
  }
  return n / 100;
};

const options = normalizeOptions({
  seed: values.get('seed') ?? DEFAULT_OPTIONS.seed,
  land: percent('land', DEFAULT_OPTIONS.land),
  ruggedness: percent('ruggedness', DEFAULT_OPTIONS.ruggedness),
  wetness: percent('wetness', DEFAULT_OPTIONS.wetness),
  erosion: percent('erosion', DEFAULT_OPTIONS.erosion),
  realms: Number(values.get('realms') ?? DEFAULT_OPTIONS.realms),
});

const world = generateWorld(options);
const svg = renderMap(world, style);
const out = values.get('out');
if (out === undefined) {
  process.stdout.write(svg + '\n');
} else {
  writeFileSync(out, svg + '\n', 'utf8');
  process.stderr.write(
    `Wrote ${out} — ${world.title}; seed "${world.seed}", ${world.stats.cityCount} towns, ${world.stats.riverCount} rivers.\n`,
  );
}
