import { cell, CELLS, colOf, inside, rowOf, SIZE } from './grid.js'

// The order for one tray: what has to be done, how much of it is done, and how much a swap would
// help. The card shows it, the round asks it whether the tray is finished, the hint and the bot ask what helps.

/** Names in the order of the shapes. */
export const GEMS = ['sapphire', 'emerald', 'citrine', 'ruby', 'diamond', 'amethyst']
/** What the slips call one and many of everything else that can be asked for. */
const WORDS = { ice: ['piece of ice', 'pieces of ice'], rough: ['rough stone', 'rough stones'], keys: ['key', 'keys'], score: ['point', 'points'] }
const many = (word) => (word.endsWith('y') ? `${word.slice(0, -1)}ies` : `${word}s`)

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
  /** A line is { kind, shape, need, have }. last is how much the last count added, flying what is still on its way to the card. */
  line(kind, shape) { return this.lines.find((l) => l.kind === kind && (shape === undefined || l.shape === shape)) }
  add(kind, n, shape) { const l = this.line(kind, shape); if (!l || l.have >= l.need) return null; const had = l.have; l.have = Math.min(l.need, had + n); l.last = l.have - had; return l }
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
  /** What is still to do, in words: "2 rubies and 1 key". */
  missing() {
    const say = (n, [one, more]) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`, open = this.lines.filter((l) => l.have < l.need), left = (l) => l.need - l.have
    // Six kinds of stone in one sentence are too many to read.
    if (open.length > 3) return say(open.reduce((n, l) => n + left(l), 0), ['stone', 'stones'])
    const list = open.map((l) => say(left(l), l.kind === 'gems' ? [GEMS[l.shape], many(GEMS[l.shape])] : WORDS[l.kind] ?? [l.kind, l.kind]))
    return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] ?? 'nothing'
  }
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
