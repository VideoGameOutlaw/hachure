import type { StyleId } from './types.ts';

export interface Palette {
  paper: string;
  ink: string;
  inkSoft: string;
  inkFaint: string;
  sea: string;
  /** Innermost to outermost ripple ink. */
  ripples: string[];
  land: string;
  /** Wash by biome index; empty when the style leaves the land uncoloured. */
  washes: string[];
  washOpacity: number;
  glyphFill: string;
  hachure: string;
  treeFill: string;
  treeInk: string;
  river: string;
  riverEdge: string;
  lake: string;
  realm: string[];
  realmOpacity: number;
  /** Realm tints are laid over the ink, as a colourist would. */
  blend: 'multiply' | 'screen' | 'normal';
  road: string;
  border: string;
  capital: string;
  seaText: string;
  frameDark: string;
  frameLight: string;
  vignette: string;
}

export const PALETTES: Record<StyleId, Palette> = {
  copperplate: {
    paper: '#f4ead2',
    ink: '#1d1812',
    inkSoft: '#4a4136',
    inkFaint: '#8d8068',
    sea: '#ece3cb',
    ripples: ['#4f4a3f', '#79725f', '#9a927b', '#b5ad94', '#cbc2a9'],
    land: '#f7eed8',
    washes: [],
    washOpacity: 0,
    glyphFill: '#f7eed8',
    hachure: '#1d1812',
    treeFill: '#f3ead2',
    treeInk: '#39342a',
    river: '#2c3438',
    riverEdge: 'none',
    lake: '#e4e0cf',
    realm: ['#b0553f', '#4d7690', '#a88a2c', '#5f8552', '#85587c', '#3f8583', '#b4743a', '#5d679f'],
    realmOpacity: 0.36,
    blend: 'multiply',
    road: '#5a4d3c',
    border: '#1d1812',
    capital: '#9c2f22',
    seaText: '#37342c',
    frameDark: '#1d1812',
    frameLight: '#f4ead2',
    vignette: '#8a6a35',
  },
  survey: {
    paper: '#f5ecd6',
    ink: '#2b241c',
    inkSoft: '#57493a',
    inkFaint: '#8b8a76',
    sea: '#c3d8d6',
    ripples: ['#4f7c84', '#729ca1', '#8fb3b5', '#a4c3c3', '#b4cecd'],
    land: '#efe3bd',
    washes: ['#c3d8d6', '#b9d0ad', '#ecd49a', '#dcdca0', '#b3cb8e', '#9dbd98', '#d9c9a0', '#dccfbc'],
    washOpacity: 0.95,
    glyphFill: '#eee0c2',
    hachure: '#4a3424',
    treeFill: '#a9c587',
    treeInk: '#3b5136',
    river: '#3a7387',
    riverEdge: 'none',
    lake: '#a9ccd1',
    realm: ['#b8452f', '#33658f', '#a37a14', '#477f3f', '#80447a', '#25807e', '#b5631f', '#4c58a0'],
    realmOpacity: 0.42,
    blend: 'normal',
    road: '#7a3d24',
    border: '#43301f',
    capital: '#a52c1c',
    seaText: '#2c525c',
    frameDark: '#2b241c',
    frameLight: '#f5ecd6',
    vignette: '#7d6330',
  },
  night: {
    paper: '#10273c',
    ink: '#efe6cb',
    inkSoft: '#c2bfae',
    inkFaint: '#6f8593',
    sea: '#0b1c2e',
    ripples: ['#8fb0ba', '#5c8190', '#3c6175', '#284b60', '#1b394e'],
    land: '#17344c',
    washes: [],
    washOpacity: 0,
    glyphFill: '#17344c',
    hachure: '#e9dfc2',
    treeFill: '#1b3f4c',
    treeInk: '#9fbfa8',
    river: '#9cc7d4',
    riverEdge: 'none',
    lake: '#0e2437',
    realm: ['#d9765c', '#6fa8cf', '#d1b25a', '#86b878', '#c388b4', '#66b8b2', '#d99658', '#8f9ad8'],
    realmOpacity: 0.3,
    blend: 'screen',
    road: '#c9ae82',
    border: '#efe6cb',
    capital: '#f2c14e',
    seaText: '#a9c3cc',
    frameDark: '#d9cfae',
    frameLight: '#10273c',
    vignette: '#020810',
  },
};
