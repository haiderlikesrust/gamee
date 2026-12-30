import { airCourse, coastData } from '@ploot/engine'
import { LIVERIES } from './planes.js'

// Our server plays every race again to see that its points are true. Nobody looks then (ctx.unseen), so there is only what the race
// itself needs: the course with the heights of the land, and the names of the planes.
// Everything in here has the same shape as in scene.js, planes.js, camera.js, effects.js, sound.js and pylons.js, as far as main.js uses it.

const none = () => {}

export async function unseen(_ctx) {
  const course = airCourse(await coastData(), 0), own = { own: true, title: '', paint: '#ffcf4a' }, pool = [own], rivals = new Map()
  const rival = (n) => { let c = rivals.get(n); if (!c) { const l = LIVERIES[n % LIVERIES.length]; c = { own: false, title: l.title ?? '', paint: l.paint ?? '#fff' }; rivals.set(n, c); pool.push(c) } return c }
  const planes = { pool, on: [], ready(seats) { for (const n of seats) rival(n) }, dress(list) { planes.on = list.map(({ craft, me, n }) => Object.assign(me ? own : rival(n), { craft })); return planes.on }, frame: none }
  return {
    scene: { course, air: { now: 0 }, mirror: { boxes: none }, fill: none, frame: none, reflect: none }, planes,
    camera: { view: 0, back: false, honour: null, follow: none, cut: none, hit: none, frame: none }, pylons: { frame: none, hit: none },
    effects: { begin: none, step: none, frame: none, knock: none, cut: none }, sound: { begin: none, stop: none, frame: none, lamp: none, knock: none, miss: none, pole: none },
  }
}
