// Written by scripts/make-scans.ts. The pictures lie in public/game-assets/real/surface-scan.

/** Like TILES in surface.ts: average colour, depth of the relief as a share of the tile width, steepest slope kept. */
export const SCAN_TILES = {
  brick: ['#8a725b', 0.00537, 0.95],
  'brick-red': ['#745c51', 0.00446, 1],
  'stone-wall': ['#807969', 0.00361, 0.55],
  'plaster-clean': ['#bfbeba', 0.00259, 0.15],
  'plaster-stone': ['#6b5d4f', 0.0101, 1.65],
  'concrete-panel': ['#64615c', 0.00896, 0.35],
  'concrete-rebar': ['#615d58', 0.00455, 0.45],
  tile: ['#f5f5f5', 0.0035, 0.95],
  cobble: ['#7b7266', 0.00268, 0.4],
  sand: ['#b59e71', 0.00669, 0.3],
  snow: ['#aeb4c1', 0.00655, 0.3],
  'dirt-stony': ['#6a6155', 0.011, 0.85],
  'wood-floor': ['#5f4e3b', 0.00178, 0.25],
  'metal-peeled': ['#908a88', 0.00218, 0.6],
  'steel-rusted': ['#b4ada7', 0.000648, 0.1],
  'galvanised-rusted': ['#99918d', 0.000524, 0.1],
  'corrugated-rusted': ['#58311e', 0.00142, 0.35],
  'tread-plate': ['#6d6d6f', 0.00374, 0.95],
} as const satisfies Record<string, readonly [string, number, number]>

/** What a recipe needs to look like the scan: metres per repeat, relief in metres, range of the roughness, tintAbove. */
export const SCAN_FACTS = {
  brick: { mean: '#8a725b', depth: 0.00537, slope: 0.95, wide: 2.1, relief: 0.009, rough: [0.39, 0.91], bytes: 238136 },
  'brick-red': { mean: '#745c51', depth: 0.00446, slope: 1, wide: 1.5, relief: 0.0056, rough: [0.55, 0.82], bytes: 238998 },
  'stone-wall': { mean: '#807969', depth: 0.00361, slope: 0.55, wide: 2.6, relief: 0.0081, rough: [0.42, 0.82], bytes: 238702 },
  'plaster-clean': { mean: '#bfbeba', depth: 0.00259, slope: 0.15, wide: 2.4, relief: 0.0029, rough: [0.3, 0.69], bytes: 237370 },
  'plaster-stone': { mean: '#6b5d4f', depth: 0.0101, slope: 1.65, wide: 3.4, relief: 0.0181, rough: [0.33, 0.87], above: 0.55, bytes: 231912 },
  'concrete-panel': { mean: '#64615c', depth: 0.00896, slope: 0.35, wide: 4.8, relief: 0.0058, rough: [0.51, 0.85], bytes: 239124 },
  'concrete-rebar': { mean: '#615d58', depth: 0.00455, slope: 0.45, wide: 3, relief: 0.0131, rough: [0.51, 0.84], bytes: 234290 },
  tile: { mean: '#f5f5f5', depth: 0.0035, slope: 0.95, wide: 1, relief: 0.0033, rough: [0.02, 0.8], bytes: 87882 },
  cobble: { mean: '#7b7266', depth: 0.00268, slope: 0.4, wide: 5.4, relief: 0.0096, rough: [0.33, 0.76], bytes: 235676 },
  sand: { mean: '#b59e71', depth: 0.00669, slope: 0.3, wide: 2.4, relief: 0.0164, rough: [0.58, 0.74], bytes: 243304 },
  snow: { mean: '#aeb4c1', depth: 0.00655, slope: 0.3, wide: 2.4, relief: 0.0129, rough: [0.41, 0.64], bytes: 244316 },
  'dirt-stony': { mean: '#6a6155', depth: 0.011, slope: 0.85, wide: 2.1, relief: 0.0123, rough: [0.36, 0.83], bytes: 237422 },
  'wood-floor': { mean: '#5f4e3b', depth: 0.00178, slope: 0.25, wide: 1.9, relief: 0.0007, rough: [0.57, 0.69], bytes: 238246 },
  'metal-peeled': { mean: '#908a88', depth: 0.00218, slope: 0.6, wide: 2, relief: 0.0022, rough: [0.15, 0.95], above: 0.48, bytes: 234900 },
  'steel-rusted': { mean: '#b4ada7', depth: 0.000648, slope: 0.1, wide: 2.4, relief: 0.0009, rough: [0.07, 0.86], bytes: 234680 },
  'galvanised-rusted': { mean: '#99918d', depth: 0.000524, slope: 0.1, wide: 2.6, relief: 0.0008, rough: [0.23, 0.86], bytes: 226750 },
  'corrugated-rusted': { mean: '#58311e', depth: 0.00142, slope: 0.35, wide: 2.4, relief: 0.0018, rough: [0.46, 1], above: 0.48, bytes: 237188 },
  'tread-plate': { mean: '#6d6d6f', depth: 0.00374, slope: 0.95, wide: 0.8, relief: 0.0021, rough: [0.2, 0.73], bytes: 235452 },
}
