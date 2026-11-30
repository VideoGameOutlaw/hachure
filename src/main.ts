import { encodeState, parseState, type AppState } from './core/hash.ts';
import { LAYER_IDS, MAP_HEIGHT, MAP_WIDTH, STYLE_IDS, type LayerId, type StyleId } from './core/types.ts';
import type { MetaMessage, WorkerResponse } from './protocol.ts';
import './style.css';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`missing #${id}`);
  return node as T;
}

const holder = el<HTMLDivElement>('map-holder');
const viewport = el<HTMLDivElement>('viewport');
const loading = el<HTMLDivElement>('loading');
const loadingDetail = el<HTMLSpanElement>('loading-detail');
const errorBox = el<HTMLDivElement>('error');
const errorDetail = el<HTMLSpanElement>('error-detail');
const retryButton = el<HTMLButtonElement>('retry');
const gazetteerText = el<HTMLSpanElement>('gazetteer-text');
const sheetCaption = el<HTMLDivElement>('sheet-caption');
const sheetNote = el<HTMLParagraphElement>('sheet-note');
const seedInput = el<HTMLInputElement>('seed');
const newLandButton = el<HTMLButtonElement>('new-land');
const exportSvgButton = el<HTMLButtonElement>('export-svg');
const exportPngButton = el<HTMLButtonElement>('export-png');
const margin = el<HTMLElement>('margin');
const drawerToggle = el<HTMLButtonElement>('drawer-toggle');
const layerList = el<HTMLDivElement>('layer-list');

const STATE = parseState(location.hash || '');
let state: AppState = STATE;
let worker: Worker | null = null;
let requestSerial = 0;
let latestGeneration = 0;
let latestStyle = 0;
let busy = false;
let meta: MetaMessage | null = null;
let pinnedTown: Element | null = null;
let hoverTown: Element | null = null;
let revealTimers: number[] = [];
let pendingStages: SVGGElement[] = [];
let generateTimer = 0;
let currentSvg: SVGSVGElement | null = null;

interface View {
  scale: number;
  tx: number;
  ty: number;
}
const view: View = { scale: 1, tx: 0, ty: 0 };

const LAYER_LABELS: Record<LayerId, string> = {
  graticule: 'Graticule',
  relief: 'Relief',
  water: 'Water',
  rivers: 'Rivers',
  forests: 'Forests',
  borders: 'Borders',
  roads: 'Roads',
  towns: 'Towns',
  labels: 'Names',
  ornaments: 'Ornaments',
};

const PHASE_TEXT: Record<string, string> = {
  terrain: 'Raising the land…',
  water: 'Filling lakes and cutting rivers…',
  settlement: 'Siting towns and roads…',
  finishing: 'Inking the plate…',
};

const SEED_FIRST = [
  'ash', 'briar', 'cairn', 'dun', 'elm', 'fen', 'garth', 'hollow', 'isle', 'keld',
  'lark', 'moor', 'ness', 'oak', 'pike', 'quarry', 'riven', 'stone', 'thorn', 'vale',
  'weir', 'wynd', 'yew', 'barrow', 'cove', 'down',
];
const SEED_SECOND = [
  'reach', 'march', 'fell', 'wick', 'bourne', 'stead', 'haugh', 'strand', 'holm',
  'crest', 'ford', 'vale', 'ness', 'moor', 'gate',
];

function randomSeed(): string {
  const a = SEED_FIRST[Math.floor(Math.random() * SEED_FIRST.length)] ?? 'ash';
  const b = SEED_SECOND[Math.floor(Math.random() * SEED_SECOND.length)] ?? 'reach';
  const n = 100 + Math.floor(Math.random() * 900);
  return `${a}${b}-${n}`;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function setLoading(on: boolean): void {
  loading.classList.toggle('is-done', !on);
  if (on) errorBox.hidden = true;
  exportSvgButton.disabled = on;
  exportPngButton.disabled = on;
  busy = on;
}

function updateHash(): void {
  const hash = encodeState(state);
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

function buildLayerControls(): void {
  layerList.innerHTML = '';
  for (const id of LAYER_IDS) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.dataset.layer = id;
    input.checked = state.layers.includes(id);
    input.addEventListener('change', () => {
      const checked = new Set<LayerId>(state.layers);
      if (input.checked) checked.add(id);
      else checked.delete(id);
      state = { ...state, layers: LAYER_IDS.filter((l) => checked.has(l)) };
      applyLayers();
      updateHash();
    });
    const span = document.createElement('span');
    span.textContent = LAYER_LABELS[id];
    label.append(input, span);
    layerList.append(label);
  }
}

function applyLayers(): void {
  if (currentSvg === null) return;
  for (const id of LAYER_IDS) {
    // Trees and mountains interleave by depth, so those layers are many groups.
    const hidden = !state.layers.includes(id);
    for (const group of currentSvg.querySelectorAll(`.layer-${id}, .sub-${id}`)) group.classList.toggle('is-hidden', hidden);
  }
}

function syncControls(): void {
  seedInput.value = state.options.seed;
  const values: Record<string, number> = {
    land: Math.round(state.options.land * 100),
    ruggedness: Math.round(state.options.ruggedness * 100),
    wetness: Math.round(state.options.wetness * 100),
    erosion: Math.round(state.options.erosion * 100),
    realms: Math.round(state.options.realms),
  };
  for (const [key, value] of Object.entries(values)) {
    const input = document.getElementById(key) as HTMLInputElement | null;
    const output = document.getElementById(`${key}-value`) as HTMLOutputElement | null;
    if (input !== null) input.value = String(value);
    if (output !== null) {
      output.textContent = key === 'realms' ? String(value) : `${value}%`;
    }
  }
  for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="style"]')) {
    radio.checked = radio.value === state.style;
  }
  for (const input of layerList.querySelectorAll<HTMLInputElement>('input[data-layer]')) {
    input.checked = state.layers.includes(input.dataset.layer as LayerId);
  }
}

function ensureWorker(): Worker {
  if (worker !== null) return worker;
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const message = event.data;
    if (message.type === 'progress') {
      loadingDetail.textContent = PHASE_TEXT[message.phase] ?? 'Inking the plate…';
    } else if (message.type === 'error') {
      showError(message.message);
    } else if (message.type === 'result') {
      const isLatest = message.id >= latestGeneration && message.id >= latestStyle;
      if (currentSvg === null || isLatest) {
        meta = message.meta;
        insertSvg(message.svg);
        sheetCaption.textContent = `${message.meta.seed} · ${message.meta.stats.cityCount} towns · ${message.meta.stats.riverCount} rivers`;
        sheetNote.textContent = `${message.meta.title}. ${message.meta.date}. The hash in the address bar holds this plate exactly.`;
        setLoading(false);
      }
    }
  };
  w.onerror = (event) => {
    showError(event.message || 'The worker stopped unexpectedly.');
  };
  worker = w;
  return w;
}

function showError(message: string): void {
  errorDetail.textContent = message;
  errorBox.hidden = false;
  setLoading(false);
}

function requestGenerate(immediate = false): void {
  updateHash();
  window.clearTimeout(generateTimer);
  const run = (): void => {
    const w = ensureWorker();
    requestSerial += 1;
    latestGeneration = requestSerial;
    setLoading(true);
    loadingDetail.textContent = PHASE_TEXT.terrain ?? 'Raising the land…';
    w.postMessage({ type: 'generate', id: requestSerial, options: state.options, style: state.style });
  };
  if (immediate) run();
  else generateTimer = window.setTimeout(run, 260);
}

function requestStyle(): void {
  if (worker === null) return;
  requestSerial += 1;
  latestStyle = requestSerial;
  setLoading(true);
  loadingDetail.textContent = 'Re-inking the plate…';
  worker.postMessage({ type: 'render', id: requestSerial, style: state.style });
}

function insertSvg(svgText: string): void {
  const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  if (parsed.querySelector('parsererror') !== null) {
    showError('The generated sheet was not valid SVG.');
    return;
  }
  const svg = document.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  holder.replaceChildren(svg);
  currentSvg = svg;
  pinnedTown = null;
  hoverTown = null;
  resetTownText();
  applyLayers();
  applyView(false);
  reveal();
}

function reveal(): void {
  window.clearTimeout(revealTimers[0]);
  for (const timer of revealTimers) window.clearTimeout(timer);
  revealTimers = [];
  pendingStages = [];
  if (currentSvg === null) return;
  const groups = Array.from(currentSvg.querySelectorAll<SVGGElement>('.layer[data-stage]'));
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) {
    for (const group of groups) group.style.opacity = '1';
    return;
  }
  groups.forEach((group) => {
    group.style.opacity = '0';
  });
  pendingStages = groups.slice();
  const order = ['coast', 'rivers', 'hills', 'names'];
  order.forEach((stage, index) => {
    const at = index * 230;
    const timer = window.setTimeout(() => {
      for (const group of groups) {
        if (group.dataset.stage === stage) group.style.opacity = '1';
      }
      pendingStages = pendingStages.filter((g) => g.dataset.stage !== stage);
    }, at);
    revealTimers.push(timer);
  });
}

function resetTownText(): void {
  gazetteerText.classList.remove('is-town');
  gazetteerText.textContent = 'Hover a town, or tap one, for its entry.';
}

function describeTown(target: Element | null): Element | null {
  if (target === null) return null;
  const town = target.closest('.town');
  return town instanceof Element ? town : null;
}

function selectTown(town: Element | null, pin: boolean): void {
  if (currentSvg === null) return;
  for (const active of currentSvg.querySelectorAll('.town.is-selected')) {
    active.classList.remove('is-selected');
  }
  if (town === null) {
    resetTownText();
    if (pin) pinnedTown = null;
    return;
  }
  town.classList.add('is-selected');
  const entry = town.getAttribute('data-entry');
  if (entry !== null) {
    gazetteerText.classList.add('is-town');
    gazetteerText.textContent = entry;
  }
  if (pin) pinnedTown = town;
}

function applyView(clampToo = true): void {
  if (currentSvg === null) return;
  const rect = viewport.getBoundingClientRect();
  if (clampToo) {
    const maxX = Math.max(0, ((view.scale - 1) * rect.width) / 2);
    const maxY = Math.max(0, ((view.scale - 1) * rect.height) / 2);
    view.tx = clamp(view.tx, -maxX, maxX);
    view.ty = clamp(view.ty, -maxY, maxY);
  }
  currentSvg.style.transform = `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`;
}

function zoomAt(cx: number, cy: number, factor: number): void {
  const next = clamp(view.scale * factor, 1, 9);
  if (next === view.scale) return;
  const k = next / view.scale;
  view.tx = cx - (cx - view.tx) * k;
  view.ty = cy - (cy - view.ty) * k;
  view.scale = next;
  if (view.scale === 1) {
    view.tx = 0;
    view.ty = 0;
  }
  applyView();
}

function zoomCentre(factor: number): void {
  zoomAt(0, 0, factor);
}

function resetView(): void {
  view.scale = 1;
  view.tx = 0;
  view.ty = 0;
  applyView(false);
}

function localPoint(clientX: number, clientY: number): { x: number; y: number } {
  const rect = viewport.getBoundingClientRect();
  return {
    x: clientX - rect.left - rect.width / 2,
    y: clientY - rect.top - rect.height / 2,
  };
}

const pointers = new Map<number, { x: number; y: number }>();
let dragging = false;
let dragMoved = false;
let lastX = 0;
let lastY = 0;
let pinchDistance = 0;
let pinchCentre = { x: 0, y: 0 };

holder.addEventListener('pointerdown', (event: PointerEvent) => {
  if (event.button !== 0 && event.pointerType === 'mouse') return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size === 1) {
    dragging = true;
    dragMoved = false;
    lastX = event.clientX;
    lastY = event.clientY;
  } else if (pointers.size === 2) {
    const [a, b] = Array.from(pointers.values());
    if (a !== undefined && b !== undefined) {
      pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = localPoint((a.x + b.x) / 2, (a.y + b.y) / 2);
      pinchCentre = mid;
    }
  }
});

holder.addEventListener('pointermove', (event: PointerEvent) => {
  if (!pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size === 2) {
    const [a, b] = Array.from(pointers.values());
    if (a === undefined || b === undefined) return;
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDistance > 0) zoomAt(pinchCentre.x, pinchCentre.y, distance / pinchDistance);
    pinchDistance = distance;
    return;
  }
  if (!dragging) return;
  const dx = event.clientX - lastX;
  const dy = event.clientY - lastY;
  if (!dragMoved && Math.hypot(dx, dy) < 4) return;
  if (!dragMoved) {
    dragMoved = true;
    holder.setPointerCapture(event.pointerId);
  }
  lastX = event.clientX;
  lastY = event.clientY;
  view.tx += dx;
  view.ty += dy;
  applyView();
});

function endPointer(event: PointerEvent): void {
  pointers.delete(event.pointerId);
  if (pointers.size < 2) pinchDistance = 0;
  if (pointers.size === 0) {
    dragging = false;
    if (holder.hasPointerCapture(event.pointerId)) holder.releasePointerCapture(event.pointerId);
  }
}

holder.addEventListener('pointerup', endPointer);
holder.addEventListener('pointercancel', endPointer);
holder.addEventListener('pointerleave', (event: PointerEvent) => {
  if (pointers.size === 0 && !dragMoved) return;
  void event;
});

holder.addEventListener(
  'wheel',
  (event: WheelEvent) => {
    event.preventDefault();
    const p = localPoint(event.clientX, event.clientY);
    const factor = Math.exp(-event.deltaY * 0.0016);
    zoomAt(p.x, p.y, factor);
  },
  { passive: false },
);

holder.addEventListener('dblclick', (event: MouseEvent) => {
  const p = localPoint(event.clientX, event.clientY);
  zoomAt(p.x, p.y, 1.6);
});

holder.addEventListener('pointerover', (event: PointerEvent) => {
  const town = describeTown(event.target as Element | null);
  if (town !== null) {
    hoverTown = town;
    if (pinnedTown === null) selectTown(town, false);
  }
});

holder.addEventListener('pointerout', (event: PointerEvent) => {
  const town = describeTown(event.target as Element | null);
  if (town === null) return;
  const next = describeTown(event.relatedTarget as Element | null);
  if (next !== null) return;
  if (hoverTown === town && pinnedTown === null) {
    hoverTown = null;
    selectTown(null, false);
  }
});

holder.addEventListener('focusin', (event: FocusEvent) => {
  const town = describeTown(event.target as Element | null);
  if (town !== null && pinnedTown === null) selectTown(town, false);
});

holder.addEventListener('focusout', (event: FocusEvent) => {
  const town = describeTown(event.target as Element | null);
  if (town !== null && pinnedTown === null) resetTownText();
});

holder.addEventListener('click', (event: MouseEvent) => {
  if (dragMoved) {
    dragMoved = false;
    return;
  }
  const town = describeTown(event.target as Element | null);
  if (town !== null) {
    selectTown(town, true);
  } else {
    selectTown(null, true);
  }
});

holder.addEventListener('keydown', (event: KeyboardEvent) => {
  const step = 46;
  switch (event.key) {
    case 'ArrowLeft':
      view.tx += step;
      break;
    case 'ArrowRight':
      view.tx -= step;
      break;
    case 'ArrowUp':
      view.ty += step;
      break;
    case 'ArrowDown':
      view.ty -= step;
      break;
    case '+':
    case '=':
      zoomCentre(1.25);
      break;
    case '-':
    case '_':
      zoomCentre(0.8);
      break;
    case '0':
      resetView();
      break;
    default:
      return;
  }
  event.preventDefault();
  applyView();
});

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-zoom]')) {
  button.addEventListener('click', () => {
    const action = button.dataset.zoom;
    if (action === 'in') zoomCentre(1.3);
    else if (action === 'out') zoomCentre(0.77);
    else resetView();
  });
}

function applyHashState(): void {
  state = parseState(location.hash || '');
  syncControls();
  applyLayers();
}

window.addEventListener('hashchange', () => {
  applyHashState();
  requestGenerate(true);
});

window.addEventListener('resize', () => applyView());
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => applyView()).observe(viewport);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    for (const group of pendingStages) group.style.opacity = '1';
    pendingStages = [];
  }
});

document.addEventListener('keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    if (pinnedTown !== null) {
      pinnedTown = null;
      selectTown(null, false);
    }
    if (margin.classList.contains('is-open')) {
      margin.classList.remove('is-open');
      drawerToggle.setAttribute('aria-expanded', 'false');
    }
  }
});

// Controls.
seedInput.addEventListener('change', () => {
  state = { ...state, options: { ...state.options, seed: seedInput.value } };
  requestGenerate(true);
});
seedInput.addEventListener('keydown', (event: KeyboardEvent) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    seedInput.blur();
  }
});
newLandButton.addEventListener('click', () => {
  const seed = randomSeed();
  seedInput.value = seed;
  state = { ...state, options: { ...state.options, seed } };
  requestGenerate(true);
});

for (const key of ['land', 'ruggedness', 'wetness', 'erosion', 'realms'] as const) {
  const input = document.getElementById(key) as HTMLInputElement | null;
  if (input === null) continue;
  input.addEventListener('input', () => {
    const value = Number(input.value);
    const output = document.getElementById(`${key}-value`);
    if (output !== null) output.textContent = key === 'realms' ? String(value) : `${Math.round(value)}%`;
    if (key === 'land') {
      state = { ...state, options: { ...state.options, land: value / 100 } };
    } else if (key === 'realms') {
      state = { ...state, options: { ...state.options, realms: Math.round(value) } };
    } else {
      state = { ...state, options: { ...state.options, [key]: value / 100 } };
    }
    requestGenerate();
  });
}

for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="style"]')) {
  radio.addEventListener('change', () => {
    if (!radio.checked) return;
    const next = radio.value;
    if (!STYLE_IDS.includes(next as StyleId)) return;
    state = { ...state, style: next as StyleId };
    updateHash();
    requestStyle();
  });
}

retryButton.addEventListener('click', () => requestGenerate(true));

function svgForExport(): SVGSVGElement | null {
  if (currentSvg === null) return null;
  const clone = currentSvg.cloneNode(true) as SVGSVGElement;
  clone.removeAttribute('style');
  clone.removeAttribute('class');
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(MAP_WIDTH));
  clone.setAttribute('height', String(MAP_HEIGHT));
  clone.setAttribute('viewBox', `0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`);
  // Hidden layers are left out of the copy; no page stylesheet goes with it.
  for (const group of clone.querySelectorAll('.is-hidden')) group.remove();
  for (const group of clone.querySelectorAll<SVGGElement>('.layer')) {
    group.style.opacity = '';
  }
  return clone;
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function exportName(extension: string): string {
  const seed = (meta?.seed ?? state.options.seed).replace(/[^\w-]+/g, '-');
  return `hachure-${seed}.${extension}`;
}

exportSvgButton.addEventListener('click', () => {
  const svg = svgForExport();
  if (svg === null) return;
  const text = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
  download(new Blob([text], { type: 'image/svg+xml;charset=utf-8' }), exportName('svg'));
});

exportPngButton.addEventListener('click', () => {
  const svg = svgForExport();
  if (svg === null) return;
  const text = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = MAP_WIDTH * 2;
    canvas.height = MAP_HEIGHT * 2;
    const ctx = canvas.getContext('2d');
    if (ctx !== null) {
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((png) => {
        if (png !== null) download(png, exportName('png'));
      }, 'image/png');
    }
    URL.revokeObjectURL(url);
  };
  image.onerror = () => {
    URL.revokeObjectURL(url);
    showError('The SVG could not be rasterised for PNG export.');
  };
  image.src = url;
});

// Drawer.
drawerToggle.addEventListener('click', () => {
  const open = margin.classList.toggle('is-open');
  drawerToggle.setAttribute('aria-expanded', String(open));
});

let touchStartY = 0;
drawerToggle.addEventListener('touchstart', (event: TouchEvent) => {
  const touch = event.touches[0];
  if (touch !== undefined) touchStartY = touch.clientY;
});
drawerToggle.addEventListener('touchend', (event: TouchEvent) => {
  const touch = event.changedTouches[0];
  if (touch === undefined) return;
  if (touch.clientY - touchStartY > 30 && margin.classList.contains('is-open')) {
    margin.classList.remove('is-open');
    drawerToggle.setAttribute('aria-expanded', 'false');
  }
});

// Initial paint.
buildLayerControls();
syncControls();
updateHash();
ensureWorker();
requestGenerate(true);

// On a phone held upright, open the marginalia sheet so the sheet and its
// controls are both visible without a hidden second screen.
if (
  window.matchMedia('(max-width: 500px)').matches &&
  window.innerHeight > window.innerWidth
) {
  margin.classList.add('is-open');
  drawerToggle.setAttribute('aria-expanded', 'true');
}
