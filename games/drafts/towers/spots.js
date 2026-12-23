import { ROADS } from './map.js'
import { towerOf } from './towers.js'

// How good a place is for a post: metres of road inside its reach. Used by the first hint and the bot.

const sample = (points) => { const out = []; for (let i = 1; i < points.length; i++) { const [ax, az] = points[i - 1], [bx, bz] = points[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.6); for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]) } return out }
const LINES = Object.entries(ROADS).map(([name, points]) => ({ name, line: sample(points) }))
/** Metres of both roads within reach. Road that both armies share counts twice. road: this one counts three times. */
export const cover = (x, z, reach, road) => LINES.reduce((sum, l) => sum + l.line.filter(([a, b]) => a > -22 && Math.hypot(a - x, b - z) < reach).length * (l.name === road ? 1.8 : 0.6), 0)

/** middle and road are for the first lesson: near this x, along this road. */
export function bestCell(g, id, middle = -1, road) {
  const reach = towerOf(id).base.reach, drums = id === 'drum'
  let best = null, top = -1
  for (const c of g.board.cells) {
    if (c.blocked) continue
    const friends = g.posts.list.filter((t) => Math.hypot(t.at.x - c.x, t.at.z - c.z) < (drums ? 5 : 3.2)).length
    const score = drums ? friends * 10 + cover(c.x, c.z, 3) * 0.1 : cover(c.x, c.z, reach, road) - friends * 0.8 - Math.abs(c.x - middle) * (middle === -1 ? 0.35 : 1.2)
    if (score > top) { top = score; best = c }
  }
  return best
}
