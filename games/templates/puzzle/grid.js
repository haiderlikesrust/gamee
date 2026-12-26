// The rules of the tray. Nothing here draws or makes a sound: every change comes back as a list
// of events with a time, and stage.js shows them. That also lets bot.js try moves in its head.
//
// A cell is a number from 0 to 63, row by row from the far side. A piece is one of
//   { kind: 'gem', shape: 0 to 5, cut: null | 'row' | 'col' | 'star' }
//   { kind: 'opal' }                 takes every gem of one shape
//   { kind: 'key' }                  has to reach the near side
//   { kind: 'rough', hard: 1 or 2 }  splits when a line is made beside it

export const SIZE = 8, CELLS = SIZE * SIZE
export const rowOf = (i) => i >> 3, colOf = (i) => i & 7, cell = (r, c) => r * SIZE + c
export const inside = (r, c) => r >= 0 && c >= 0 && r < SIZE && c < SIZE
export const beside = (a, b) => Math.abs(rowOf(a) - rowOf(b)) + Math.abs(colOf(a) - colOf(b)) === 1
/** From this wave on new stones land without lining up, so that no chain goes on for ever. */
export const CALM = 7
/** Seconds between a blast hitting one cell and the next. */
const STEP = 0.034

let uid = 1

export class Grid {
  /**
   * o: { shapes, plates, ice, rough, keys, rng, values, columns }
   * plates, ice and rough are lists of 64 numbers. rng.int(a, b) gives whole numbers, both ends included.
   * columns: only in a match, eight dice like rng. Then every column has a supply of its own, and nobody gets other
   * stones than the others because he plays in another order.
   */
  constructor(o) {
    this.rng = o.rng; this.columns = o.columns ?? null; this.shapes = o.shapes; this.values = o.values
    this.plate = o.plates; this.ice = o.ice.map((n, i) => (o.plates[i] ? 0 : n))
    this.keysToCome = o.keys ?? 0
    this.gem = new Array(CELLS).fill(null)
    for (let i = 0; i < CELLS; i++) if (!this.plate[i] && o.rough[i]) this.gem[i] = this.rough(o.rough[i])
    this.exits = Array.from({ length: SIZE }, (_, c) => { for (let r = SIZE - 1; r >= 0; r--) if (!this.plate[cell(r, c)]) return cell(r, c); return -1 })
    do {
      for (let i = 0; i < CELLS; i++) if (!this.plate[i] && this.gem[i]?.kind !== 'rough') this.gem[i] = this.fresh(i)
    } while (this.moves().length < 3)
    for (let k = 0; k < 2 && this.keysToCome > 0; k++) this.placeKey(k ? 5 : 2)
  }

  // ---- Pieces ---------------------------------------------------------------

  /** What a new stone in column c is drawn with. */
  dice(c) { return this.columns ? this.columns[c] : this.rng }
  stone(shape = this.rng.int(0, this.shapes - 1), cut = null) { return { id: uid++, kind: 'gem', shape, cut } }
  rough(hard) { return { id: uid++, kind: 'rough', shape: -1, cut: null, hard } }
  /** A stone that does not finish a line at that cell, for the first fill. */
  fresh(i) {
    const r = rowOf(i), c = colOf(i), same = (a, b) => this.gem[a]?.kind === 'gem' && this.gem[a].shape === this.gem[b]?.shape ? this.gem[a].shape : -1
    const bad = [c > 1 ? same(i - 1, i - 2) : -1, r > 1 ? same(i - 8, i - 16) : -1]
    let s; do s = this.rng.int(0, this.shapes - 1); while (bad.includes(s))
    return this.stone(s)
  }
  placeKey(col) {
    for (let k = 0; k < SIZE; k++) for (let r = 0; r < 3; r++) {
      const i = cell(r, (col + k) % SIZE)
      if (this.gem[i]?.kind !== 'gem') continue
      this.gem[i] = { id: uid++, kind: 'key', shape: -1, cut: null }; this.keysToCome--
      return
    }
  }
  get keys() { return this.gem.filter((p) => p?.kind === 'key').length }
  get frozen() { return this.ice.reduce((n, x) => n + x, 0) }
  get uncut() { return this.gem.filter((p) => p?.kind === 'rough').length }

  // ---- Swaps ----------------------------------------------------------------

  loose(i) { const p = this.gem[i]; return !!p && p.kind !== 'rough' }
  /** Two pieces that work together wherever they are swapped. */
  pair(a, b) {
    const p = this.gem[a], q = this.gem[b]
    if (p.kind === 'opal') return q.kind === 'gem' || q.kind === 'opal'
    if (q.kind === 'opal') return p.kind === 'gem'
    return !!(p.cut && q.cut)
  }
  special(i) { const p = this.gem[i]; return !!p && (p.kind === 'opal' || !!p.cut) }
  lineAt(i) {
    const p = this.gem[i]; if (p?.kind !== 'gem') return false
    const run = (dr, dc) => { let n = 0, r = rowOf(i) + dr, c = colOf(i) + dc; while (inside(r, c) && this.gem[cell(r, c)]?.kind === 'gem' && this.gem[cell(r, c)].shape === p.shape) { n++; r += dr; c += dc } return n }
    return run(0, 1) + run(0, -1) >= 2 || run(1, 0) + run(-1, 0) >= 2
  }
  flip(a, b) { const p = this.gem[a]; this.gem[a] = this.gem[b]; this.gem[b] = p }
  /** True when swapping these two does something. */
  legal(a, b) {
    if (!beside(a, b) || !this.loose(a) || !this.loose(b)) return false
    if (this.pair(a, b)) return true
    this.flip(a, b)
    const ok = this.lineAt(a) || this.lineAt(b)
    this.flip(a, b)
    return ok
  }
  /** Every swap that does something. */
  moves() {
    const out = []
    for (let i = 0; i < CELLS; i++) {
      if (colOf(i) < 7 && this.legal(i, i + 1)) out.push([i, i + 1])
      if (rowOf(i) < 7 && this.legal(i, i + 8)) out.push([i, i + 8])
    }
    return out
  }

  // ---- Lines ----------------------------------------------------------------

  /** Groups of three or more: [{ cells, shape, cut, at }]. cut is what the group turns into. */
  lines(prefer = []) {
    const runs = []
    const scan = (at) => {
      for (let a = 0; a < SIZE; a++) {
        let from = 0
        for (let b = 1; b <= SIZE; b++) {
          const p = this.gem[at(a, from)], q = b < SIZE ? this.gem[at(a, b)] : null
          if (q && p && q.kind === 'gem' && p.kind === 'gem' && q.shape === p.shape) continue
          if (b - from >= 3 && p?.kind === 'gem') runs.push({ shape: p.shape, cells: Array.from({ length: b - from }, (_, k) => at(a, from + k)), dir: at(0, 1) === 1 ? 'row' : 'col' })
          from = b
        }
      }
    }
    scan((a, b) => cell(a, b)); scan((a, b) => cell(b, a))
    const groups = []
    for (const run of runs) {
      const touching = groups.filter((g) => g.shape === run.shape && run.cells.some((i) => g.cells.has(i)))
      const g = { shape: run.shape, cells: new Set(run.cells), runs: [run] }
      for (const t of touching) { t.cells.forEach((i) => g.cells.add(i)); g.runs.push(...t.runs); groups.splice(groups.indexOf(t), 1) }
      groups.push(g)
    }
    return groups.map((g) => {
      const longest = g.runs.reduce((a, b) => (b.cells.length > a.cells.length ? b : a)), cells = [...g.cells]
      const cut = longest.cells.length >= 5 ? 'opal' : g.runs.some((r) => r.dir !== longest.dir) ? 'star' : longest.cells.length === 4 ? longest.dir : null
      const cross = cells.find((i) => g.runs.filter((r) => r.cells.includes(i)).length > 1)
      const at = prefer.find((i) => g.cells.has(i)) ?? cross ?? longest.cells[longest.cells.length >> 1]
      return { shape: g.shape, cells, cut, at }
    })
  }

  // ---- What a wave does -----------------------------------------------------

  /**
   * Clears what is due and returns { events, seconds, points }.
   * o: { swap: [a, b], fire: cells to set off, step (1 for the first wave, 2 for the next),
   *      strike (layers a special stone breaks), power (points for what it takes) }
   * Events in order of time: line, blast, hit, make, ice, split.
   */
  wave(o = {}) {
    const { swap = [], fire: lit = [], step = 1, strike = 1, power = 1 } = o, V = this.values
    const events = [], queue = [], done = new Set()
    let points = 0, last = 0
    const say = (e) => { events.push(e); last = Math.max(last, e.t) }
    const pay = (n) => { points += n; return n }
    const hit = (t, i, by, force = 1) => queue.push({ t, i, by, force })
    const blast = (t, i, type, extra = {}) => {
      const r = rowOf(i), c = colOf(i)
      say({ t, type: 'blast', kind: type, cell: i, strong: strike > 1, ...extra })
      const reach = extra.reach ?? 0
      if (type === 'row') for (let d = -reach; d <= reach; d++) for (let k = 0; k < SIZE; k++) if (inside(r + d, k)) hit(t + 0.03 + Math.abs(k - c) * STEP, cell(r + d, k), 'blast', strike)
      if (type === 'col') for (let d = -reach; d <= reach; d++) for (let k = 0; k < SIZE; k++) if (inside(k, c + d)) hit(t + 0.03 + Math.abs(k - r) * STEP, cell(k, c + d), 'blast', strike)
      if (type === 'star') { const R = reach || 1; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (inside(r + y, c + x)) hit(t + 0.05 + Math.hypot(x, y) * 0.05, cell(r + y, c + x), 'blast', strike) }
    }
    const fire = (t, i, p) => { if (p.kind === 'opal') this.takeAll(t, i, this.commonest(), blast, hit, say); else blast(t, i, p.cut) }

    const [a, b] = swap
    if (a !== undefined && this.gem[a] && this.gem[b] && this.pair(a, b)) this.combine(a, b, { blast, hit, say, done })
    lit.forEach((i, k) => hit(k * 0.07, i, 'blast', strike))
    for (const g of this.lines(swap)) {
      const n = g.cells.length
      say({ t: 0, type: 'line', cells: g.cells, shape: g.shape, points: pay(n * V.gem * (n - 2) * step), at: g.at, step })
      for (const i of g.cells) hit(g.cut ? 0.02 : 0, i, 'line')
      for (const i of g.cells) for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const r = rowOf(i) + dr, c = colOf(i) + dc; if (inside(r, c) && this.gem[cell(r, c)]?.kind === 'rough') hit(0.06, cell(r, c), 'near') }
      if (g.cut) say({ t: 0.1, type: 'make', cell: g.at, cells: g.cells, shape: g.shape, cut: g.cut, points: pay(V[g.cut === 'opal' || g.cut === 'star' ? g.cut : 'line']) })
    }

    const chipped = new Set()
    while (queue.length) {
      let k = 0; for (let n = 1; n < queue.length; n++) if (queue[n].t < queue[k].t) k = n
      const { t, i, by, force } = queue.splice(k, 1)[0], p = this.gem[i]
      if (this.plate[i]) continue
      if (by !== 'near' && this.ice[i] && !chipped.has(i)) {
        const n = Math.min(this.ice[i], force); this.ice[i] -= n; chipped.add(i); say({ t: t + 0.03, type: 'ice', cell: i, layers: n, left: this.ice[i], points: pay(V.ice * n) })
      }
      if (!p || done.has(p.id) || p.kind === 'key') continue
      done.add(p.id)
      if (p.kind === 'rough') {
        p.hard -= force
        if (p.hard > 0) { say({ t, type: 'split', cell: i, piece: p, open: false, points: 0 }); continue }
        const now = this.stone(this.dice(colOf(i)).int(0, this.shapes - 1)); this.gem[i] = now; done.add(now.id)
        say({ t, type: 'split', cell: i, piece: p, now, open: true, points: pay(V.rough) }); continue
      }
      this.gem[i] = null
      say({ t, type: 'hit', cell: i, piece: p, by, points: by === 'blast' ? pay(Math.round(V.blast * power * step)) : 0 })
      if (p.cut || p.kind === 'opal') fire(t + 0.02, i, p)
    }
    for (const e of events) if (e.type === 'make') { e.piece = e.cut === 'opal' ? { id: uid++, kind: 'opal', shape: -1, cut: null } : this.stone(e.shape, e.cut); if (!this.gem[e.cell]) this.gem[e.cell] = e.piece }
    events.sort((x, y) => x.t - y.t)
    return { events, seconds: last, points }
  }

  /** The shape there is most of. */
  commonest() {
    const n = new Array(this.shapes).fill(0)
    for (const p of this.gem) if (p?.kind === 'gem') n[p.shape]++
    return n.indexOf(Math.max(...n))
  }
  /** An opal reaches for every gem of one shape, one after another. */
  takeAll(t, from, shape, blast, hit, say, as = null) {
    const cells = []
    for (let i = 0; i < CELLS; i++) { const p = this.gem[i]; if (p?.kind === 'gem' && p.shape === shape && i !== from) cells.push(i) }
    say({ t, type: 'blast', kind: 'opal', cell: from, cells, shape })
    cells.forEach((i, k) => {
      const at = t + 0.18 + k * 0.045
      if (as) { const p = this.gem[i]; if (!p.cut) { p.cut = as === 'star' ? 'star' : k % 2 ? 'row' : 'col'; say({ t: at, type: 'turn', cell: i, piece: p }) } hit(at + 0.34, i, 'blast', 1) } else hit(at, i, 'blast', 1)
    })
  }
  /** Two special stones swapped with each other. */
  combine(a, b, { blast, hit, say, done }) {
    const p = this.gem[a], q = this.gem[b]
    const use = (...cells) => { for (const i of cells) { const x = this.gem[i]; this.gem[i] = null; done.add(x.id); say({ t: 0, type: 'hit', cell: i, piece: x, by: 'pair', points: 0 }) } }
    if (p.kind === 'opal' && q.kind === 'opal') {
      use(a, b); say({ t: 0, type: 'blast', kind: 'all', cell: a })
      for (let i = 0; i < CELLS; i++) hit(0.12 + Math.hypot(rowOf(i) - rowOf(a), colOf(i) - colOf(a)) * 0.07, i, 'blast', 2)
    } else if (p.kind === 'opal' || q.kind === 'opal') {
      const [o, g] = p.kind === 'opal' ? [a, b] : [b, a], stone = this.gem[g]
      use(o); this.takeAll(0, o, stone.shape, blast, hit, say, stone.cut)
    } else {
      use(a, b)
      const stars = (p.cut === 'star') + (q.cut === 'star')
      if (stars === 2) blast(0, a, 'star', { reach: 2 })
      else { const reach = stars; blast(0, a, 'row', { reach }); blast(0, a, 'col', { reach }) }
    }
  }

  // ---- Falling --------------------------------------------------------------

  /** Lets everything drop and fills up from the far side. calm: new stones do not line up. Returns [{ piece, to, from }], from is a row and may be negative. */
  fall(calm = false) {
    const out = [], news = []
    for (let c = 0; c < SIZE; c++) {
      let w = SIZE - 1, extra = 0
      for (let r = SIZE - 1; r >= 0; r--) {
        const i = cell(r, c), p = this.gem[i]
        if (this.plate[i] || !p) continue
        while (this.plate[cell(w, c)]) w--
        if (w !== r) { this.gem[i] = null; this.gem[cell(w, c)] = p; out.push({ piece: p, to: cell(w, c), from: r }) }
        w--
      }
      for (; w >= 0; w--) {
        const i = cell(w, c); if (this.plate[i]) continue
        const rng = this.dice(c), key = this.keysToCome > 0 && this.keys < 2 && rng.int(0, 5) === 0
        if (key) this.keysToCome--
        this.gem[i] = key ? { id: uid++, kind: 'key', shape: -1, cut: null } : this.stone(rng.int(0, this.shapes - 1))
        news.push({ to: i, from: -1 - extra++, fresh: true })
      }
    }
    for (const n of news) {
      if (calm) for (let k = 0; k < 9 && this.gem[n.to].kind === 'gem' && this.lineAt(n.to); k++) this.gem[n.to] = this.stone(this.dice(colOf(n.to)).int(0, this.shapes - 1))
      out.push({ ...n, piece: this.gem[n.to] })
    }
    return out
  }
  /** Takes keys that have arrived off the tray. */
  deliver() {
    const out = []
    for (const i of this.exits) if (i >= 0 && this.gem[i]?.kind === 'key') { out.push({ cell: i, piece: this.gem[i] }); this.gem[i] = null }
    return out
  }

  /** Deals the plain gems again until there is a move and nothing lines up. Returns the cells that changed place. */
  shuffle() {
    const at = [], pool = []
    for (let i = 0; i < CELLS; i++) if (this.gem[i]?.kind === 'gem' && !this.gem[i].cut) { at.push(i); pool.push(this.gem[i]) }
    for (let tries = 0; tries < 400; tries++) {
      for (let k = pool.length - 1; k > 0; k--) { const j = this.rng.int(0, k); [pool[k], pool[j]] = [pool[j], pool[k]] }
      // The same stones may have no answer, so after a while some of them become others.
      if (tries > 60) pool[this.rng.int(0, pool.length - 1)].shape = this.rng.int(0, this.shapes - 1)
      at.forEach((i, k) => { this.gem[i] = pool[k] })
      if (!this.lines().length && this.moves().length) break
    }
    return at
  }

  // ---- Thinking ahead -------------------------------------------------------

  /** A copy to try things on. */
  copy() {
    const g = Object.create(Grid.prototype)
    Object.assign(g, this, { columns: null, ice: [...this.ice], gem: this.gem.map((p) => (p ? { ...p } : null)), rng: { int: (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1)) } })
    return g
  }
}
