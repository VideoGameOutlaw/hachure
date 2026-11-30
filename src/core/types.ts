export type StyleId = 'copperplate' | 'survey' | 'night';
export type LayerId =
  | 'graticule'
  | 'relief'
  | 'water'
  | 'rivers'
  | 'forests'
  | 'borders'
  | 'roads'
  | 'towns'
  | 'labels'
  | 'ornaments';

export const STYLE_IDS: readonly StyleId[] = ['copperplate', 'survey', 'night'];
export const LAYER_IDS: readonly LayerId[] = [
  'graticule', 'relief', 'water', 'rivers', 'forests',
  'borders', 'roads', 'towns', 'labels', 'ornaments',
];

export interface HachureOptions {
  seed: string;
  land: number;
  ruggedness: number;
  wetness: number;
  erosion: number;
  realms: number;
}

export const DEFAULT_OPTIONS: HachureOptions = {
  seed: 'larkspur',
  land: 0.45,
  ruggedness: 0.58,
  wetness: 0.52,
  erosion: 0.55,
  realms: 5,
};

/** Sheet size in user units. The ratio matches the map pane at 1440 by 900. */
export const MAP_WIDTH = 1200;
export const MAP_HEIGHT = 884;
/** Cells whose site is closer than this to the sheet edge are always sea. */
export const SEA_MARGIN = 78;
/** Distance from the sheet edge to the inside of the graticule frame. */
export const FRAME_INSET = 34;

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Delaunay mesh and its Voronoi dual. Cells are sites, dual vertices are
 * triangle circumcentres. Edge e joins sites edgeA[e] and edgeB[e]; its dual
 * joins dual vertices edgeL[e] and edgeR[e], where edgeL lies on the left of
 * the directed edge A to B. A hull edge has edgeL or edgeR equal to -1.
 */
export interface Mesh {
  n: number;
  x: Float64Array;
  y: Float64Array;
  adjStart: Int32Array;
  adj: Int32Array;
  adjEdge: Int32Array;
  edgeCount: number;
  edgeA: Int32Array;
  edgeB: Int32Array;
  edgeL: Int32Array;
  edgeR: Int32Array;
  triCount: number;
  triangles: Int32Array;
  circX: Float64Array;
  circY: Float64Array;
  meanSpacing: number;
  boundary: Uint8Array;
  locate: (x: number, y: number) => number;
}

export interface Terrain {
  land: Uint8Array;
  elevation: Float64Array;
  seaLevel: number;
  coastDistance: Int32Array;
  rainfall: Float64Array;
  temperature: Float64Array;
  ridges: Point[][];
  landShare: number;
}

export interface Lake {
  id: number;
  cells: number[];
  outlet: number;
  loops: Point[][];
  name: string;
}

export interface Hydrology {
  elevation: Float64Array;
  filled: Float64Array;
  receiver: Int32Array;
  order: Int32Array;
  flux: Float64Array;
  lakeOf: Int32Array;
  lakes: Lake[];
  riverThreshold: number;
}

export interface River {
  /** Land cells from source to mouth, in flow order. */
  cells: number[];
  /** Cell the river runs into: a sea cell, a lake cell or a larger stem. */
  end: number;
  endKind: 'sea' | 'lake' | 'river';
  flux: number;
  /** Smoothed centreline and the half width at each of its points. */
  points: Point[];
  half: number[];
  name: string;
}

export interface City {
  id: number;
  cell: number;
  x: number;
  y: number;
  rank: 1 | 2 | 3;
  name: string;
  realm: number;
  entry: string;
}

export interface Road {
  points: Point[];
  cells: number[];
  major: boolean;
}

export interface Realm {
  id: number;
  name: string;
  capital: number;
  cells: number[];
  loops: Point[][];
  language: LanguageInfo;
}

export interface LanguageInfo {
  family: number;
  onsets: string[];
  middles: string[];
  vowels: string[];
  codas: string[];
  endings: string[];
  suffixes: Record<TownKind, string[]>;
}

export type TownKind = 'port' | 'river' | 'hill' | 'lake' | 'plain';

export interface Border {
  edges: number[];
  points: Point[];
}

export interface World {
  options: HachureOptions;
  width: number;
  height: number;
  seed: string;
  mesh: Mesh;
  terrain: Terrain;
  hydro: Hydrology;
  rivers: River[];
  coast: Point[][];
  biome: Uint8Array;
  cities: City[];
  roads: Road[];
  realms: Realm[];
  realmOf: Int32Array;
  borders: Border[];
  title: string;
  date: string;
  seaName: string;
  rangeNames: string[];
  stats: {
    landCells: number;
    seaCells: number;
    riverCount: number;
    lakeCount: number;
    cityCount: number;
    islandCount: number;
  };
}

export const BIOME = {
  sea: 0,
  marsh: 1,
  dry: 2,
  grass: 3,
  wood: 4,
  conifer: 5,
  moor: 6,
  alpine: 7,
} as const;
