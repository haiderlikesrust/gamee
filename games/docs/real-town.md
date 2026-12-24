# Realistic towns: whole places, houses, streets and cover

One call builds a war-torn place that already plays well: rooms, stairs, cover, flanks and spawn points.

```js
import { defineGame, humanoid, realLight, warStreet } from '@ploot/engine'
import manifest from './manifest.json'
let town
export default defineGame({
  manifest,
  setup(ctx) {
    realLight(ctx, { mood: 'overcast' })   // always first
    town = warStreet(ctx, { seed: 4 })
    ctx.nav(town.nav)                      // after everything solid stands
  },
  startRun(ctx) {
    const { at, turn } = town.spawn
    ctx.firstPerson({ at, turn })
    for (const s of town.spawns.slice(0, 6)) ctx.mobs.add({ body: humanoid({ look: 'trooper' }), at: s.at, think: (m) => m.seek() })
  },
  update() {},
})
```

## Whole places

- `warStreet(ctx, { seed, length = 84, at, damage = .55, enter = 6, skyline = true })`: a long street, alleys behind both rows, a broken bell tower at the end.
- `cityBlock(ctx, { seed, style, at, damage = .5, enter = 4, skyline })`: a square with houses around it. Styles: `'oldtown'` market with bell tower, `'estate'` concrete flats, `'downtown'` with high-rises, `'depot'` warehouses and a crane.

- `quarter(ctx, { streets, rows, houses, yards, walls, props, … })`: a place of your own from plain data, see real-combat.

`enter` is how many houses have rooms. All return:

| Field | What it is |
|---|---|
| `spawn` | Start of the player: `{ at, turn }` |
| `spawns` | 24 clear places outdoors, 14 m or more from the player, for enemies |
| `cover` | Places to crouch, facing over the cover |
| `posts` | Places behind open windows, for snipers |
| `rooms`, `doors` | Inside houses, in front of doors |
| `houses` | See `building` |
| `lamps` | Lamps for `townLamps` |
| `spots.parked` | Free places along the kerb, for cars |
| `nav` | For `ctx.nav(place.nav)` |
| `area`, `roads`, `landmark`, `free(x, z, radius)` | Limits, streets, tower or monument, whether something fits |

```js
const hide = ctx.rng.pick(town.cover)          // an enemy runs to cover
m.seek({ x: hide.at[0], z: hide.at[2] })
```

## Night

```js
realLight(ctx, { mood: 'night' })
const town = cityBlock(ctx, { style: 'estate', seed: 3 })
const lights = townLamps(ctx, town, { count: 6, indoor: 3, color: '#ffb46e', power: 1 })
```

Without it rooms are very dim at night. Use 8 or fewer.

## building(ctx, options): House

```js
const house = building(ctx, { style: 'oldtown', at: [0, 0, -12], floors: 3, enter: 2, damage: .6, collapse: 'right', seed: 7 })
ctx.pickups.add({ kind: 'health', at: house.rooms[0].at, onTake: () => ctx.player.heal(30) })
```

- `style`: `'oldtown'`, `'block'`, `'warehouse'`, `'garage'`, `'checkpoint'`, `'farm'`, `'office'`. The front looks to +Z, `turn` rotates it.
- `size: [width, depth]`, `floors`, `tint`, `roof: 'flat' | 'pitched'`, `shops`, `balconies`.
- `enter`: storeys with rooms, 0 to 2. Two brings stairs. 0 is solid and much cheaper. Offices are always solid.
- `damage` 0 to 1: broken panes, holes, soot. `collapse: 'left' | 'right'`: a front corner that fell down.
- `closed: { left, right, back }`: sides against a neighbour, without windows.

Rooms furnish themselves by house and size: living room, bedroom, kitchen, office, shop, workshop, store. Each kind has its own walls, floor, furniture and lamp, with doors, curtains and pictures. `damage` decides how many are wrecked, below 0.3 hardly any. A shop with `shops` on has large panes to look and shoot through.

Returns `{ at, turn, size, doors, windows, rooms, roof, lamps }`.

## street(ctx, options): Street

```js
const road = street(ctx, { at: [0, 0, 0], length: 90, width: 8, crossings: [-20, 25], lights: true, wires: true })
building(ctx, { style: 'block', at: [road.total / 2 + 5, .12, 0], turn: -Math.PI / 2, size: [16, 10] })
```

Runs along Z, `turn` rotates it. More options: `pavement`, `damage`, `lamps`, `cuts: [{ side: 1, z: 10, width: 4 }]` (lowered kerbs). Returns `from, to, width, total, lamps, parked, poles`.

## prop(ctx, kind, at, options): Prop

```js
prop(ctx, 'sandbags', [2, 0, 5], { turn: 1.2, length: 4, bend: 1.57 })
prop(ctx, 'container', [9, 0, 0], { open: true })
const crate = prop(ctx, 'crate', [0, 0, 8], { dynamic: true })
crate.move(1, 0, 8)
```

- Crouch cover, about 1 to 1.4 m: `sandbags barrier cube basket stall dumpster tarp generator barricade spool`, and `crate` or `tyres` with `count: 2`.
- Full cover: `container slab tent scaffold`.
- Bullets pass: `hedgehog fence razor`.
- Low: `drum bin rubble bench bricks pallet cone`. No collider: `cone paper glass litter`.

Options: `turn, scale, seed, tint, length, height, bend, count, open, area: [halfX, halfZ], collide, dynamic`. Things placed in `startRun` leave when the next run starts.

## Putting your own place together

1. `realLight`, then ground (`street`, `terrain`), then houses, then props.
2. Cover every 6 to 10 m, clear shots of 40 m at most.
3. Two ways to each goal. `enter: 1` turns a house into a flank.
4. `ctx.nav({ area, cell: .5, climb: .5, drop: 1 })`. Coarser cells miss the doors.

## Speed

`warStreet` (25 to 30 houses) with cars and soldiers: 240 to 375 draw calls, 1 to 1.8 million triangles. On the lowest quality level 225 to 255 draw calls, 0.65 to 0.8 million. `cityBlock`: less. Phones get less rubble and simpler shadows. To save more, reduce `enter`, then `length`.

## Common mistakes

- `ctx.nav({ area: town.area })`: leaves out cell and drop. Pass `town.nav`.
- Moving a static prop. It throws. Pass `dynamic: true`.
- Dozens of `dynamic` props. Only static ones are merged.
- Houses at height 0 beside a street. The pavement is 0.12 m high.
- Bright `theme.ground`. It colours the bounce light. Use `#6b6458`.
- Clean pastel `tint`. Real walls are `#8a857b` to `#b8aa92`.
- Building a town in `startRun`. It takes half a second and belongs in `setup`.
- Decorating with `world.place` or `world.tree`: those are the soft look. Use `plant`, `car`, `prop`.
