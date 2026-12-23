# Scanned materials and skies: what to use and how to put it in

Every tile and every sky was compared with the old picture a second time, by an agent that had not made them. The numbers below are the corrected ones. They replace all earlier versions of this note.

## State on 23 December, 03:25

- **Skies are in.** `sky.ts` already has all the changes. Nothing to do there. The storm and dawn pictures and their numbers in `scan-skies.ts` are newer than the first version.
- **Materials are not in yet.** `surface.ts` has no `SCAN_TILES`. Follow "Changes in surface.ts" and "Changes in other files" below.
- If you started from an earlier version of this note, these numbers changed: brick (`size`, `relief`), plaster (`contrast`), plaster-stone (`tint`, `tintAbove`), concrete-panel (`tint`, `dirt`), steel-rusted, galvanised-rusted, corrugated-rusted, and five colours in `NATURAL`. The pictures of brick, stone-wall, plaster-clean, plaster-stone, concrete-panel and wood-floor were rebuilt, so old numbers no longer fit them.
- **Putting the materials in changes the generated street only a little.** `building.ts` and `street.ts` build with concrete, asphalt, paving and plaster, and only plaster and the brick in the holes get a new picture. The big gain is in the 13 new names, and somebody has to use them. See "Optional: houses that show the scans".

Found on the way, not part of the scans: since 03:16 `unseen` in `rubble.ts` (line 431) is a `ShaderMaterial`. `probes.ts` line 204 skips those, so the bounce light sees no walls and every open room is as bright as the street, with white floors. With `MeshStandardMaterial` as before the rooms are dark again (tested three times). `MeshBasicMaterial` does not help, the rooms stay bright.

## Skies

Six pictures in `public/game-assets/real/light-scan/`, numbers in `scan-skies.ts`.

| Mood | Source | KB old | KB new | Compared with the old picture |
| --- | --- | --- | --- | --- |
| noon | scan noon, sun removed | 57 | 121 | Clearly better: deeper blue, real backlit clouds, haze no longer brown |
| overcast | scan storm, mirrored and greyed | 23 | 48 | Slightly better: more cloud detail, same light |
| dusk | scan dusk, sun removed | 41 | 70 | Better in the open (lit clouds away from the sun). In a street about even: less cloud, less warm |
| storm | scan storm | 30 | 81 | Better after a correction. The first version was tamer than the old picture and looked like overcast. It now has darker clouds, brighter gaps and less haze, and is sharper in a street. Straight toward the light the old one still had the bigger shapes |
| dawn | scan dawn | 25 | 29 | Better after a correction. The first version was too pink toward the sun and turned white walls lilac. Now walls stay neutral. Away from the sun it is nearly plain |
| night | old picture, stored anew | 30 | 83 | Looks the same |

Total 432 KB instead of 205 KB. A game loads one mood at a time.

- Storm and overcast come from the same scan. Do not switch between the two in one scene while the player looks at the sky.
- The overcast scan is blurry with a dark bank on one side, and in the night scan the stars become white blobs. Neither is used.
- `at`, `mean` and `boost` are measured from the pictures. `near` and `far` (haze) were set by eye in a street, because the measured haze toward the sun covers the walls. `sky`, storm `key` 0.12 and the night exposure limit of 30 are choices too. The limit makes rooms without a lamp readable at night and is a camera change, not a gain from the picture.
- The pictures are stored in a new way that belongs to the shader line `c = uGain * c / (1. - uBoost * c);`. An old picture with this line has the wrong brightness. To keep an old picture for a mood, give its recipe a `photo` like night has.
- Rebuild: `npx tsx scripts/make-skies.ts [mood ...]`, then copy the printed `at`, `mean` and `boost` to `scan-skies.ts`. `--try <folder>` leaves the game alone.
- Can go now: `public/game-assets/real/light/sky-{overcast,noon,dusk,storm,dawn}.webp`. The game no longer loads `sky-night.webp` either, but `make-skies.ts` reads it. Move it to `assets-source` and change the path in the night recipe, or leave it.

## Materials

18 tiles (3.9 MB together, 85 to 238 KB each, 1024 px) in `public/game-assets/real/surface-scan/`, made by `scripts/make-scans.ts`. Their numbers are in `scan-tiles.ts`. The changes below were tried on a copy of `games/engine-real` from 03:20: it type-checks, and `warStreet`, `ground` and a mixed street corner were rendered with it, dry and wet.

Five surfaces get a new picture, 13 surfaces are new. A game loads only the tiles it uses.

### Changes in surface.ts

1. Below the import of `../engine-next/math`:
```ts
import { SCAN_TILES } from './scan-tiles'
```
2. At the end of `RealSurface`, after `'gunmetal' | 'polymer'`:
```ts
  | 'brick-red' | 'stone-wall' | 'plaster-stone' | 'concrete-panel' | 'concrete-rebar' | 'cobble' | 'dirt-stony' | 'wood-floor'
  | 'metal-peeled' | 'steel-rusted' | 'galvanised-rusted' | 'corrugated-rusted' | 'tread-plate'
```
3. In `TILES`, take out `brick: ['#604f48', 0.009, 1.4],` and add as the last line:
```ts
  ...SCAN_TILES,
```
4. In `tileSet`, replace the line `const at = ...`:
```ts
  const at = `/game-assets/real/${name in SCAN_TILES ? 'surface-scan' : 'surface'}/${name}`
```
5. In `RECIPES`, replace these five lines:
```ts
  plaster: { tile: 'plaster-clean', kind: 'concrete', size: 2.4, tint: '#aba497', contrast: 0.8, rough: [0.3, 0.69], grain: 1, bare: { color: '#9c8f7c', width: 0.03, rough: 0.95 }, wear: 0.4, dirt: 0.5, streaks: 0.9, vary: 0.6, soak: 0.5, bevel: 0.012 },
  brick: { tile: 'brick', kind: 'concrete', size: 2.1, relief: 0.009, regular: true, tint: '#6d564d', keep: 0.85, rough: [0.39, 0.91], grain: 0.8, bare: { color: '#7d5544', width: 0.022, rough: 0.95 }, wear: 0.45, dirt: 0.45, streaks: 0.45, vary: 0.6, soak: 0.5, bevel: 0.01 },
  sand: { tile: 'sand', kind: 'dirt', size: 2.4, relief: 0.016, tint: '#a19078', keep: 0.6, rough: [0.58, 0.74], grain: 1, dirt: 0.1, vary: 0.4, soak: 0.5 },
  snow: { tile: 'snow', kind: 'snow', size: 2.4, relief: 0.013, tint: '#cfd4d9', keep: 0, contrast: 0.5, rough: [0.41, 0.64], grain: 1, vary: 0.12, soak: 0.25, bevel: 0.04 },
  tile: { tile: 'tile', kind: 'concrete', size: 1, regular: true, tint: '#b0b2aa', rough: [0.02, 0.8], dirt: 0.55, streaks: 0.4, vary: 0.25, soak: 0.1, bevel: 0.006, bare: STONE, wear: 0.3 },
```
6. In `RECIPES`, add these 13 lines after `polymer`:
```ts
  'brick-red': { tile: 'brick-red', kind: 'concrete', size: 1.5, relief: 0.006, regular: true, keep: 0.85, rough: [0.55, 0.82], grain: 0.8, bare: { color: '#7d5544', width: 0.022, rough: 0.95 }, wear: 0.45, dirt: 0.45, streaks: 0.45, vary: 0.6, soak: 0.5, bevel: 0.01 },
  'stone-wall': { tile: 'stone-wall', kind: 'concrete', size: 2.6, relief: 0.008, regular: true, keep: 0.85, rough: [0.42, 0.82], grain: 0.8, bare: STONE, wear: 0.45, dirt: 0.45, streaks: 0.45, vary: 0.6, soak: 0.5, bevel: 0.02 },
  'plaster-stone': { tile: 'plaster-stone', kind: 'concrete', size: 3.4, relief: 0.018, tint: '#a29c8f', tintAbove: 0.55, rough: [0.33, 0.87], grain: 0.9, bare: { color: '#8f6a55', width: 0.05, rough: 0.95 }, wear: 0.6, dirt: 0.6, streaks: 0.8, vary: 0.5, soak: 0.5, bevel: 0.015 },
  'concrete-panel': { tile: 'concrete-panel', kind: 'concrete', size: 4.8, regular: true, tint: '#a19d93', keep: 0.75, rough: [0.51, 0.85], grain: 0.8, bare: STONE, wear: 0.45, dirt: 0.4, streaks: 0.7, vary: 0.5, soak: 0.5, bevel: 0.012 },
  'concrete-rebar': { tile: 'concrete-rebar', kind: 'concrete', size: 3, relief: 0.02, tint: '#99958b', keep: 0.75, rough: [0.51, 0.84], grain: 0.8, bare: STONE, wear: 0.45, dirt: 0.5, streaks: 0.7, vary: 0.5, soak: 0.5, bevel: 0.012 },
  cobble: { tile: 'cobble', kind: 'concrete', size: 5.4, relief: 0.01, regular: true, rough: [0.33, 0.76], grain: 0.7, bare: STONE, wear: 0.4, dirt: 0.45, vary: 0.5, soak: 0.5, bevel: 0.012 },
  'dirt-stony': { tile: 'dirt-stony', kind: 'dirt', size: 2.1, relief: 0.012, keep: 0.8, rough: [0.36, 0.83], grain: 0.8, dirt: 0.2, vary: 0.6, soak: 0.55 },
  'wood-floor': { tile: 'wood-floor', kind: 'wood', size: 1.9, regular: true, rough: [0.57, 0.69], grain: 0.25, bare: { color: '#a58d70', width: 0.014, rough: 0.85 }, wear: 0.4, dirt: 0.4, streaks: 0.3, vary: 0.45, soak: 0.55, bevel: 0.006 },
  'metal-peeled': { tile: 'metal-peeled', kind: 'metal', size: 2, tint: '#5b6054', tintAbove: 0.48, rough: [0.15, 0.95], metal: 1, rust: true, scratch: 0.5, bare: { color: '#5d4a3c', width: 0.014, rough: 0.7, metal: 0.4 }, wear: 0.5, dirt: 0.45, streaks: 0.7, vary: 0.3, soak: 0.1, bevel: 0.006 },
  'steel-rusted': { tile: 'steel-rusted', kind: 'metal', size: 1.5, tint: '#85807b', keep: 0.7, rough: [0.18, 0.86], metal: 0.9, rust: true, scratch: 1, bare: STEEL, wear: 0.4, dirt: 0.4, streaks: 0.3, vary: 0.3, soak: 0.05, bevel: 0.005 },
  'galvanised-rusted': { tile: 'galvanised-rusted', kind: 'metal', size: 2.6, regular: true, keep: 0.7, contrast: 0.85, rough: [0.23, 0.86], metal: 0.85, rust: true, scratch: 0.6, bare: STEEL, wear: 0.3, dirt: 0.4, streaks: 0.7, vary: 0.35, soak: 0.05, bevel: 0.005 },
  'corrugated-rusted': { tile: 'corrugated-rusted', kind: 'metal', size: 2.4, tint: '#5f564d', tintAbove: 0.48, keep: 0.7, rough: [0.46, 1], metal: 1, rust: true, waves: [0.076, 0.018], scratch: 0.3, bare: { color: '#6d4a34', width: 0.02, rough: 0.8, metal: 0.2 }, wear: 0.5, dirt: 0.55, streaks: 1, vary: 0.4, soak: 0.1 },
  'tread-plate': { tile: 'tread-plate', kind: 'metal', size: 0.8, regular: true, tint: '#72716d', rough: [0.2, 0.73], metal: 1, scratch: 1, bare: STEEL, wear: 0.4, dirt: 0.4, streaks: 0.3, vary: 0.3, soak: 0.05, bevel: 0.005 },
```

### Changes in other files

- `rubble.ts`, end of `NATURAL`. Without it the town builder paints the new surfaces too light:
```ts
, 'brick-red': '#745c51', 'stone-wall': '#807969', 'plaster-stone': '#a29c8f', 'concrete-panel': '#948e83', 'concrete-rebar': '#8d877c', cobble: '#7b7266', sand: '#a19078', snow: '#cfd4d9', 'dirt-stony': '#6a6155', 'wood-floor': '#5f4e3b', 'metal-peeled': '#5b6054', 'steel-rusted': '#85807b', 'galvanised-rusted': '#99918d', 'corrugated-rusted': '#5f564d', 'tread-plate': '#72716d'
```
- `decal.ts`, `bulletKind`, so that bullet holes fit:
```ts
  if (name === 'brick' || name === 'brick-red') return 'bullet-brick'
  if (name === 'plaster' || name === 'plaster-damaged' || name === 'plaster-stone') return 'bullet-plaster'
```
- `look.ts`, optional, now that there are real ones: in `PHOTO`, `cobble: ['cobble']` instead of `['paving', { scale: 0.6 }]`.
- `touch.ts`, `ground.ts`, `terrain.ts`, `building.ts` and `street.ts` need no change.

### Optional: houses that show the scans

All old town houses are plastered, so a street hardly shows the new walls. This was tried in a copy of `building.ts` and makes the street clearly more varied: every sixth house each has broken plaster, bare brick and stone. In front of `export function building`:
```ts
const BARE: Partial<Record<number, { skin: Skin; walls: string[] }>> = {
  1: { skin: 'plaster-stone', walls: ['#a29c8f', '#a39478', '#9ba29b'] },
  3: { skin: 'brick', walls: ['#86604f', '#7d5a4a', '#8a6a57'] },
  5: { skin: 'stone-wall', walls: ['#807969', '#8a8270'] },
}
```
In the first line of `building`, the last `: STYLES[style], r = new Rng(` becomes:
```ts
 : { ...STYLES[style], ...(style === 'oldtown' ? BARE[seed % 6] : undefined) }, r = new Rng(
```
Existing towns keep their shape but some houses get another wall, and a few details such as roof tanks move. Not checked: bullet holes on these walls, houses you can walk into, frame time.

### New picture for an old name

| Surface | Compared with the old one |
| --- | --- |
| brick | Better: uneven worn bricks, missing faces, pale mortar. The tile is 2.1 m wide with bricks of about 24 x 5.4 cm. It was 30 percent too long before, and its upper and lower half were the same, which showed as a repeat every 1.2 m |
| plaster | Better: trowel marks and stains, and no longer the concrete picture. The scan has the same crumb about seven times and looked like melted wax up close, so its relief was pressed down. Keep `contrast: 0.8`, or the same dark smears show on a long wall. At 30 cm it is a little softer than the old one |
| sand | Much better: sand with wind ripples. The old one was dirt with stones, tinted |
| snow | Better in low sun (soft dents). In overcast almost the same |
| tile | Better: smooth glazed tiles with thin joints. The old one was concrete with drawn lines |

### New names

| Surface | Good for |
| --- | --- |
| stone-wall | Old towns, farms, churches, yard walls. One of the best |
| cobble | Old town streets and squares. Stones of about 11 cm |
| dirt-stony | Dark soil with broken stone and bits of wood, for ruins and rail yards. Also as a layer of `ground` |
| brick-red | Tidy modern brick, for walls that are not damaged. From 10 m the joints almost vanish |
| plaster-stone | A ruin: paint and base plaster with holes down to hollow blocks. Very good at 2 m. For single houses, not for a whole street. A light tint makes the holes stand out a lot, so stay near `#a29c8f` |
| concrete-panel | Cast walls. The joints are raised fins, as in the scan and in real cast concrete. That is not a relief turned inside out |
| concrete-rebar | Shot-up concrete with rusty bars in the holes. The holes are shallow. Large ones still need real geometry |
| wood-floor | Rooms. The boards run along z when lying flat |
| tread-plate | Metal floors, stairs, truck beds |
| galvanised-rusted | Zinc sheet with rust runs, for tanks and roofs |
| corrugated-rusted | Rusty sheds. The tint colours the paint that is left. Keep it dark, or the paint turns into light spots from far away |
| steel-rusted | Small plates only. One rust stain comes back every 1.5 m |
| metal-peeled | Wrecks, barrels, small shutters. The white undercoat between paint and rust stays white under any tint, so on a normal door it looks like camouflage. For that take metal-painted |

### Old pictures that stay

- concrete: the scan is bland and has no pores.
- plaster-damaged: the scan is half brick and looks like camouflage on a house. For more damage there is plaster-stone.
- asphalt, asphalt-cracked: the scans have no grit, and the cracks look like tree bark.
- paving: the scan looks like new office slabs.
- dirt, gravel, grass, rock, rubble: the old ones have sharper stones, blades and ledges.
- mud: the scan is a beach with ripples, not churned mud.
- planks, wood-painted: the old ones show single weathered boards, the scans repeat visibly, wood-painted worst of all.
- metal-painted: only 38 percent of the scan is paint. It became the new surface metal-peeled.
- metal-rusted: the scan is evenly orange. The dark old one fits burnt cars better.
- corrugated: the scan is clean but dull, the old one has rust spots.
- roof-tile: the scan has a few bright tiles that come back on every roof.
- bark, steel, canvas, leather: no clear gain, side by side almost the same.

Not added because they look like another tile in play: concrete-broken (like concrete), asphalt-patched (like wood).
The settings of all these are still in the script under `LEFT_OUT`.

### Old files that can go

Only `public/game-assets/real/surface/brick-c.webp` and `brick-m.webp` (434 KB). All other old pictures are still used, also by the decals. `scripts/make-surface.ts` still has the brick recipe and makes the two files again when it runs.

### Good to know

- Rebuild: `npx tsx scripts/make-scans.ts [name ...]`. `--try <folder>` leaves the game alone, `--sheet <folder>` writes a 3 by 3 repeat of each tile. All tiles take about three minutes. If the numbers change, copy `rough` and `above` from `SCAN_FACTS` into the recipe.
- Three options are new in that script: `turn` (for scans half as high as wide: the second half is a mirrored copy, cut along the joints, so nothing repeats halfway), `gentle` (presses down slopes that are steeper than this) and `calm` (takes light and dark out of the coat but leaves the holes).
- `regular: true` keeps the tile in its grid. Without it the shader shifts patches to hide the repeat. That works for plaster and dirt, but turns strong patterns such as rust into swirls.
- `keep` and `contrast` only act where the tint acts. They do not calm the parts below `tintAbove`.
- `rough` is the measured range of the scan and `size` its real width where known (brick-red, cobble, dirt-stony, wood-floor, tile). The other widths are estimates from bricks and boards.
- Four tints each were checked at 2 and 10 m on plaster, plaster-stone, brick, stone-wall, concrete-rebar, concrete-panel, corrugated-rusted, metal-peeled and tile. The colours come out as on the old surfaces.
- Not measured: frame time. Only tested on one PC with Chrome and an RTX 5090.
