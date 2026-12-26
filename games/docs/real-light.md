# Realistic light: sky, sun, bounce light, air and camera

One call gives a game the light of a modern shooter: a photographed sky, a sun with soft shadows, light that bounces off walls, haze, sun beams and a camera that adapts like an eye.

```js
import { defineGame, realLight } from '@ploot/engine'
let light
export default defineGame({
  manifest,
  setup(ctx) {
    light = realLight(ctx, { mood: 'overcast' })   // first line of setup
    // now build the level
  },
})
```

You do not add lamps, fog, sky or shadows for daylight. Everything in the scene is lit, also untextured boxes.

## realLight(ctx, options?) → RealLight

| Option | Meaning |
|---|---|
| `mood` | `'overcast'` soft grey day, the safest choice for war games. `'noon'` hard sun. `'dusk'` low orange sun. `'dawn'` mist and pale sun. `'storm'` dark clouds. `'night'` moonlight, needs lamps. Without it, `theme.time` decides. |
| `weather` | `'clear'`, `'rain'`, `'snow'`, `'fog'`, `'embers'`. Rain makes every `surface()` wet, snow settles on it. Both stay out of rooms. |
| `sunTurn`, `sunHeight` | Radians. 0 is +Z. |
| `lamps` | A colour. Floodlights instead of the sun: no disc in the sky, and the same strength when a rule of the creator changes the weather. With `sunHeight` around 1.1, see real-stadium.md. |
| `sunPower` | 1 is the mood's own strength. |
| `haze` | 1 is the mood's own, 0 none, 4 thick. |
| `ground` | Colour of open ground beyond the level. |
| `bounce` | `{ size: 64, height: 14, floor }` in metres, see below. |
| `post` | Camera settings, see below. |

Returned: `light.set(options)` changes anything during play, `light.refresh()` works the bounce light out again, `light.sky`, `light.renderer`.

```js
// The sun goes down over a run: call set only when something really changes, not every frame.
let dark
// in defineGame
startRun(ctx) { dark = false; light.set({ mood: 'dusk', weather: 'clear' }) },
update(dt, ctx) {
  if (!dark && ctx.time.now > 120) { dark = true; light.set({ mood: 'night', weather: 'rain' }) }
},
```

## Bounce light

The level is measured once while it loads. Rooms become darker than streets, a red wall tints the floor beside it, people walking into a doorway get darker. It follows the player through levels wider than 64 m.

```js
// A wall falls: tell the light. Spread over about half a second, no pause.
wall.removeFromParent()
light.refresh()

// Leave something out, for example a car that will drive away.
car.userData.noBounce = true

// Colour for a hand-made shader, which the light cannot read by itself.
material.userData.albedo = new THREE.Color('#8a8378')

// Tall tower: more height, coarser.
realLight(ctx, { mood: 'noon', bounce: { size: 64, height: 30 } })
```

Moving bodies receive bounce light but do not give any.

## Lamps

A normal `THREE.PointLight`. Up to 8 of them inside the lit area also bounce. Give the bulb an emissive material, or the light seems to come from nowhere.

```js
const lamp = new THREE.PointLight('#ffb070', 30, 20, 2)
lamp.position.set(5, 5.4, 6)
const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.2), new THREE.MeshStandardMaterial({ color: '#111', emissive: '#ffb070', emissiveIntensity: 14 }))
bulb.position.copy(lamp.position)
ctx.scene.add(lamp, bulb)
light.refresh()   // only when added after loading
```

## Camera

`light.renderer.post`, also as `post` in the options:

| Setting | Default | |
|---|---|---|
| `exposure` | 1 | Brighter or darker picture |
| `contrast`, `saturation` | 0, 1 | Added to the mood's grade |
| `adapt` | 1 | 0 is a fixed exposure |
| `grain`, `vignette` | .016, .22 | |
| `wound` | 0 | How badly hurt the picture looks, 0 to 1: colour goes, the rim closes in red. A first person player below half his health adds to it by himself |
| `bloom`, `shafts` | .55, 1 | Glow of real highlights, sun beams |
| `ao`, `contact` | .95, .8 | Darkening in corners, thin shadows at feet |
| `blur`, `focus` | 0, 12 | Depth of field, metres to the sharp point |
| `motionBlur` | 0 | Up to 1. Leave it off unless asked |

Aiming down sights blurs the gun by itself, driven by `ctx.player.aim`.

```js
// Cinematic close-up on a man 3 m away
light.set({ post: { blur: 1, focus: 3 } })
// and back
light.set({ post: { blur: 0 } })
```

## Speed

Quality falls by itself on slow machines: level 2 (computers), 1 (phones: smaller probes, sharper shadows from fewer samples, no contact shadows, simpler trees and rubble), 0 (weak: no corner shading, beams or glow, no smooth edges, small shadow maps, plainest models, 80 % of the resolution). Level 0 takes less than half the time of level 2. A settings menu can call `ctx.renderer.setQuality(0 | 1 | 2)`. One sky is 23 to 58 KB, and only the mood in use is loaded.

## Common mistakes

- Calling `realLight` after the first picture or in `startRun`. Call it first in `setup`, change it later with `light.set`.
- Adding your own `AmbientLight`, `HemisphereLight` or `DirectionalLight`. They flatten the picture and light rooms through the roof.
- Bright, pure colours. Real walls are `#6b655a` to `#b0a898`, asphalt `#3c3b39`. White is `#c9c5bc`.
- `MeshBasicMaterial` for things that are not lamps: it glows, and the bounce light treats it as a lamp.
- Forgetting `castShadow` and `receiveShadow` on own meshes. Without a shadow they float.
- Walls thinner than half a metre are fine, but a roof with holes is not dark inside.
- Night without lamps. Place one every 15 m, and let windows glow.
- Raising `exposure` because a room is dark. The eye adapts within a second, and even a room without windows stays readable. Rooms should be darker than the street: that is what makes the window bright. For more light open a window or add a lamp.
- Calling `light.set({ mood })` or `light.refresh()` every frame.
