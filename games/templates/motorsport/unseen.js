import { coastData, roadCourse } from '@ploot/engine'
import { LIVERIES } from './cars.js'

// Our server plays every race again to see that its points are true. Nobody looks then (ctx.unseen), so there is only what the race
// itself needs: the road with its heights, and the names of the cars. Loading the coast to look at would take longer than the race.
// Everything in here has the same shape as in scene.js, cars.js, camera.js, effects.js, sound.js and lights.js, as far as main.js uses it.

const none = () => {}

export async function unseen() {
  const course = roadCourse(await coastData(), 0), own = { own: true, title: '', paint: '#ffcf4a' }, pool = [own], rivals = new Map()
  const rival = (n) => { let c = rivals.get(n); if (!c) { const l = LIVERIES[n % LIVERIES.length]; c = { own: false, title: l.title, paint: l.paint ?? '#fff' }; rivals.set(n, c); pool.push(c) } return c }
  const cars = { pool, on: [], ready(seats) { for (const n of seats) rival(n) }, dress(list) { cars.on = list.map(({ craft, me, n }) => Object.assign(me ? own : rival(n), { craft })); return cars.on }, frame: none }
  return {
    scene: { course, mirror: { boxes: none }, frame: none, reflect: none }, cars,
    camera: { view: 0, back: false, honour: null, follow: none, cut: none, hit: none, frame: none },
    effects: { begin: none, frame: none, shift: none, knock: none, cut: none }, sound: { begin: none, stop: none, frame: none, shift: none, lamp: none, knock: none, pop: none }, arch: { set: none },
  }
}
