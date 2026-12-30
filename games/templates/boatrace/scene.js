import { boatCourse, cliffs, corridor, loadCoast, mirror, plantsEnd, roadCourse, roadside, THREE, tunnelMouths, WakeField, water } from '@ploot/engine'
import { createSea, WIND } from './sea.js'

// The coast in the evening, seen from the water: sea, rock, the road up there, plants. What one sees from the start is built first.

const V = new THREE.Vector3()
/** Metres up to which bushes and trees are drawn, by quality of the picture. */
const DOTS = [420, 1000, Infinity]
let tick = 0
/** The evening. main.js gives it to the engine, which lights everything with it from the start. */
export const LIGHT = { mood: 'dusk', sunHeight: 0.21, sunTurn: -2.06, sunPower: 0.6, air: { density: 0.0003, high: 600 }, guns: false }
/** Rock and roadside by metres of the road above the sea. */
export const ROCK = [360, 1760], SIDE = [440, 1620]
const MORE = [[1745, 2900], [5250, 6340], [15, 425]]

/** say(text, share) shows the progress and lets the page draw it. */
export async function createScene(ctx, say) {
  const { renderer, camera } = ctx, post = renderer.post
  const m = mirror(ctx), early = roadCourse()
  const land = await loadCoast(ctx, { parts: 'boat', mouths: tunnelMouths((s) => { const p = early.point(s, 0, V); return { x: p.x, y: p.y, z: p.z, yaw: early.heading(s) } }) })
  const course = boatCourse(land.data, 0), above = roadCourse(land.data, 0), up = { i: -1 }, sea = createSea(course, ctx.num('waves'))
  camera.near = 0.4; camera.far = 10000; camera.updateProjectionMatrix()
  await say('Building the coast road', 0.16)
  land.bakeSun(ctx.sky.sunDirection); const road = corridor(ctx, above, land, m); m.sea(0)
  await say('Raising the cliffs', 0.24)
  const rock = cliffs(ctx, above, land, m, { from: ROCK[0], to: ROCK[1], close: false })
  await say('Planting the hills', 0.38)
  const side = [roadside(ctx, above, land, m, { from: SIDE[0], to: SIDE[1], rock })]
  for (const [from, to] of MORE) { await say('Planting the hills', 0.43); side.push(roadside(ctx, above, land, m, { from, to, rock: null, carpet: false })) }
  post.edges = true; renderer.resize(); post.glint = 24; post.grain = 0.012; post.vignette = 0.1; renderer.shadow.reach = [10, 40, 180]

  // Bushes far away are one mesh for each piece of land. Weak machines leave out those that are only dots.
  const dots = []; ctx.scene.traverse((o) => { if (o.name === 'far plants') dots.push(o) })
  const thin = () => { const most = DOTS[Math.max(0, Math.min(2, Math.round(renderer.quality)))]; for (const d of dots) d.visible = !d.boundingSphere || d.boundingSphere.center.distanceTo(camera.position) - d.boundingSphere.radius < Math.min(most, plantsEnd(d, renderer.quality)) }

  const low = land.sun.image, N = low.width
  const scene = {
    land, course, road, rock, side, mirror: m, sea, /** What the hulls leave behind, and the drawn water. */ wake: new WakeField(ctx, 8), water: null,
    /** Seconds of the sea in this picture: between two steps, like the boats. */ time: 0,
    /** The water comes last: it has to know the hulls that swim in it, at most eight. */
    fill(hulls) { scene.water = water(ctx, { clearAir: true, terrain: land.terrain, kind: 'sea', level: 0, reach: 9000, wind: WIND, open: true, deep: '#0c262c', shallow: '#2f4d48', surf: rock.surf, hulls: hulls.slice(0, 8), clock: () => scene.time, wake: scene.wake }); scene.water.object.name = 'water'; scene.water.waves = sea.waves },
    /** 1 in the sun, 0 behind a mountain: from the same map as the light on the land. */
    sunny(x, y, z) { const i = Math.round((x + 1536) / 3), j = Math.round((z + 1536) / 3); return i < 0 || j < 0 || i >= N || j >= N ? 1 : Math.min(1, Math.max(0, (y - low.data[j * N + i] + 0.6) / 1.2)) },
    /** Once a picture. at: the boat it is about, ago: seconds since the last step that the picture shows. */
    frame(at, ago = 0) { scene.time = sea.now - ago; above.at(at.x, at.z, up); road.update(up.s); rock.update(up.s); for (const p of side) p.update(); if (++tick % 10 === 1) thin() },
    /** The mirror in the own boat. */
    reflect(at, yaw) { m.follow(V.set(at.x, at.y + 1.35, at.z), 1, yaw, 0) },
  }
  return scene
}
