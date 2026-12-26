# Realistic footballers: shirts, kicks, dives, cheering

People in jersey, shorts, socks and boots. They run like every real body, with feet that stay where they step, and on top of it they kick with the boot at the ball, head it, slide, fall, dive, catch and cheer. For any sport with a shirt and a number.

```js
import { footballer, prepareBodies } from '@ploot/engine'
const one = footballer({ kit: { shirt: '#c8202f', trim: '#ffffff', pattern: 'stripes' }, number: 9, seed: 4 })
prepareBodies(ctx, [one])                       // in setup, with one of every kind
one.perform('shot', { ball: ball.position, hit: 0.16, power: 0.8 })
```

## footballer(options)

| Option | Meaning |
|---|---|
| `kit` | `shirt`, `trim` (second colour), `shorts`, `socks`, `pattern`: `plain`, `stripes`, `hoops`, `sash`, `halves`. `digits` for the number, `badge` for a square picture on the chest, for example `ctx.signs?.picture('logo')` |
| `number` | on the back, 0 to 99 |
| `keeper` | long sleeves and gloves |
| `boots`, `face` (0 to 7), `height`, `seed` | same seed, same person |

It goes wherever a body goes: `ctx.thirdPerson({ body })`, `ctx.mobs.add({ body })`, `ctx.add(body, { at })`. For figures of your own: `ctx.scene.add(one.object)`, then every update `one.object.position.set(x, 0, z)`, `one.object.rotation.y = yaw`, `one.grounded = true`, `one.move(vx, vz)`, `one.update(dt)`. `one.wear(kit, number)` and `one.boots(color)` change him later. Ten of them cost about ten draw calls.

## perform(name, options)

Returns how many seconds it takes. `ball` is where the ball is: boot, head or gloves go for it until `hit` seconds have passed. **Kick the ball at that moment, not when the button is pressed**, or the picture is wrong.

| Names | What it is |
|---|---|
| `pass`, `shot`, `chip`, `volley`, `header` | kicks. `power` 0 to 1 |
| `touch`, `trap` | the small touch while running, and stopping a ball |
| `tackle`, `slide` | a foot between ball and man, a slide on the side |
| `trip`, `knock` | falls over a leg, is pushed over |
| `dive`, `catch`, `throw`, `roll` | for keepers. `side` 1 is his left, `high` how high the ball is in metres |
| `wide`, `fists`, `sky`, `knees`, `point` | cheers |
| `sad`, `plead` | the other side |

`one.motion.ready = 1` bends his knees and lifts his hands, for a keeper who waits. `one.motion.holding = true` carries a ball in both hands. `one.motion.rest()` ends a move.

## A whole small game: penalties

```js game
import { clamp, defineGame, footballer, prepareBodies, stands, THREE, wetFloor } from '@ploot/engine'
import manifest from './manifest.json'

const SPOT = [0, 0.11, 0], LINE = 11, START = [-0.4, 0, -2.6]
let me, keeper, ball, crowd, aim, shot, tries, goals

export default defineGame({
  manifest,
  view: { from: [2.6, 1.7, -4.4], look: [0, 1.1, 6] },
  setup(ctx) {
    const { theme } = ctx
    ctx.light.set({ mood: 'dusk', lamps: '#fff3e2', sunHeight: 1.12, sunPower: 1.7, haze: 0.3 })
    wetFloor(ctx, { geometry: new THREE.PlaneGeometry(60, 80).rotateX(-Math.PI / 2), surface: 'grass', wet: 0, look: { tint: '#3d5f2c' } })
    crowd = stands(ctx, { half: [24, 34], corner: 10, colors: [theme.primary, theme.secondary] })
    for (const [x, y, w, h] of [[-3.7, 1.22, 0.12, 2.44], [3.7, 1.22, 0.12, 2.44], [0, 2.5, 7.52, 0.12]]) ctx.world.box({ size: [w, h, 0.12], at: [x, y, LINE], color: '#f0f0ee' })
    ball = ctx.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.5 })), { at: SPOT })
    me = footballer({ kit: { shirt: theme.primary, trim: '#ffffff', badge: ctx.signs?.picture('logo') }, number: 9, seed: 4 })
    keeper = footballer({ kit: { shirt: '#d7e021', trim: '#14171d' }, number: 1, keeper: true, seed: 7 })
    for (const b of [me, keeper]) ctx.scene.add(b.object)
    prepareBodies(ctx, [me, keeper]); ready()
    ctx.input.bind('shoot', { keys: ['Space', 'Mouse0'], touch: 'Shoot', big: true })
  },
  startRun(ctx) { tries = 5; goals = 0; aim = 0; ready(); ctx.camera.position.set(0.6, 2.1, -6.4); ctx.camera.lookAt(0, 1.1, LINE) },
  update(dt, ctx) {
    const { hud, input, run } = ctx
    aim = clamp(aim - input.move.x * dt * 1.6, -1, 1)
    if (!shot && tries > 0 && input.pressed('shoot')) shot = { t: 0, x: aim * 3.2, y: ctx.rng.range(0.3, 1.9), dive: ctx.rng.pick([-1, 0, 1]) }
    if (shot) kick(dt, ctx)
    const run_ = shot && shot.t < 0.55 ? 4.4 : 0
    me.object.position.z += run_ * dt; pose(me, dt, 0, run_); pose(keeper, dt, 0, 0)
    hud.score('Goals', goals); hud.score('Left', tries); hud.meter('aim', 'Aim', (aim + 1) / 2)
    if (!shot && tries <= 0) run.end({ title: `${goals} of 5` })
  },
  idle(dt) { if (me) { pose(me, dt, 0, 0); pose(keeper, dt, 0, 0) } },
  bot(ctx) { ctx.bot.move(Math.sin(ctx.time.now * 3), 0); if (!shot) ctx.bot.press('shoot') },
})

function pose(body, dt, vx, vz) { body.grounded = true; body.move(vx, vz); body.update(dt) }
function ready() {
  shot = null; ball?.position.set(...SPOT); if (!me) return
  me.object.position.set(...START); keeper.object.position.set(0, 0, LINE - 0.3); keeper.object.rotation.y = Math.PI; keeper.motion.ready = 1
}
/** The run-up, the boot at the ball after 0.55 seconds, the dive, and what came of it. */
function kick(dt, ctx) {
  const was = shot.t; shot.t += dt
  if (was < 0.4 && shot.t >= 0.4) me.perform('shot', { ball: ball.position, hit: 0.15, power: 1 })
  if (was < 0.55 && shot.t >= 0.55) { ctx.audio.play('impact'); if (shot.dive) keeper.perform('dive', { side: -shot.dive, high: shot.y, hit: 0.35 }) }
  const k = clamp((shot.t - 0.55) / 0.5)
  if (k > 0) ball.position.set(shot.x * k, SPOT[1] + (shot.y - SPOT[1]) * k, LINE * k)
  if (was < 1.05 && shot.t >= 1.05) {
    // He covers a third of the goal, the side he has flown to.
    shot.saved = Math.abs(shot.x - shot.dive * 2.1) < 1.1
    if (!shot.saved) { goals++; ctx.run.add(100); ctx.moment('goal'); me.perform('sky'); crowd.cheer(1, 0) } else me.perform('sad')
  }
  if (shot.t > 2.8) { tries--; ready() }
}
```

A whole match with ten of them, computers that play and people who play against each other is the `football` template. Its ball is the shared one of the guide ball.

## Mistakes

1. The ball flies before the boot is there. Plan the kick, and send the ball `hit` seconds later.
2. A game that asks a body where its foot is. Bodies are pictures: decide with numbers of your own, or a run played again comes out different.
3. Real clubs, players or badges. Invent names, and put the coin on the chest.
