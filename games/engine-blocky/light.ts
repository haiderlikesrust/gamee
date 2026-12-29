import type { Blocks } from './blocks'

// Light of the world, one byte per cell: high half daylight from the sky, low half
// light of torches and lamps, both 0 to 15. 255 marks a block that stops light. The
// same bytes go to the graphics card, so a change of light never rebuilds a shape.

const WALL = 255

class Queue {
  a = new Int32Array(1 << 14); n = 0; at = 0
  push(v: number) { if (this.n === this.a.length) { const b = new Int32Array(this.n * 2); b.set(this.a); this.a = b } this.a[this.n++] = v }
  clear() { this.n = this.at = 0 }
}

export class Light {
  readonly data: Uint8Array
  /** Cells whose light changed since the last upload, a box for every 32 by 32 columns, so two torches far apart do not send all the land between them: x0, y0, z0, x1, y1, z1, both ends included. Empty when x1 is below x0. */
  readonly boxes: Int16Array
  private across: number
  private wall = new Uint8Array(256); private cost = new Uint8Array(256); private glow = new Uint8Array(256)
  private add = new Queue(); private cut = new Queue()
  constructor(private w: number, private h: number, private d: number, private cells: Uint8Array, blocks: Blocks) {
    this.data = new Uint8Array(w * h * d); this.across = Math.ceil(w / 32); this.boxes = new Int16Array(this.across * Math.ceil(d / 32) * 6); this.clean()
    this.cost.fill(1)
    for (const b of blocks.list) if (b) { this.wall[b.id] = b.opaque ? 1 : 0; this.cost[b.id] = b.cost; this.glow[b.id] = b.opaque ? b.light : Math.min(14, b.light) }
  }

  /** Light of the whole world from nothing. */
  fill() {
    const { w, h, d, data, cells, wall, glow, add } = this, step = w * d, low = new Int16Array(step)
    for (let i = 0; i < data.length; i++) { const c = cells[i]!; data[i] = wall[c] ? WALL : glow[c]! }
    for (let c = 0; c < step; c++) { let y = h - 1; for (let i = y * step + c; y >= 0 && data[i] !== WALL && this.cost[cells[i]!] === 1; y--, i -= step) data[i]! |= 240; low[c] = y + 1 }
    add.clear()
    // Only cells beside something darker can hand light on.
    for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
      const c = z * w + x, l = low[c]!
      let top = l
      if (x > 0) top = Math.max(top, low[c - 1]! - 1); if (x < w - 1) top = Math.max(top, low[c + 1]! - 1); if (z > 0) top = Math.max(top, low[c - w]! - 1); if (z < d - 1) top = Math.max(top, low[c + w]! - 1)
      for (let y = l; y <= top && y < h; y++) add.push(y * step + c)
      // Leaves or water at the very top of the world still get light from above.
      if (l === h && data[(h - 1) * step + c] !== WALL) { data[(h - 1) * step + c]! |= 208; add.push((h - 1) * step + c) }
    }
    this.spreadSky()
    for (let i = 0; i < data.length; i++) if (glow[cells[i]!]) add.push(i)
    this.spreadGlow()
    for (let z = 0; z < d; z += 32) for (let x = 0; x < w; x += 32) { this.mark(z * w + x); this.mark(((h - 1) * d + Math.min(d - 1, z + 31)) * w + Math.min(w - 1, x + 31)) }
  }

  /** Follows changed cells. at holds their numbers, was the block numbers from before. */
  update(at: readonly number[], was: readonly number[]) {
    const { w, h, d, data, cells, wall, glow, cost, add, cut } = this, step = w * d, n = at.length
    // Sky: take back what the old cell let through, then let the rest flow in again.
    add.clear(); cut.clear()
    for (let k = 0; k < n; k++) {
      const i = at[k]!, v = data[i]!, now = cells[i]!, shut = wall[now]!, l = v === WALL ? 0 : v >> 4
      if (v !== WALL && !shut && cost[now] === cost[was[k]!]) { add.push(i); continue }
      this.mark(i); data[i] = shut ? WALL : v === WALL ? 0 : v & 15
      if (l) { cut.push(i); cut.push(l) }
    }
    while (cut.at < cut.n) {
      const i = cut.a[cut.at++]!, l = cut.a[cut.at++]!, x = i % w, z = ((i / w) | 0) % d, y = (i / step) | 0
      for (let s = 0; s < 6; s++) {
        const j = s === 0 ? (x > 0 ? i - 1 : -1) : s === 1 ? (x < w - 1 ? i + 1 : -1) : s === 2 ? (z > 0 ? i - w : -1) : s === 3 ? (z < d - 1 ? i + w : -1) : s === 4 ? (y > 0 ? i - step : -1) : y < h - 1 ? i + step : -1
        if (j < 0) continue
        const v = data[j]!, m = v >> 4
        if (v === WALL || !m) continue
        if (m < l || (s === 4 && l === 15 && m === 15)) { data[j] = v & 15; this.mark(j); cut.push(j); cut.push(m) } else add.push(j)
      }
    }
    for (let k = 0; k < n; k++) {
      const i = at[k]!, x = i % w, z = ((i / w) | 0) % d, y = (i / step) | 0
      if (data[i] === WALL) continue
      if (y === h - 1) { data[i]! |= 240; add.push(i) } else if (data[i + step] !== WALL) add.push(i + step)
      if (x > 0 && data[i - 1] !== WALL) add.push(i - 1); if (x < w - 1 && data[i + 1] !== WALL) add.push(i + 1); if (z > 0 && data[i - w] !== WALL) add.push(i - w); if (z < d - 1 && data[i + w] !== WALL) add.push(i + w); if (y > 0 && data[i - step] !== WALL) add.push(i - step)
    }
    this.spreadSky()
    // The same for torches and lamps.
    cut.clear()
    for (let k = 0; k < n; k++) {
      const i = at[k]!, v = data[i]!, old = wall[was[k]!] ? glow[was[k]!]! : Math.max(glow[was[k]!]!, v === WALL ? 14 : v & 15), g = glow[cells[i]!]!
      if (v !== WALL) data[i] = (v & 240) | g
      this.mark(i)
      if (old) { cut.push(i); cut.push(old) }
      if (g) add.push(i)
    }
    while (cut.at < cut.n) {
      const i = cut.a[cut.at++]!, l = cut.a[cut.at++]!, x = i % w, z = ((i / w) | 0) % d, y = (i / step) | 0
      for (let s = 0; s < 6; s++) {
        const j = s === 0 ? (x > 0 ? i - 1 : -1) : s === 1 ? (x < w - 1 ? i + 1 : -1) : s === 2 ? (z > 0 ? i - w : -1) : s === 3 ? (z < d - 1 ? i + w : -1) : s === 4 ? (y > 0 ? i - step : -1) : y < h - 1 ? i + step : -1
        if (j < 0) continue
        const v = data[j]!, m = v & 15, g = glow[cells[j]!]!
        if (v === WALL) { if (g) add.push(j); continue }
        if (!m) continue
        if (m < l) { data[j] = (v & 240) | g; this.mark(j); cut.push(j); cut.push(m); if (g) add.push(j) } else add.push(j)
      }
    }
    for (let k = 0; k < n; k++) {
      const i = at[k]!, x = i % w, z = ((i / w) | 0) % d, y = (i / step) | 0
      if (data[i] === WALL) continue
      if (x > 0) add.push(i - 1); if (x < w - 1) add.push(i + 1); if (z > 0) add.push(i - w); if (z < d - 1) add.push(i + w); if (y > 0) add.push(i - step); if (y < h - 1) add.push(i + step)
    }
    this.spreadGlow()
  }

  private mark(i: number) { const { w, d, boxes: b } = this, x = i % w, r = (i / w) | 0, z = r % d, y = (r / d) | 0, k = ((z >> 5) * this.across + (x >> 5)) * 6; if (x < b[k]!) b[k] = x; if (y < b[k + 1]!) b[k + 1] = y; if (z < b[k + 2]!) b[k + 2] = z; if (x > b[k + 3]!) b[k + 3] = x; if (y > b[k + 4]!) b[k + 4] = y; if (z > b[k + 5]!) b[k + 5] = z }
  clean() { const b = this.boxes; for (let k = 0; k < b.length; k += 6) { b[k] = b[k + 1] = b[k + 2] = 999; b[k + 3] = b[k + 4] = b[k + 5] = -1 } }

  private spreadSky() {
    const { w, h, d, data, cells, cost, add } = this, step = w * d
    while (add.at < add.n) {
      const i = add.a[add.at++]!, v = data[i]!, l = v === WALL ? 0 : v >> 4
      if (l < 2) continue
      const x = i % w, z = ((i / w) | 0) % d, y = (i / step) | 0
      for (let s = 0; s < 6; s++) {
        const j = s === 0 ? (x > 0 ? i - 1 : -1) : s === 1 ? (x < w - 1 ? i + 1 : -1) : s === 2 ? (z > 0 ? i - w : -1) : s === 3 ? (z < d - 1 ? i + w : -1) : s === 4 ? (y > 0 ? i - step : -1) : y < h - 1 ? i + step : -1
        if (j < 0) continue
        const u = data[j]!
        if (u === WALL) continue
        const c = cost[cells[j]!]!, m = s === 4 && l === 15 && c === 1 ? 15 : l - c
        if (m > u >> 4) { data[j] = (m << 4) | (u & 15); this.mark(j); add.push(j) }
      }
    }
    add.clear()
  }
  private spreadGlow() {
    const { w, h, d, data, cells, cost, glow, add } = this, step = w * d
    while (add.at < add.n) {
      const i = add.a[add.at++]!, v = data[i]!, l = v === WALL ? glow[cells[i]!]! : v & 15
      if (l < 2) continue
      const x = i % w, z = ((i / w) | 0) % d, y = (i / step) | 0
      for (let s = 0; s < 6; s++) {
        const j = s === 0 ? (x > 0 ? i - 1 : -1) : s === 1 ? (x < w - 1 ? i + 1 : -1) : s === 2 ? (z > 0 ? i - w : -1) : s === 3 ? (z < d - 1 ? i + w : -1) : s === 4 ? (y > 0 ? i - step : -1) : y < h - 1 ? i + step : -1
        if (j < 0) continue
        const u = data[j]!
        if (u === WALL) continue
        const m = l - cost[cells[j]!]!
        if (m > (u & 15)) { data[j] = (u & 240) | m; this.mark(j); add.push(j) }
      }
    }
    add.clear()
  }
}
