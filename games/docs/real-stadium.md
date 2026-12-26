# Realistic stadium: stands full of people, floodlights, wet floor

For a game with a pitch, an arena or a stage at night. Only looks: nothing here is solid, so add your own `ctx.physics.add` for the floor and the walls. Nobody has to be told about it in a match.

```js
import { stands, surface, sweep, wetFloor, THREE } from '@ploot/engine'
let crowd
// setup
ctx.light.set({ mood: 'night', lamps: '#fff3e2', sunHeight: 1.12, sunPower: 5.5, haze: 0.12, post: { exposure: ctx.renderer.quality ? 1.28 : 0.46, contrast: 0.26, saturation: 1.34, bloom: 0.85 } })
ctx.scene.add(new THREE.HemisphereLight('#dfe8f6', '#5a5f68', 0.9))   // what the bright stands throw back
crowd = stands(ctx, { half: [40, 60], corner: 18, rows: 26, colors: ['#c8472b', '#2f6fb5'] })
// when something happens
crowd.cheer(1, 1)      // how much, 0 to 1, and which end more: -1, 0 or 1
crowd.colors('#c8472b', '#c79a2e')
```

`lamps` in `ctx.light.set` makes floodlight of the sun: a colour for the light from above, no sun in the sky, soft shadows straight below everybody. The sky keeps the colours of its mood, and the lamps stay as bright and the air as clear when a rule of the creator brings rain or day. At dusk and with much `haze` everything turns to one grey: take `night` when the floodlight should feel like floodlight.

## stands(ctx, options)

| Option | Meaning |
|---|---|
| `half` | half the width and half the length of the empty place in the middle, in metres |
| `corner` | radius of its round corners |
| `rows`, `from`, `rise`, `depth` | 26 rows, the first one 3 m high, each 0.56 m higher and 0.86 m farther out than the one before |
| `full` | how many seats are taken, 0.93 |
| `colors` | what the fans at -z and at +z wear. The others come as they are |
| `roof` | a ring of roof with floodlights, true |

Thousands of people cost one draw call, because they are drawn by the shader of the stands. They sit, sway, stand up and wave when they cheer, and some hold up a phone. Close to the glass they have heads and shoulders, but no faces: keep the camera three metres away.

`sweep({ half, corner }, [[out, height], ...])` leads a line of points around the same shape: boards, a kerb, a rail. It gives a geometry whose `uv` is in metres.

## wetFloor(ctx, options)

A floor after the rain that mirrors lamps, players and the crowd. It lies at height 0, one per game.

```js
// setup
wetFloor(ctx, {
  geometry: new THREE.PlaneGeometry(80, 120).rotateX(-Math.PI / 2), surface: 'asphalt', wet: 0.55, look: { tint: '#3a3d42' },
  paint: 'float line = smoothstep(.12, .08, abs(abs(at.y) - 58.)); c = mix(c, vec3(.75), line); shiny = mix(1., .6, line);',
  simple: 'if (abs(abs(at.y) - 58.) < .12) c = vec3(.75);',
  seen: 'vec3 around(vec3 at, vec3 ray){ return mix(vec3(.10, .11, .13), vec3(.32, .30, .30), smoothstep(0., .6, ray.y)); }',
})
```

- `paint` is GLSL: `vec2 at` is x and z in metres, change `c` (colour), `shiny` (0 to 1) and `glow` (light of its own). `simple` is the same in two or three cheap lines, for computers without a graphics card.
- `seen` says what is mirrored where drawing everything twice is too much: phones and slower computers. Without it the floor stays dark there.
- `uniforms` and `head` for your own values, as in every shader.
- `wet: 0` is a dry floor without a mirror, for grass and sand, and much cheaper.
- Things that must not be mirrored: `object.userData.noMirror = true`.

Whole arenas with all of it are the templates `carball` (boards with running light, glass, nets that move, smoke at a goal) and `football` (dry grass with lines, goals, boards).
