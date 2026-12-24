import type { Head } from '../../src/lib/tape-form'

// A run that is played again on our side has no graphics card, no sound card and
// nobody in front of it. This gives the engine a browser that says yes to
// everything and draws nothing, with the window of the player whose run it was.

/** Answers of a graphics card. Shaders have no inputs here, so three.js sends them nothing. */
function noGraphics(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  const G = WebGL2RenderingContext as unknown as Record<string, number>
  const box = () => new Int32Array([0, 0, canvas.width || 1, canvas.height || 1])
  const said = new Map<number, unknown>([
    [G.VERSION!, 'WebGL 2.0'], [G.SHADING_LANGUAGE_VERSION!, 'WebGL GLSL ES 3.00'], [G.RENDERER!, 'none'], [G.VENDOR!, 'none'],
    [G.SCISSOR_BOX!, box()], [G.VIEWPORT!, box()], [G.MAX_TEXTURE_SIZE!, 16384], [G.MAX_CUBE_MAP_TEXTURE_SIZE!, 16384], [G.MAX_SAMPLES!, 4],
  ])
  const answers: Record<string, unknown> = {
    canvas, drawingBufferWidth: 1, drawingBufferHeight: 1, drawingBufferColorSpace: 'srgb', unpackColorSpace: 'srgb',
    getParameter: (n: number) => said.get(n) ?? 32,
    getExtension: () => null, getSupportedExtensions: () => [], isContextLost: () => false, getError: () => 0,
    getContextAttributes: () => ({ alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false }),
    getShaderPrecisionFormat: () => ({ rangeMin: 127, rangeMax: 127, precision: 23 }),
    getShaderParameter: () => true, getProgramParameter: (_p: unknown, n: number) => (n === G.ACTIVE_UNIFORMS || n === G.ACTIVE_ATTRIBUTES || n === G.ACTIVE_UNIFORM_BLOCKS ? 0 : true),
    getProgramInfoLog: () => '', getShaderInfoLog: () => '', getShaderSource: () => '', checkFramebufferStatus: () => G.FRAMEBUFFER_COMPLETE, getAttribLocation: () => -1, getUniformLocation: () => null, getUniformBlockIndex: () => 0xffffffff,
    fenceSync: () => ({}), clientWaitSync: () => G.ALREADY_SIGNALED, getSyncParameter: () => G.SIGNALED,
  }
  const nothing = () => null, made = () => ({})
  return new Proxy(answers, { get: (t, k) => (k in t ? t[k as string] : typeof k !== 'string' ? undefined : k in G ? G[k] : k.startsWith('create') ? (t[k] = made) : (t[k] = nothing)), has: () => true }) as unknown as WebGL2RenderingContext
}

/** Turns this page into the player's window without eyes and ears. Before the engine builds anything. */
export function goBlind(h: Head) {
  const win = globalThis as unknown as Record<string, unknown>
  const fix = (o: object, all: Record<string, () => unknown>) => { for (const [k, get] of Object.entries(all)) Object.defineProperty(o, k, { get, configurable: true }) }
  const size = { w: h.w, h: h.h }
  fix(window, { innerWidth: () => size.w, innerHeight: () => size.h, devicePixelRatio: () => h.dpr })
  fix(navigator, { maxTouchPoints: () => h.fingers })
  const native = matchMedia.bind(window)
  window.matchMedia = (q) => { const m = native(q); if (/pointer|hover/.test(q)) Object.defineProperty(m, 'matches', { value: /coarse|hover: none/.test(q) === h.touch }); return m }
  // The keyboard's place in the page. A press that is only played back does not move it by itself. Whether the page had the keyboard at all stands on the tape, see focused() there.
  let at: HTMLElement | null = null, awake = h.focus
  document.hasFocus = () => awake
  const H = HTMLElement.prototype
  H.focus = function (this: HTMLElement) { if ((this.tabIndex >= 0 || this.hasAttribute('tabindex')) && !(this as HTMLButtonElement).disabled && this.isConnected) at = this }
  H.blur = function (this: HTMLElement) { if (at === this) at = null }
  fix(document, { activeElement: () => (at?.isConnected ? at : document.body) })
  // Menus stand where they come to rest. Here a run goes by faster than they could slide in, and where a button is decides which one an arrow key finds.
  const rest = document.createElement('style')
  rest.textContent = '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important;scroll-behavior:auto!important}'
  document.head.append(rest)
  // A mouse or a finger that is not there cannot be held on to.
  const P = Element.prototype
  P.setPointerCapture = P.releasePointerCapture = () => {}
  P.requestPointerLock = () => Promise.resolve()
  document.exitPointerLock = () => {}
  for (const k of ['AudioContext', 'webkitAudioContext', 'AudioBuffer']) win[k] = undefined
  const real = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...a: unknown[]) { return kind.startsWith('webgl') ? noGraphics(this) : (real as (...x: unknown[]) => unknown).call(this, kind, ...a) } as typeof real
  return {
    resize(w: number, hh: number) { size.w = w; size.h = hh },
    /** What a browser does by itself after a press of the mouse: the keyboard follows to the nearest thing that can have it. */
    pressed(e: Event) {
      if (e.type === 'focus') awake = true
      if (e.type === 'blur') awake = false
      if (e.type !== 'mousedown' || e.defaultPrevented) return
      let t = e.target as HTMLElement | null
      while (t && !(t instanceof HTMLElement && (t.tabIndex >= 0 || t.hasAttribute('tabindex')) && !(t as HTMLButtonElement).disabled)) t = t.parentElement
      at = t
    },
  }
}
