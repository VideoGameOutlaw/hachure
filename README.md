# Hachure

[Open the live demo](https://videogameoutlaw.github.io/hachure/)

Hachure generates engraved atlas sheets of invented countries from a seed, and draws them entirely as SVG.

> Built by Muse Spark 1.3, DeepSeek V4.1 Flash and Claude Opus 5.5, published as an experiment.

![The app showing a copperplate map of five invented realms, with hachured mountain ranges, forests, rivers, ripple-lined coasts and a title cartouche](docs/hero.png)

| Copperplate | Field Survey | Night Chart |
| --- | --- | --- |
| ![Black ink on cream with faint outline tints](docs/copperplate.png) | ![Colour washes by biome](docs/survey.png) | ![Pale ink on deep blue](docs/night.png) |

## Features

- Coasts, lakes, realm frontiers, rivers and roads all come from one irregular mesh. There is no raster grid in the geometry.
- Overlapping hachured mountains, hills and trees, sorted by depth so nearer ones hide what is behind them.
- Rivers that gather tributaries, pass through lakes and stop exactly on the shore.
- Towns sited by harbour, river and lake; roads between them; realms with their own name phonology.
- Collision-checked lettering, including realm, sea, river and mountain range names set along curves.
- Title cartouche, compass, rhumb lines, graduated frame, scale bar, soundings, ships and a sea serpent, all kept clear of land.
- Three styles, layer toggles, pan and zoom, a gazetteer line for each town, SVG and PNG export, a shareable URL and a command-line tool.
- Strict TypeScript with no runtime dependencies. The same seed and settings give byte-identical SVG on the same JavaScript engine.

## How it works

**Mesh.** Bridson's Poisson-disc sampling fills the 1200 by 884 sheet with about 7000 points, closed by a ring just outside it. They are triangulated incrementally with Lawson flips. Coordinates are snapped to integers, so the orientation test is exact, and the in-circle test falls back to BigInt when floating point cannot decide. The sites then take one Lloyd step to the centroids of their Voronoi cells and are triangulated again. Cells are the sites; dual vertices are circumcentres.

**Outlines without gaps.** A coast is a walk over dual edges whose two cells differ. Each edge is directed so that land stays on one side. A triangle has three corners, so a dual vertex on the boundary has exactly one way in and one way out, and every walk closes. For a hand-cut look each dual edge is subdivided by random midpoint displacement inside the quadrilateral formed by its ends and the two sites it separates. Those quadrilaterals tile the plane and each split keeps its halves on opposite sides of a line, so edges cannot cross. Chaikin smoothing follows, and is reduced for any loop it would make self-intersect. Lakes, realms and biome washes use the same walk.

**Land.** Two to four overlapping ellipses form the continental core, distorted by domain-warped noise, cut by gulfs along the zero line of a slow noise, and roughened. A ragged margin and one corner are pushed under water. The sea level is the height quantile that gives the requested land share of the area inside the margin. Crumbs are sunk, enclosed seas become land or lakes, and three to eight islands are kept. Mountain ranges are random walks across the interior with short spurs; each raises a Gaussian ridge.

**Water.** Rain comes from a wind sweep that loses moisture as air is forced uphill. A Barnes priority-flood with epsilon guarantees every land cell a way down. Flow is accumulated in topological order, and three rounds of stream-power erosion with refilling cut the valleys. Filled depressions of 4 to 60 cells become lakes, at most five, and each drains through a single spill cell. A river stem follows its largest donor upstream from the mouth; the remaining donors start tributaries that meet the stem along its tangent. Each stem is drawn as one tapered outline whose width grows with flux, ending at the midpoint of the dual edge between the last land cell and the water.

**People.** Town sites are scored for river mouths, confluences, sheltered coast and lakes, less slope and height. Realms grow from their capitals by Dijkstra over a cost surface where ridges, rivers and water are dear, so frontiers settle on them. Roads are A* paths with a slope cost and a discount for reuse; their union is cut at junctions so shared stretches are drawn once. Names have two or three syllables and four to nine letters, with no run of three vowels or three consonants.

**Ink.** Land cells are ranked by height: the top 8 percent at the default ruggedness are candidates for large mountains, the next 12 percent for medium ones, the next 15 percent for hills, thinned so glyphs overlap. A mountain is a filled silhouette with concave flanks, a ridge line wandering down from the summit, and tapered fall-line strokes interpolated between the ridge and the shaded flank. Ripple lines are the coast stroked wide in ink and then slightly narrower in sea colour, clipped to the sea, which leaves lines at exact offsets. Realm tints are laid over the ink: multiplied in Copperplate, screened in Night Chart, plain in Field Survey.

Generation and drawing run in a Web Worker. The sheet is revealed in stages unless reduced motion is requested.

## Run it

Requires Node 22.18 or newer.

```sh
npm install
npm run dev        # http://127.0.0.1:5231
npm run build
npm run preview    # http://127.0.0.1:5237
```

Command line:

```sh
node bin/hachure.mjs --seed larkspur --out map.svg
node bin/hachure.mjs --seed larkspur --style night --realms 3 --out map.svg
```

Options are `--seed`, `--out`, `--style copperplate|survey|night`, `--land`, `--ruggedness`, `--wetness`, `--erosion`, `--realms` and `--help`. Percent options take 0 to 100 and are clamped to the range of the sliders. Without `--out` the SVG goes to standard output.

Drag to pan, scroll or pinch to zoom, double-click to zoom in. With the map focused, the arrow keys pan, `+` and `-` zoom, and `0` resets. Click a town to pin its gazetteer entry.

## Test it

```sh
npm run typecheck
npm test
npm run build
npm run test:browser   # Playwright against the built app
npm run shots          # regenerates the pictures in docs/
```

The unit tests check known truths rather than snapshots: empty circumcircles on random and lattice points, dual vertices equidistant from their sites, every shore edge walked exactly once in closed simple loops, rain conserved to the sea, rivers strictly downhill and never in the sea, one outlet per lake, frontiers on dry land, no overlapping labels, no panel on land, and thirty varied seeds drawn without error.

## Limitations

- Text widths come from a built-in table for Palatino-like faces. Another fallback font may look looser or tighter, although straight labels are held to their measured length.
- A label with no free position is left off. Crowded sheets can lose the name of a village, a river or a small realm.
- The SVG is about 1.3 MB, mostly mountains and trees, and relies on `mix-blend-mode`, so some vector editors will show plain tints.
- The land share is measured inside the sea margin. At the top of the slider the country fills that area and its coast looks boxier.
- Forests, towns and frontiers are plausible, not simulated. There is no history, and the climate is a single wind.
- Sine, cosine and exponentials differ slightly between JavaScript engines, so a seed may not match byte for byte across browsers.

## License

MIT
