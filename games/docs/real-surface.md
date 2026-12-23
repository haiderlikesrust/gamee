# Realistic surfaces, marks and ground

Photographic materials for grounded games. They need no UVs, age by themselves and react to rain and snow.

## surface(name, options?): a material for any mesh

```js
// setup
const wall = new THREE.Mesh(edges(new THREE.BoxGeometry(12, 4, 0.4)), surface('brick', { dirt: 0.7 }))
wall.position.set(0, 2, -8); wall.castShadow = wall.receiveShadow = true
ctx.scene.add(wall)
ctx.physics.add({ kind: 'box', at: [0, 0, -8], size: [12, 4, 0.4], tag: 'brick' })
```

Names: `concrete, concrete-painted, plaster, plaster-damaged, brick, asphalt, asphalt-cracked, paving, dirt, gravel, mud, sand, grass, rock, snow, planks, wood-painted, metal-painted, metal-bare, metal-rusted, corrugated, galvanised, rubber, plastic, glass, glass-dirty, fabric, canvas, camo-desert, camo-urban, camo-woodland, camo-winter, webbing, leather, skin, tile, roof-tile, rubble, bark, gunmetal, polymer`.

The defaults are good. Options:
- `tint`: the average colour you want. Stains and grain stay.
- `wear`, `dirt`, `wet`, `dust`, `snow`: 0 to 1.
- `scale`: 2 makes the pattern twice as big. `seed`: another part of it. `turn: Math.PI / 2` lays planks flat.
- `space: 'object'` for everything that moves, turns or is instanced. The default `'world'` lets walls side by side line up.
- `base`: height of the ground the thing stands on, for splashed dirt. Default 0, `false` for none.
- `clear` 0 to 1 (glass), `gloss` -1 to 1, `doubleSided`, `vertexColors`.
- `own: true`: a material of its own, which you may change, dispose or flash with `material.flash.value.set(1, 1, 1, strength)`. All others are shared.

`edges(geometry, { angle: 28 })` returns a copy that knows its hard edges. Edges then catch light and chip, inner corners collect dirt. Without it things look newer. Call it once per part, before merging. Merged parts must all have it.

`surfaceKind(material | mesh | name)` returns `concrete, metal, wood, dirt, glass, fabric, flesh, water` or `snow`, for steps and hits.

`preloadSurfaces('snow', 'glass')` in `setup` for surfaces that first appear during play.

## surfaceWeather({ wet, rain, snow }): the whole world at once

```js
surfaceWeather({ wet: 0.8, rain: 1 })   // dark wet walls, puddles in low spots, rings of drops
surfaceWeather({ wet: 0, rain: 0, snow: 0.8 })   // white top faces, wheel tracks on roads
```

Puddles start at `wet` 0.6. Values may change every step. Also `dirtColor` and `dustColor`. `surfaceQuality(2 | 1 | 0)`: 1 drops the depth of close-ups, 0 is plain. Phones start at 1.

## decal(ctx, options): marks on surfaces

```js
// update, when the player shoots
const hit = ctx.physics.raycast(from, dir, 80, { ignore: player })
if (hit) decal(ctx, { kind: 'bullet', on: hit.tag, at: hit.point, normal: hit.normal })
// setup
decal(ctx, { kind: 'leak', at: [2, 2.6, -7.8], normal: [0, 0, 1], size: 1.2 })
decal(ctx, { kind: 'skid', at: [0, 0, 0], path: [[0, 0, 0], [0.4, 0, 6], [2, 0, 11]] })
```

- `kind: 'bullet'` with `on` (surface name, kind, material or mesh) picks the right hole. Or say it: `bullet-concrete, -plaster, -brick, -metal, -wood, -glass, -dirt, -snow, -fabric`.
- Damage: `crater, scorch, crack`. Age: `leak, rust` (`at` is the top), `oil, mud, stain, splash, poster`.
- Road: `line` (with `to` or `path`, `dash: [2, 4]`), `zebra` (`size: [across, along]`), `arrow, skid, tread`.
- `normal` defaults to up, `size` is metres and has a good default. Also `turn, tint, alpha, variant, life` (seconds).

Marks bend over what the physics has there, so add colliders first. Holes, craters and soot made during a run replace the oldest after 2400 (phones 700) and vanish with the run. Everything else belongs to the level. `keep: true` puts a hole there too. All marks together cost two draw calls. `decals(ctx).clear()` removes the fight.

## ground(ctx, options): land and streets

```js
// setup
const land = ground(ctx, {
  size: 140,
  layers: ['grass', 'dirt', 'rock'],
  roads: [
    { path: [[0, 80], [0, -80]], lines: 'double' },
    { path: [[-80, -14], [80, -14]], width: 6 },
    { path: [[20, -14], [40, 20], [80, 30]], width: 3.5, kerb: false, curve: true },
  ],
})
const y = land.height(5, 10)
```

It adds itself to the scene and the physics. Roads get kerbs of single stones, gutters, drains, pavements, lines and rounded junctions. `kerb: false` is a worn track.

- `height: (x, z) => metres` shapes the land. Roads level it by themselves.
- `layers`: one to four names or `{ surface, tint, scale }`. First everywhere, second in patches, third on steep slopes. `paint: (x, z, slope) => 'mud'` or `{ grass: 1, mud: 0.6 }` decides it yourself.
- `pavement` 2.4 (0: none), `kerb` 0.13, `walk: 'paving' | 'concrete' | 'asphalt'`, `road: 'asphalt' | 'concrete'`, `track`, `drains`, `at`, `cell`, `solid`.
- Returns `height(x, z)`, `surfaceAt(x, z)`, `kindAt(x, z)`, `kerbAt(x, z)` (metres to the kerb, negative on the road), `object`, `dispose()`.

For land of a kilometre and more use the terrain call.

## Common mistakes

- `'world'` surfaces on moving things: the pattern swims through them. Use `space: 'object'`.
- Changing a shared material. Ask with `own: true` first.
- Slightly other options for every wall. Each set is one more material, so reuse a few.
- Roads that end inside the ground show a cut end. Run them past the border.
- Marks before their wall has a collider float flat.
- `ground` twice at the same place, or an engine ground under it: they flicker.
- White, black and bright tints look like toys. Stay between `#2a2a28` and `#b8b4a8`.
