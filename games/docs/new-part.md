# New part: a thing no part does

A part is one thing a game can do, in a file of its own: a grappling hook, a jump pad, a goal, a weapon.

## 1. Look first

1. Does the engine have it? Read the list of pages you do not have. `ctx.pickups`, `ctx.mobs`, `ctx.physics` and `ctx.fx` do a lot.
2. Do you have the tool `part`? `part({ find: "carry something" })` looks through finished parts, `part({ show: "carry" })` shows one with its code. If it fits, take it.
3. Only then make it, as small as it can be and still be fun.

## 2. Five rules

1. The file imports only `@ploot/engine` and files of its own. Everything else is handed to it: `createThing(ctx, place)`.
2. Build heavy things once in `setup`: shapes, materials, models. Make in `startRun` what begins anew with every run: counters, who has what. `ctx.player` is new in every run, so read it there.
3. Chance only from `ctx.rng`, time only from `ctx.time` and `dt`. For looks alone use your own `new Rng(7)`. We play every run again, and it has to come out the same.
4. Numbers come from `ctx.num('name')`, with the same name in `params` of the manifest. One moment shows that the part works: `ctx.moment('key')`, with the same key in `moments`.
5. `main.js` connects it. Add your lines, and leave the old ones and their order as they are.

## 3. A finished example

Jump pads: step on one and it throws you up. The new file `pads.js`:

```js
import { surface, THREE } from '@ploot/engine'

const NEAR = 1.2, REST = 1

/** In setup. spots: [x, z] of every pad, on open ground. */
export function buildPads(ctx, spots) {
  const shape = new THREE.CylinderGeometry(1.1, 1.2, 0.12, 24), look = surface('metal')
  return spots.map(([x, z]) => {
    const y = Math.max(0, ctx.physics.groundAt(x, z, 1.5)), mesh = new THREE.Mesh(shape, look)
    mesh.position.set(x, y + 0.06, z); mesh.receiveShadow = true; ctx.scene.add(mesh)
    return new THREE.Vector3(x, y, z)
  })
}

/** In startRun, after the player is made. */
export function createPads(ctx, pads) {
  const p = ctx.player
  let wait = 0
  const far = (q) => Math.hypot(q.x - p.position.x, q.z - p.position.z)
  const part = {
    used: 0,
    nearest: () => pads.reduce((a, b) => (far(b) < far(a) ? b : a)),
    update(dt) {
      wait -= dt
      const pad = part.nearest()
      if (wait > 0 || p.dead || !p.grounded || far(pad) > NEAR || Math.abs(p.position.y - pad.y) > 0.6) return
      wait = REST; part.used++
      p.push(0, ctx.num('padPower'), 0)
      ctx.audio.play('jump', { at: pad })
      ctx.moment('pad-used')
    },
  }
  return part
}
```

Lines to add in `main.js`:

```js
// top
import { buildPads, createPads } from './pads.js'
let spots, pads
// setup, at the end
spots = buildPads(ctx, [[0, 36], [0, 8]])
// startRun, right after the player is made
pads = createPads(ctx, spots)
// update, after the player
pads.update(dt)
// bot(ctx), first
if (pads && !pads.used && ctx.time.now < 15) return ctx.bot.goTo(pads.nearest());
```

In `manifest.json` add to what is there:

```json
{
  "params": { "padPower": 10 },
  "dials": [{ "key": "padPower", "label": "Power of the jump pads", "hint": "10 throws you as high as a door.", "min": 4, "max": 14, "step": 1 }],
  "moments": [{ "key": "pad-used", "label": "a player uses a jump pad" }]
}
```

More to read: `part({ show: "carry" })` is a goal that also works in a team, `car-gun` is a larger part in three files.

## 4. Known mistakes

- `Math.random()` is used, or `ctx.rng` for something that is only seen. Each is one row of numbers for the whole run: one more draw, and everything after it comes out different. Looks have an own `Rng`.
- `setTimeout` goes on while the game is paused. Use `ctx.time.after(2, fn)` or count `dt`.
- Shapes and materials are made while people play. The picture stops for a moment. Make them in `setup` and hide them with `visible`.
- A second player is made. There is one `ctx.player`. To make it faster or slower, change a number of it and put the old one back.
- A key is taken already. Search the files for `input.bind(` and `hud.prompt(` first. The screen has one prompt. Coming close is often better than a key, and it works for thumbs too.
- Points without end. A stage, a wave or a goal pays already. If yours has to pay, use `ctx.run.add`, only for something done, with a rest between, and stay inside `scoring`.
- The moment rings by itself, at the start or in `bot`. It has to ring where a player does it.
- `ctx.bot` stands outside `bot(ctx)`. The build is refused. `goTo` walks straight ahead, so put the first one where no wall is between.
- `startRun` or `update` has a `return` before your lines, for a match or a pause. Read the whole function first.
- With others, `update` runs on every screen. Move and hurt only the player of that screen. What all must agree on, one screen decides: read `together`.
- A place for a sound or an effect is a plain `{ x, y, z }`. `at` in `ctx.audio` and `ctx.fx` wants a `THREE.Vector3`.
- A line you put above one that starts with `(` or `[` ends without a semicolon. Then both are read as one.
- You touched saves, matches, scoring or anything about the coin. Leave all of it alone.

## 5. Done when

- `main.js` connects it, and the test shows no error.
- The moment rings when a player does it, and our test player gets there within 15 seconds.
- A second run works like the first: nothing is left over, nothing is there twice.
- It works with keys and with thumbs, or the text of the game says that it does not.
- Look at the picture: one can see what it is, and it fits the game.
