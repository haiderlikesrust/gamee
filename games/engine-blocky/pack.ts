// What a player changed in a world of blocks, as one short text that fits into a save.
// Blocks are written with their names, because their numbers shift when a game gets a
// new one. A text may be years old or made up, so nothing in it is trusted.

export interface Packable {
  size: readonly [number, number, number]
  seed: number
  /** Block and its state in every cell, now and in the untouched world. A cell is (y * depth + z) * width + x. */
  cells: Uint8Array; meta: Uint8Array; fresh: Uint8Array; freshMeta: Uint8Array
}

const VERSION = 1
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const VALUE = new Int8Array(128).fill(-1)
for (let i = 0; i < 64; i++) VALUE[DIGITS.charCodeAt(i)] = i
/** Five bits in a character, and one that says whether more follow. */
function put(out: string[], n: number) { while (n > 31) { out.push(DIGITS[32 + (n & 31)]!); n = Math.floor(n / 32) } out.push(DIGITS[n]!) }

/**
 * The places of all cells in another order: along x, up, or along z. People dig in tunnels and build in walls, so in one of the
 * three their work is long rows, and that one is taken.
 */
const ORDERS = {
  x: (x: number, y: number, z: number, [w, , d]: Packable['size']) => (y * d + z) * w + x,
  y: (x: number, y: number, z: number, [w, h]: Packable['size']) => (z * w + x) * h + y,
  z: (x: number, y: number, z: number, [, h, d]: Packable['size']) => (x * h + y) * d + z,
}
const BACK = {
  x: (k: number) => k,
  y: (k: number, [w, h, d]: Packable['size']) => { const y = k % h, c = Math.floor(k / h); return (y * d + Math.floor(c / w)) * w + (c % w) },
  z: (k: number, [w, h, d]: Packable['size']) => { const z = k % d, c = Math.floor(k / d); return ((c % h) * d + z) * w + Math.floor(c / h) },
}
type Order = keyof typeof ORDERS

/** '' when nothing was changed. at: the cells that are not as they were made, for whoever knows them. Without it all are looked at. */
export function packWorld(o: Packable, nameOf: (id: number) => string, at?: readonly number[]): string {
  const { cells, meta, fresh, freshMeta, size } = o, [w, , d] = size
  if (!at) { const all: number[] = (at = []); for (let i = 0; i < cells.length; i++) if (cells[i] !== fresh[i] || meta[i] !== freshMeta[i]) all.push(i) }
  if (!at.length) return ''
  let best: { order: Order; table: string[]; text: string } | null = null
  for (const order of ['x', 'y', 'z'] as const) {
    const keys = new Float64Array(at.length), place = ORDERS[order], back = BACK[order]
    for (let n = 0; n < at.length; n++) { const i = at[n]!; keys[n] = place(i % w, Math.floor(i / (w * d)), Math.floor(i / w) % d, size) }
    keys.sort()
    const runs: number[] = [], often = new Map<number, number>()
    for (let n = 0, end = 0; n < keys.length;) {
      const k = keys[n]!, i = back(k, size), what = cells[i]! * 256 + meta[i]!
      let more = 1
      while (n + more < keys.length && keys[n + more] === k + more) { const j = back(k + more, size); if (cells[j]! * 256 + meta[j]! !== what) break; more++ }
      runs.push(k - end, what, more); often.set(what, (often.get(what) ?? 0) + 1); end = k + more; n += more
    }
    // What comes often gets a small number, and with it a short one.
    const table = [...often].sort((a, b) => b[1] - a[1]).map(([what]) => what), place_ = new Map(table.map((what, n) => [what, n])), out: string[] = []
    for (let n = 0; n < runs.length; n += 3) { const more = runs[n + 2]! - 1; put(out, runs[n]!); put(out, place_.get(runs[n + 1]!)! * 4 + Math.min(more, 3)); if (more >= 3) put(out, more - 3) }
    if (!best || out.length < best.text.length) best = { order, table: table.map((what) => `${what >> 8 ? encodeURIComponent(nameOf(what >> 8)) : ''}${what & 255 ? `:${what & 255}` : ''}`), text: out.join('') }
  }
  return [VERSION, size.join('x'), o.seed, best!.order, best!.table.join(','), best!.text].join(';')
}

/** Pairs of cell and block + state * 256, or null when the text is broken or from another world. idOf: undefined for a block that this game does not have any more. */
export function unpackWorld(text: string, o: Pick<Packable, 'size' | 'seed'>, idOf: (name: string) => number | undefined): number[] | null {
  const [version, size, seed, order, names, body, ...rest] = text.split(';')
  if (version !== String(VERSION) || size !== o.size.join('x') || seed !== String(o.seed) || !body || names === undefined || rest.length || !Object.hasOwn(ORDERS, order!)) return null
  const table: (number | undefined)[] = [], back = BACK[order as Order], cells = o.size[0] * o.size[1] * o.size[2], floor = o.size[0] * o.size[2], out: number[] = []
  for (const n of names.split(',')) {
    const m = /^([^:]*)(?::(\d{1,3}))?$/.exec(n), state = Number(m?.[2] ?? 0)
    if (!m || state > 255) return null
    let name: string
    try { name = decodeURIComponent(m[1]!) } catch { return null }
    const id = name === '' ? 0 : idOf(name)
    table.push(id === undefined ? undefined : id + (id ? state * 256 : 0))
  }
  let p = 0
  const take = () => { let n = 0, by = 1; for (;;) { const v = VALUE[body.charCodeAt(p++)] ?? -1; if (v < 0 || by > 1e9) return -1; n += (v & 31) * by; if (v < 32) return n; by *= 32 } }
  for (let k = 0; p < body.length;) {
    const gap = take(), what = take()
    if (gap < 0 || what < 0) return null
    const more = (what & 3) + 1 + ((what & 3) === 3 ? take() : 0), n = Math.floor(what / 4)
    if ((what & 3) === 3 && more < 4) return null
    k += gap
    if (n >= table.length || k + more > cells) return null
    const block = table[n]
    // The lowest layer holds the world together.
    if (block !== undefined) for (let j = 0; j < more; j++) { const i = back(k + j, o.size); if (i >= floor) out.push(i, block) }
    k += more
  }
  return out
}
