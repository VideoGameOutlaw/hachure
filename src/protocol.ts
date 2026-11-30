import type { HachureOptions, StyleId, World } from './core/types.ts';
import type { Phase } from './core/pipeline.ts';

export interface GenerateRequest {
  type: 'generate';
  id: number;
  options: HachureOptions;
  style: StyleId;
}

export interface RenderRequest {
  type: 'render';
  id: number;
  style: StyleId;
}

export type WorkerRequest = GenerateRequest | RenderRequest;

export interface ProgressMessage {
  type: 'progress';
  phase: Phase;
  fraction: number;
}

export interface MetaMessage {
  seed: string;
  title: string;
  date: string;
  seaName: string;
  stats: World['stats'];
}

export interface ResultMessage {
  type: 'result';
  id: number;
  svg: string;
  meta: MetaMessage;
  style: StyleId;
}

export interface ErrorMessage {
  type: 'error';
  message: string;
}

export type WorkerResponse = ProgressMessage | ResultMessage | ErrorMessage;
