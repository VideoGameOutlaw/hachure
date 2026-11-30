import { generateWorld, normalizeOptions, type Phase } from './core/pipeline.ts';
import { renderMap } from './core/svg.ts';
import type { HachureOptions, StyleId, World } from './core/types.ts';
import type { WorkerRequest, WorkerResponse } from './protocol.ts';

interface WorkerScope {
  postMessage(message: WorkerResponse): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
}

const scope = self as unknown as WorkerScope;

let world: World | null = null;
let currentStyle: StyleId = 'copperplate';
let busy = false;
let queued: WorkerRequest | null = null;

function send(message: WorkerResponse): void {
  scope.postMessage(message);
}

function respond(id: number, style: StyleId, w: World): void {
  currentStyle = style;
  const svg = renderMap(w, style);
  send({
    type: 'result',
    id,
    svg,
    style,
    meta: {
      seed: w.seed,
      title: w.title,
      date: w.date,
      seaName: w.seaName,
      stats: w.stats,
    },
  });
}

function handle(request: WorkerRequest): void {
  if (request.type === 'render') {
    if (world === null) return;
    currentStyle = request.style;
    respond(request.id, request.style, world);
    return;
  }
  const options = normalizeOptions(request.options);
  currentStyle = request.style;
  try {
    const generated = generateWorld(options, (phase: Phase, fraction: number) => {
      send({ type: 'progress', phase, fraction });
    });
    world = generated;
    respond(request.id, currentStyle, generated);
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : 'Generation failed' });
  }
}

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  if (busy) {
    queued = event.data;
    return;
  }
  busy = true;
  handle(event.data);
  busy = false;
  if (queued !== null) {
    const next = queued;
    queued = null;
    scope.onmessage?.({ data: next } as MessageEvent<WorkerRequest>);
  }
};
