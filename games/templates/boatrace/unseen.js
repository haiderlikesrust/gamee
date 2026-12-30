import { boatCourse, coastData } from '@ploot/engine'
import { LIVERIES } from './boats.js'
import { createSea } from './sea.js'

// Our server plays every race again to see that its points are true. Nobody looks then (ctx.unseen), so there is only what the race
// itself needs: the course, the depths and the waves of the sea, and the names of the boats.
// Everything in here has the same shape as in scene.js, boats.js, camera.js, effects.js, sound.js, buoys.js and lights.js, as far as main.js uses it.

const none = () => {}

export async function unseen(ctx) {
  const course = boatCourse(await coastData(), 0), own = { own: true, title: '', paint: '#ffcf4a' }, pool = [own], rivals = new Map()
  const rival = (n) => { let c = rivals.get(n); if (!c) { const l = LIVERIES[n % LIVERIES.length]; c = { own: false, title: l.title ?? '', paint: l.paint ?? '#fff' }; rivals.set(n, c); pool.push(c) } return c }
  const boats = { pool, on: [], ready(seats) { for (const n of seats) rival(n) }, dress(list) { boats.on = list.map(({ craft, me, n }) => Object.assign(me ? own : rival(n), { craft })); return boats.on }, frame: none }
  return {
    scene: { course, sea: createSea(course, ctx.num('waves')), mirror: { boxes: none }, fill: none, frame: none, reflect: none }, boats,
    camera: { view: 0, back: false, honour: null, follow: none, cut: none, hit: none, frame: none }, buoys: { frame: none },
    effects: { begin: none, step: none, frame: none, knock: none, cut: none }, sound: { begin: none, stop: none, frame: none, lamp: none, knock: none, miss: none }, arch: { set: none },
  }
}
