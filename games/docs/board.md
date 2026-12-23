# Board: pointer, table camera, grids, paths, blocks, balls

Works with mouse, touch and gamepad cursor. What you make in `setup` stays and resets for every run, what you make later goes with the run. The camera looks along -Z: +X is right, smaller Z is farther away, row 0 is the far row.

## ctx.commander(options): camera above the field

Call it in `startRun` in place of a player. `fit` shows the whole area on every screen.

```js
// top
let map
// setup
map = ctx.board({ cols: 12, rows: 8, cell: 2, look: 'none' })
// startRun
const tall = ctx.renderer.height > ctx.renderer.width // a phone held upright sees a wide field from its end
ctx.commander({ fit: map, yaw: tall ? Math.PI / 2 : Math.PI })
```

Options: `fit: board | [width, depth]`, or without it `at, distance 26`; `pitch 0.95, yaw Math.PI, fov 38, zoom [near, far], bounds: half size | [x0, z0, x1, z1], edge true, pan true, rotate true, drag 'pan' | 'turn' | false, fixed false`. `fixed: true` for cards and puzzles.
- `margin: { top: 0.1, bottom: 0.25, side: 0.04 }` keeps that share of the screen free around `fit`, for your bars and buttons. A number adds to the engine's own room. `slack: 0.2` lets players push a view that already shows all of it.
- `keys: 'cells'`: arrow keys, WASD and the gamepad cross choose cells of the board (`hover`, Enter taps) and the view follows. A `fixed` camera does that by itself.
Use: `focus(point, { distance, yaw, pitch }), show(point)` (only if it is near the edge or outside)`, follow(thing | null), turn(radians), snap(), distance, yaw, enabled`. Players pan by drag or WASD, zoom by wheel, turn by right drag, Q or E.

## ctx.pointer

Read in `update`: `tapped, pressed, down, released, held` (long press), `dragging, alt` (right click or two-finger tap: cancel), `ground` (point), `onGround, over` (target below), `grabbed`. `claim()`: the camera ignores this press. A quick tap can be `pressed` and `released` in the same update, so test both without `else`. `cursor = false` takes the free gamepad cursor away when your game has its own frame. To tap or carry a model:

```js
// startRun
ctx.commander({ fit: [10, 8], fixed: true })
const card = ctx.add(sculpt().box([1, 0.08, 1.4], { color: '#e9e2d2', round: 0.04 }).mesh())
ctx.pointer.add(card, {
  tap: (t) => ctx.pointer.outline(t.object, '#ffb02e'),
  drag: true, lift: 0.4,
  drop: (t, point) => Math.abs(point.x) < 3, // false: it goes back
})
```

`add(thing, { tap, hold, hover(t, on), drag, drop(t, point, over), lift, size, outline, data })` returns a target with `object, data, enabled, remove()`. `outline(thing, color | null)`.

## ctx.board(options): square or hex grid

```js
// top
let map, unit, busy
const show = () => map.mark('walk', map.reach(map.cellOf(unit), 4), { color: '#5cb8ff' })
// setup
map = ctx.board({ cols: 10, rows: 8, kind: 'hex', cell: 1.4 })
for (const c of [map.get(4, 3), map.get(5, 4)]) { c.blocked = c.opaque = true; map.paint(c, '#7d6a58') }
// startRun
ctx.commander({ fit: map })
unit = humanoid({ look: 'trooper' })
map.put(unit, map.get(1, 4))
busy = false
show()
// update
const c = map.tapped, way = c && !busy ? map.path(map.cellOf(unit), c) : []
if (way.length && map.costOf(c) <= 4) {
  busy = true
  map.clearMarks()
  map.move(unit, way, { onDone: () => { busy = false; show() } })
}
```

Options: `cols, rows, cell 1, at, kind 'square' | 'hex', look 'tiles' | 'lines' | 'none', colors: [a, b], surface, height(c, r), frame, hover`.
Cell: `c, r, x, y, z, blocked, opaque` (stops sight)`, cost, piece, data` (yours).
- Input: `hover, tapped, pressed, swiped: { from, to }` (drag to a neighbour), `enabled`.
- Find: `get(c, r), cellAt(point), cells, neighbours(cell, diagonal), distance(a, b), range(cell, max, { min, sight }), sees(a, b), line(a, b)`.
- Walk: `path(a, b, { diagonal, climb, pass(cell) })` gives the cells after `a`. `reach(cell, points)`: all cells it can afford. `costOf(cell)` after either.
- Pieces: `put(thing, cell, { turn, size: [w, d] }), move(thing, cell | path, { speed, hop, drop, onStep, onDone }), take(thing), lift(thing), cellOf(thing), fits(cell), busy`. `take` removes the model, `lift` only frees the cell.
- Show: `mark(name, cells | null, { color, style 'fill' | 'ring' | 'dot' | 'cross', alpha, pulse }), clearMarks(), paint(cell, color)`, `preview(cell | null, [w, d], ok)`: green or red, true when it fits.

Gem puzzles: on `swiped`, `move` both pieces, then check. New gems: `put`, then `move` with `drop: true`.

## ctx.path(points, options): walkers for tower defence

```js
// top
let road, map, towers, wave
// setup
road = ctx.path([[-12, 0, -4], [0, 0, -4], [0, 0, 4], [12, 0, 4]], { width: 2, kinds: ['wolf'] })
map = ctx.board({ cols: 12, rows: 8, cell: 2, look: 'none' })
for (const c of map.cells) c.blocked = road.nearest(c.x, c.z).distance < 1.8
// startRun
ctx.commander({ fit: map })
towers = []
wave = 0
// update
if ((wave -= dt) < 0) { wave = 1; road.send('wolf', { health: 30, onEnd: () => ctx.run.end({ title: 'They got through' }), onDeath: () => ctx.run.add(10) }) }
const c = map.hover
if (map.preview(c) && map.tapped) towers.push({ c, t: 0, o: map.put(sculpt().cylinder(0.7, 0.5, 1.6, { at: [0, 0.8, 0], color: '#b9b3a8' }).mesh(), c) })
for (const t of towers) {
  const w = (t.t -= dt) < 0 && road.pick(t.c, 6)
  if (w) { t.t = 0.5; ctx.fx.tracer(t.o.position.clone().setY(1.6), w.center()); w.hurt(10); w.slow(0.5, 1) }
}
```

Options: `width 2, round, closed, look 'dirt' | 'stone' | 'none', color, kinds` (every creature or look that will come, so none causes a stutter). A look or creature you defined goes before a ready walker of that name.
- `send(kind, { speed, health, scale, side, tint, start, onEnd(w), onDeath(w), onHurt(w, damage, kind), data })`. `onHurt` returns the damage that counts, for armour: `w.hurt(10, { kind: 'fire' })`. Kinds: any creature or look, the simple `grunt, runner, brute, beetle, flyer`, or a `humanoid()` for one boss.
- `pick(point, range, 'first' | 'last' | 'strong' | 'near'), blast(point, radius, damage), walkers, point(0 to 1), nearest(x, z)`. `fx.shoot` hits walkers too.
- Walker: `position, progress` (0 to 1), `health, speed, hurt(n), slow(factor, seconds), stun(seconds), knock(metres), remove(), data`.

`ctx.copies((s) => s.ball(0.3))` draws one model many times (towers, crops, gems): `add({ at, turn, scale, color })` returns `position, rotation, scale, visible, remove()`. For a material of your own set it on each of `copies.meshes`.

## ctx.voxels(options): world of blocks

```js
// top
let land, bag
// setup
land = ctx.voxels({ size: [64, 32, 64], seed: 5, palette: { gem: { color: '#8f6bff', glow: 1, hard: 1 } } })
// startRun
bag = 0
ctx.firstPerson({ at: land.top(0, 0).toArray() })
ctx.input.bind('fire', { touch: 'Dig', big: true }).bind('build', { keys: ['Mouse2', 'KeyF'], pad: [6], touch: 'Build' })
// update
const got = land.dig(ctx.input.down('fire') ? dt : 0)
if (got) { bag++; ctx.run.add(5) }
if (ctx.input.pressed('build') && bag && land.build('plank')) bag--
```

Options: `size, cell 1, at, palette, hills, sea, trees, seed, walls, keep` or `generate(x, y, z)` returning a name or null. The ground lies near `sea`: a deep mine needs a high one. Ready blocks: `grass dirt stone sand wood leaves plank brick snow ore lamp water`. A block is `{ color, top, glow, hard (seconds to dig), liquid, metal }`.
Use: `dig(work, reach)` every update (0 when not digging), `build(name, reach), aim(reach), get(x, y, z), set(x, y, z, name | null), fill(a, b, name | null), blast(point, radius), cellAt(point), center(x, y, z), top(x, z), count(name), inLiquid(point), save(), load(edits), onChange`. With a commander the pointer aims.
Blocks count from 0 in the corner. `top(x, z)` takes metres and gives the ground there. What `setup` digs or builds is there again in every run. `keep: true`: what players build stays too. Underground, move a `THREE.PointLight` (2.6, distance 12) with the player and lower `ctx.renderer.post.exposure` to 0.45.

## ctx.balls

```js
// top
let me, ball
// setup
ctx.balls.ground = 'grass'
ctx.balls.goal({ at: [0, 0, -14], size: [6, 2.4], onScore: (b) => { ctx.run.add(100); ctx.time.after(1, () => b.place([0, 0.2, 0])) } })
// startRun
me = ctx.thirdPerson({ body: humanoid({ look: 'footballer' }), at: [0, 0, 5], yaw: Math.PI })
ball = ctx.balls.add({ look: 'football', at: [0, 0, 0] })
// update
if (ball.dribble(me) && ctx.input.pressed('fire')) ball.kick(me.yaw, 18, { lift: 0.2 })
```

A top-down hero dribbles where the body looks: `ball.dribble({ position: p.position, velocity: p.velocity, radius: p.radius, yaw: p.facing })`.

Golf:

```js
// top
let ball, shots
// setup
ctx.balls.ground = 'green'
for (const x of [-2.2, 2.2]) ctx.world.box({ at: [x, 0, 0], size: [0.4, 0.5, 16] })
ctx.balls.hole({ at: [0, 0, -6], onSink: () => ctx.run.end({ title: `Done in ${shots}` }) })
// startRun
shots = 0
ball = ctx.balls.add({ look: 'golf', at: [0, 0, 6] })
ctx.commander({ distance: 14, drag: 'turn' }).follow(ball)
// update
if (ctx.balls.sling(ball, { max: 14 })) shots++
```

- `add({ look 'plain' | 'football' | 'golf' | 'bowling' | 'steel' | 'beach' | 'marble', at, radius, color, bounce, roll, mass, trail, onHit(other, speed) })`
- Ball: `position, velocity, speed, resting, lastTouch, kick(point | yaw, speed, { lift, curl }), lob(point, height), dribble(player), reach(player)` ('foot', 'chest', 'head' or null), `place(at), stop(), remove()`. Lost balls come back.
- `goal`, `hole`, `zone({ at, size, onEnter(ball) })`, `rack({ at, onDown(pin) })` ten pins, `bumper({ at, onHit })`, `flipper({ at, side: 'left' })` with `.on`, `aim(ball, velocity)` predicted line, `still` (all rest), `tilt` (vector: slope of a pinball table).
- `ctx.balls.ground = name` or `(x, z) => name`: `floor grass green rough sand ice wood rubber`.

## Common mistakes

1. Forgetting marks: they stay until `mark(name, null)`.
2. Using `path` without a check: `[]` means no way, or already there.
3. Setting `position` yourself. Use `map.move` for pieces, `place` for balls.
4. `sling` and `dig` only on a press. They must run every update.
5. `distance` together with `fit`. `fit` finds the distance.
6. Pure white on big flat things glows: use `#e9e2d2`.

Bots: `ctx.pointer.tapAt(cell)` and `ctx.pointer.dragAt(from, to, seconds)`.
