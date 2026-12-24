import type { CDPSession, Frame } from 'playwright-core'

// What a page draws and keeps, seen from below the game. The engine cannot be asked: a game that has broken its picture
// or that never lets go of anything has mostly broken the engine around it too.

/**
 * Runs in every page before its own code. Counts what is sent to be drawn, and the bytes of pictures and shapes that wait
 * on the graphics card. The time and the clock of pictures are taken from the browser here, before a game can replace them.
 */
export const WATCH = `(() => {
  const P = self.WebGL2RenderingContext && WebGL2RenderingContext.prototype; if (!P) return
  const seen = { drawn: 0, frames: 0, bytes: 0, raf: requestAnimationFrame.bind(self), later: setTimeout.bind(self) }, clock = performance.now.bind(performance), sizes = new WeakMap()
  Object.defineProperty(self, '__plootSeen', { value: seen })
  // One picture is one turn of the clock in which something was drawn.
  self.requestAnimationFrame = (f) => seen.raf((t) => { const from = seen.drawn; try { f(t) } finally { if (seen.drawn > from) seen.frames++ } })
  const gone = new FinalizationRegistry((r) => { seen.bytes -= r.b; r.b = 0 })
  const set = (o, b) => { if (!o) return; let r = sizes.get(o); if (!r) { sizes.set(o, r = { b: 0 }); gone.register(o, r) } seen.bytes += b - r.b; r.b = b }
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) { const f = P[k]; P[k] = function (a, b, c, d, e) { seen.drawn++; return f.call(this, a, b, c, d, e) } }
  const before = (k, look) => { const f = P[k]; P[k] = function (...a) { try { look(this, a) } catch {} return f.apply(this, a) } }
  const per = (f) => f === 0x8814 ? 16 : f === 0x881A || f === 0x8D94 ? 8 : f === 0x8229 || f === 0x1903 ? 1 : 4
  const flat = (gl, t) => t === 0x0DE1 ? gl.getParameter(0x8069) : gl.getParameter(0x8514), deep = (gl, t) => gl.getParameter(t === 0x806F ? 0x806A : 0x8C1D)
  before('texStorage2D', (gl, [t, l, f, w, h]) => set(flat(gl, t), w * h * per(f) * (t === 0x0DE1 ? 1 : 6) * (l > 1 ? 1.33 : 1)))
  before('texStorage3D', (gl, [t, l, f, w, h, d]) => set(deep(gl, t), w * h * d * per(f) * (l > 1 ? 1.33 : 1)))
  before('texImage2D', (gl, a) => { if (a[1] !== 0) return; const s = a[5] ?? {}, long = a.length > 6; set(flat(gl, a[0]), (long ? a[3] * a[4] : (s.width || s.videoWidth || 0) * (s.height || s.videoHeight || 0)) * per(a[2])) })
  before('texImage3D', (gl, a) => { if (a[1] === 0) set(deep(gl, a[0]), a[3] * a[4] * a[5] * per(a[2])) })
  before('renderbufferStorage', (gl, [, f, w, h]) => set(gl.getParameter(0x8CA7), w * h * per(f)))
  before('renderbufferStorageMultisample', (gl, [, n, f, w, h]) => set(gl.getParameter(0x8CA7), w * h * per(f) * Math.max(1, n)))
  before('bufferData', (gl, [t, x]) => { const at = t === 0x8892 ? 0x8894 : t === 0x8893 ? 0x8895 : t === 0x8A11 ? 0x8A28 : 0; if (at) set(gl.getParameter(at), typeof x === 'number' ? x : x ? x.byteLength : 0) })
  // "still": the browser has asked for sixty pictures in a row, over two seconds or more, and the game has drawn none of them.
  seen.pictures = async (ms) => {
    if (!seen.drawn) return null
    const from = seen.drawn, began = clock()
    let asked = 0, over = false
    const again = () => { asked++; if (!over) seen.raf(again) }
    seen.raf(again)
    try {
      for (;;) {
        await new Promise((r) => seen.later(r, 100))
        const gone = clock() - began
        if (seen.drawn !== from) return 'moving'
        if (asked >= 60 && gone > 2000) return 'still'
        if (gone > ms) return null
      }
    } finally { over = true }
  }
  for (const k of ['deleteTexture', 'deleteBuffer', 'deleteRenderbuffer']) before(k, (_, [o]) => { if (o) set(o, 0) })
})()`
interface Seen { drawn: number; /** Pictures the game has made. */ frames: number; bytes: number; raf: typeof requestAnimationFrame; later: typeof setTimeout; pictures: (ms: number) => Promise<'moving' | 'still' | null> }
type Watched = Window & { __plootSeen?: Seen }

/** Whether a new picture still comes. Null when nobody can say, because the page draws in another way or the browser had no time to ask. */
export const pictures = (frame: Frame, ms = 8000): Promise<'moving' | 'still' | null> => frame.evaluate((ms) => (window as Watched).__plootSeen?.pictures(ms) ?? null, ms)

/** How many pictures the game has made since it began. The engine does not count longer than a moment for one, so its frame rate never falls below one. */
export const framesOf = (frame: Frame): Promise<number | null> => frame.evaluate(() => (window as Watched).__plootSeen?.frames ?? null)

/** Resolves when the browser would have drawn a picture for this page. */
export const nextPicture = (frame: Frame): Promise<number> => frame.evaluate(() => new Promise<number>((r) => { const s = (window as Watched).__plootSeen; if (s) s.raf(r); else r(0) }))

/** Bytes a page holds on to after everything that nobody needs was thrown away: what scripts keep, and what they keep on the graphics card. Null when the browser does not say. */
export async function held(session: CDPSession, frame: Frame): Promise<number | null> {
  // Twice, because what was let go of on the graphics card is only counted after the first time.
  await session.send('HeapProfiler.collectGarbage')
  const card = await frame.evaluate(() => new Promise<number>((r) => { const s = (window as Watched).__plootSeen; if (s) s.later(() => r(s.bytes), 0); else r(0) }))
  const heap = await session.send('Runtime.getHeapUsage') as { usedSize: number; backingStorageSize?: number }
  return typeof heap.usedSize === 'number' ? heap.usedSize + (heap.backingStorageSize ?? 0) + card : null
}
