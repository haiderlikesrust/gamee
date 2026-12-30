import { airCourse, cliffs, corridor, loadCoast, mirror, plantsEnd, roadCourse, roadside, THREE, tunnelMouths, water } from '@ploot/engine'

// The coast in the evening, seen from the air: land, rock, the whole road with everything beside it, and the sea out to the horizon.

const V = new THREE.Vector3()
/** Where the wind blows to, as an angle. */ const WIND = 1.1
/** Metres up to which bushes and trees are drawn, by quality of the picture. */
const DOTS = [420, 1100, Infinity]
let tick = 0
/** The evening. main.js gives it to the engine, which lights everything with it from the start. */
export const LIGHT = { mood: 'dusk', sunHeight: 0.21, sunTurn: -2.06, sunPower: 0.6, air: { density: 0.00026, high: 600 }, guns: false }
/** Built rock and roadside by metres of the road above the sea, and the rest of the road, that has only plants. */
const ROCK = [360, 1760], SIDE = [440, 1620], MORE = [[1745, 2900], [2900, 4100], [4100, 5250], [5250, 6340], [15, 425]]

/** say(text, share) shows the progress and lets the page draw it. */
export async function createScene(ctx, say) {
  const { renderer, camera } = ctx, post = renderer.post
  const m = mirror(ctx), early = roadCourse()
  const land = await loadCoast(ctx, { parts: 'air', mouths: tunnelMouths((s) => { const p = early.point(s, 0, V); return { x: p.x, y: p.y, z: p.z, yaw: early.heading(s) } }) })
  const course = airCourse(land.data, 0), above = roadCourse(land.data, 0), up = { i: -1 }
  camera.near = 0.4; camera.far = 12000; camera.updateProjectionMatrix()
  await say('Building the coast road', 0.16)
  land.bakeSun(ctx.sky.sunDirection); const road = corridor(ctx, above, land, m); m.sea(0)
  await say('Raising the cliffs', 0.24)
  const rock = cliffs(ctx, above, land, m, { from: ROCK[0], to: ROCK[1], close: false })
  await say('Planting the hills', 0.36)
  const side = [roadside(ctx, above, land, m, { from: SIDE[0], to: SIDE[1], rock })]; let share = 0.38
  for (const [from, to] of MORE) { await say('Planting the hills', (share += 0.015)); side.push(roadside(ctx, above, land, m, { from, to, rock: null, carpet: false })) }
  post.edges = true; renderer.resize(); post.glint = 24; post.grain = 0.012; post.vignette = 0.1; renderer.shadow.reach = [16, 70, 320]

  // Bushes far away are one mesh for each piece of land. Weak machines leave out those that are only dots.
  const dots = []; ctx.scene.traverse((o) => { if (o.name === 'far plants') dots.push(o) })
  const thin = () => { const most = DOTS[Math.max(0, Math.min(2, Math.round(renderer.quality)))]; for (const d of dots) d.visible = !d.boundingSphere || d.boundingSphere.center.distanceTo(camera.position) - d.boundingSphere.radius < Math.min(most, plantsEnd(d, renderer.quality)) }

  const scene = {
    land, course, road, rock, side, mirror: m, water: null, /** Clock of the air and the sea, the same for everybody. */ air: { now: 0 },
    /** Seconds of this picture: between two steps, like the planes. */ time: 0,
    fill() { scene.water = water(ctx, { clearAir: true, terrain: land.terrain, kind: 'sea', level: 0, reach: 11000, wind: WIND, open: true, deep: '#0c262c', shallow: '#2f4d48', surf: rock.surf, clock: () => scene.time }); scene.water.object.name = 'water' },
    /** Once a picture. at: the plane it is about, ago: seconds since the last step that the picture shows. */
    frame(at, ago = 0) { scene.time = scene.air.now - ago; above.at(at.x, at.z, up); road.update(up.s); rock.update(up.s); for (const p of side) p.update(); if (++tick % 10 === 1) thin() },
    /** The mirror in the own plane. */
    reflect(at, yaw) { m.follow(V.set(at.x, at.y, at.z), 1, yaw, 0) },
  }
  return scene
}
