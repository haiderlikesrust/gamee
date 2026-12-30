import { coastData, roadCourse } from '@ploot/engine'
import { LIVERIES } from './bikes.js'

// Our server plays every race again to see that its points are true. Nobody looks then (ctx.unseen), so there is only what the race
// itself needs: the road with its heights, and the names of the bikes. Loading the coast to look at would take longer than the race.
// Everything in here has the same shape as in scene.js, bikes.js, camera.js, effects.js, sound.js and lights.js, as far as main.js uses it.

const none = () => {}

export async function unseen() {
  const course = roadCourse(await coastData(), 0), own = { own: true, title: '', paint: '#ffcf4a' }, pool = [own], rivals = new Map()
  const rival = (n) => { let c = rivals.get(n); if (!c) { const l = LIVERIES[n % LIVERIES.length]; c = { own: false, title: l.title, paint: l.paint ?? '#fff' }; rivals.set(n, c); pool.push(c) } return c }
  const bikes = { pool, on: [], ready(seats) { for (const n of seats) rival(n) }, dress(list) { bikes.on = list.map(({ craft, me, n }) => Object.assign(me ? own : rival(n), { craft })); return bikes.on }, step: none, show: none, seen: none }
  return {
    scene: { course, mirror: { boxes: none }, frame: none, reflect: none }, bikes,
    camera: { view: 0, back: false, honour: null, follow: none, cut: none, hit: none, frame: none },
    effects: { begin: none, knock: none }, sound: { begin: none, stop: none, frame: none, step: none, lamp: none, knock: none, fall: none }, arch: { set: none },
  }
}
