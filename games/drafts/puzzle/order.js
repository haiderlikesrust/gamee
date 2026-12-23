import { cell, CELLS, colOf, inside, rowOf, SIZE } from './grid.js'

// The order for one tray: what has to be done, how much of it is done, and how much a swap would
// help. The card shows it, the round asks it whether the tray is finished, the hint and the bot ask what helps.

/** Names in the order of the shapes. */
export const GEMS = ['sapphire', 'emerald', 'citrine', 'ruby', 'diamond', 'amethyst']

export class Order {
  constructor(tray, grid) {
    const g = tray.goal
    this.lines = []
    for (const [name, need] of Object.entries(g.gems ?? {})) this.lines.push({ kind: 'gems', shape: GEMS.indexOf(name), need, have: 0 })
    if (g.ice) this.lines.push({ kind: 'ice', need: grid.frozen, have: 0 })
    if (g.rough) this.lines.push({ kind: 'rough', need: grid.uncut, have: 0 })
    if (g.keys) this.lines.push({ kind: 'keys', need: g.keys, have: 0 })
    if (g.score) this.lines.push({ kind: 'score', need: g.score, have: 0 })
  }
  line(kind, shape) { return this.lines.find((l) => l.kind === kind && (shape === undefined || l.shape === shape)) }
  add(kind, n, shape) { const l = this.line(kind, shape); if (!l || l.have >= l.need) return null; l.have = Math.min(l.need, l.have + n); return l }
  /** Counts one event of a wave. Returns the line it moved, if any. */
  one(e) {
    if (e.type === 'hit' && e.piece.kind === 'gem') return this.add('gems', 1, e.piece.shape)
    if (e.type === 'ice') return this.add('ice', e.layers)
    if (e.type === 'split' && e.open) return this.add('rough', 1)
    return null
  }
  count(events) { for (const e of events) this.one(e) }
  keys(n) { return this.add('keys', n) }
  /** True when everything is done. points are those of this tray. */
  done(points) { this.score(points); return this.lines.every((l) => l.have >= l.need) }
  score(points) { const s = this.line('score'); if (s) s.have = Math.min(s.need, points) }
  open(kind, shape) { const l = this.line(kind, shape); return !!l && l.have < l.need }

  /** How much a swap helps, found by trying its first wave on a copy of the tray. */
  worth(grid, [a, b]) {
    const g = grid.copy(), keys = this.open('keys') ? g.gem.flatMap((p, i) => (p?.kind === 'key' ? [i] : [])) : []
    g.flip(a, b)
    const { events } = g.wave({ swap: [a, b] })
    let sum = 0
    const gone = new Set()
    for (const e of events) {
      if (e.type === 'hit') { gone.add(e.cell); sum += 1 + (e.piece.kind === 'gem' && this.open('gems', e.piece.shape) ? 4 : 0) }
      if (e.type === 'ice') sum += this.open('ice') ? 7 : 0
      if (e.type === 'split') sum += this.open('rough') ? 9 : 2
      if (e.type === 'make') sum += e.cut === 'opal' ? 16 : e.cut === 'star' ? 10 : 7
      if (e.type === 'blast') sum += 2
    }
    // A key moves down by as many stones as go from under it, and a swap can move it to another column.
    for (const k of keys) {
      const at = k === a ? b : k === b ? a : k
      let down = rowOf(at) - rowOf(k)
      for (let r = rowOf(at) + 1; r < SIZE; r++) if (inside(r, colOf(at)) && gone.has(cell(r, colOf(at)))) down++
      sum += down * 8
    }
    // Low lines shift more of the tray, so they are worth a little more.
    return sum + (Math.max(a, b) / CELLS) * 0.9
  }
}
