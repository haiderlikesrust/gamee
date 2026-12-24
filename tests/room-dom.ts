import { chance, type FakeTime } from '../rooms/kit/time'

// A browser window in plain Node, as small as the engine needs it: no picture, no sound, a pretend clock. Every window
// has its own Math.random and its own clock offset, so two of them are as different as two real ones.

type Fn = (e: any) => void
class Target {
  private fns = new Map<string, Set<Fn>>()
  addEventListener(name: string, fn: Fn) { let s = this.fns.get(name); if (!s) this.fns.set(name, (s = new Set())); s.add(fn) }
  removeEventListener(name: string, fn: Fn) { this.fns.get(name)?.delete(fn) }
  dispatchEvent(e: { type: string; [k: string]: unknown }) { e.target ??= this; e.preventDefault ??= () => {}; e.stopPropagation ??= () => {}; for (const f of [...this.fns.get(e.type) ?? []]) f.call(this, e); return true }
}
const loose = (extra: Record<string, unknown> = {}): any => new Proxy({ ...extra } as Record<string | symbol, unknown>, { get: (o, k) => (k in o ? o[k] : k === Symbol.toPrimitive ? () => '' : typeof k === 'string' ? (o[k] = () => undefined) : undefined), set: (o, k, v) => { o[k] = v; return true } })
const styles = () => { const own: Record<string, string> = {}; return new Proxy(own, { get: (o, k: string) => (k === 'setProperty' ? (n: string, v: string) => { o[n] = v } : k === 'getPropertyValue' ? (n: string) => o[n] ?? '' : k === 'removeProperty' ? (n: string) => { delete o[n] } : o[k] ?? ''), set: (o, k: string, v) => { o[k] = v; return true } }) }

/** A drawing on a canvas: takes everything, shows nothing. */
function pen(canvas: El) {
  const area = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(4, Math.floor(w) * Math.floor(h) * 4)) }), stops = () => ({ addColorStop() {} })
  return loose({ canvas, measureText: (s: string) => ({ width: String(s).length * 9, actualBoundingBoxAscent: 9, actualBoundingBoxDescent: 3 }), getImageData: (_x: number, _y: number, w: number, h: number) => area(w, h), createImageData: (w: number | { width: number; height: number }, h: number) => (typeof w === 'number' ? area(w, h) : area(w.width, w.height)), createLinearGradient: stops, createRadialGradient: stops, createConicGradient: stops, createPattern: () => ({ setTransform() {} }), getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }), getContextAttributes: () => ({}), font: '', fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1, lineWidth: 1 })
}
/** Finds by "tag", ".class", "#id", "[name]" and "[name=value]", joined, and behind each other. */
const fits = (e: El, one: string): boolean => {
  const path = one.trim().split(/[\s>]+/), last = path.at(-1)!
  if (!alone_(e, last)) return false
  let up = e.parentNode
  for (let i = path.length - 2; i >= 0; i--) { while (up && !alone_(up, path[i]!)) up = up.parentNode; if (!up) return false; up = up.parentNode }
  return true
}
const alone_ = (e: El, last: string) => {
  const words = last.match(/^[a-zA-Z*][\w-]*|\.[\w-]+|#[\w-]+|\[[^\]]+\]/g)
  return !!words && words.join('') === last.replace(/:[\w-]+(\([^)]*\))?/g, '') && words.every((w) => {
    if (w[0] === '.') return e.classList.contains(w.slice(1))
    if (w[0] === '#') return e.id === w.slice(1)
    if (w[0] === '[') { const [, k, v] = /^\[([\w-]+)(?:[~^$*|]?="?([^"\]]*)"?)?\]$/.exec(w) ?? [], has = k?.startsWith('data-') ? e.dataset[k.slice(5)] : k ? e.attrs[k] : undefined; return has !== undefined && (v === undefined || has === v) }
    return w === '*' || e.tagName === w.toUpperCase()
  })
}

export class El extends Target {
  tagName: string; children: El[] = []; parentNode: El | null = null; style = styles(); dataset: Record<string, string> = {}; attrs: Record<string, string> = {}
  hidden = false; id = ''; className_ = new Set<string>(); private words = ''; private html = ''; private pen: unknown = null
  width = 300; height = 150; value = ''; checked = false; type = ''; disabled = false; tabIndex = 0; scrollTop = 0; scrollLeft = 0; naturalWidth = 64; naturalHeight = 64; complete = true
  constructor(tag: string, readonly ownerDocument: unknown) { super(); this.tagName = tag.toUpperCase() }
  get className() { return [...this.className_].join(' ') }
  set className(s: string) { this.className_ = new Set(String(s).split(/\s+/).filter(Boolean)) }
  get classList() { const c = this.className_; return { add: (...a: string[]) => a.forEach((x) => c.add(x)), remove: (...a: string[]) => a.forEach((x) => c.delete(x)), toggle: (x: string, on = !c.has(x)) => { if (on) c.add(x); else c.delete(x); return on }, contains: (x: string) => c.has(x) } }
  get textContent(): string { return this.children.length ? this.children.map((c) => c.textContent).join('') : this.words }
  set textContent(s: string) { this.clear(); this.words = s === null || s === undefined ? '' : String(s) }
  get innerText() { return this.textContent }
  set innerText(s: string) { this.textContent = s }
  get innerHTML() { return this.html }
  set innerHTML(s: string) { this.clear(); this.html = String(s); this.read(this.html) }
  private clear() { for (const c of this.children) c.parentNode = null; this.children = []; this.words = this.html = '' }
  /** Enough of HTML for what the engine and the games write themselves. */
  private read(s: string) {
    let at: El = this
    for (const [, end, tag, inside = '', closed, words] of s.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g)) {
      if (words) { if (words.trim()) at.append(words.replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')); continue }
      if (end) { for (let e: El | null = at; e && e !== this; e = e.parentNode) if (e.tagName === tag!.toUpperCase()) { at = e.parentNode ?? this; break } continue }
      const e = new El(tag!, this.ownerDocument)
      for (const [, k, a, b, c] of inside.matchAll(/([\w:-]+)(?:=(?:"([^"]*)"|'([^']*)'|(\S+)))?/g)) { const v = a ?? b ?? c ?? ''; if (k === 'src') continue; e.setAttribute(k!, v); if (k === 'hidden') e.hidden = true; else if (k === 'id' || k === 'type' || k === 'value') e[k] = v; else if (k === 'width' || k === 'height') e[k] = Number(v) || 0 }
      at.appendChild(e)
      if (!closed && !/^(br|img|input|hr|path|circle|rect|line|use|meta|link)$/i.test(tag!)) at = e
    }
  }
  private in(at: number, list: (El | string)[]) { for (const x of list) { const e = x instanceof El ? x : Object.assign(new El('#text', this.ownerDocument), { textContent: String(x) }); e.remove(); e.parentNode = this; this.children.splice(at++, 0, e) } }
  append(...l: (El | string)[]) { this.in(this.children.length, l) }
  prepend(...l: (El | string)[]) { this.in(0, l) }
  appendChild(e: El) { this.append(e); return e }
  insertBefore(e: El, b: El | null) { const i = b ? this.children.indexOf(b) : -1; this.in(i < 0 ? this.children.length : i, [e]); return e }
  replaceChildren(...l: (El | string)[]) { this.clear(); this.append(...l) }
  replaceWith(...l: (El | string)[]) { const p = this.parentNode; if (!p) return; const i = p.children.indexOf(this); this.remove(); p.in(i, l) }
  before(...l: (El | string)[]) { const p = this.parentNode; p?.in(p.children.indexOf(this), l) }
  after(...l: (El | string)[]) { const p = this.parentNode; p?.in(p.children.indexOf(this) + 1, l) }
  removeChild(e: El) { e.remove(); return e }
  cloneNode(deep = false): El {
    const e = new El(this.tagName, this.ownerDocument)
    for (const [k, v] of Object.entries(this.attrs)) e.setAttribute(k, v)
    e.className = this.className; e.id = this.id; e.hidden = this.hidden; e.type = this.type; e.words = this.words
    if (deep) for (const c of this.children) e.append(c.cloneNode(true))
    return e
  }
  remove() { const p = this.parentNode; if (!p) return; p.children = p.children.filter((c) => c !== this); this.parentNode = null }
  insertAdjacentHTML(_where: string, s: string) { this.html += s; this.read(s) }
  insertAdjacentElement(_where: string, e: El) { return this.appendChild(e) }
  get firstChild(): El | null { return this.children[0] ?? null } get lastChild(): El | null { return this.children.at(-1) ?? null } get firstElementChild(): El | null { return this.firstChild } get lastElementChild(): El | null { return this.lastChild } get childNodes() { return this.children } get childElementCount() { return this.children.length } get parentElement() { return this.parentNode }
  get nextElementSibling(): El | null { const c = this.parentNode?.children; return c?.[c.indexOf(this) + 1] ?? null }
  get isConnected() { return true }
  *walk(): Generator<El> { for (const c of this.children) { yield c; yield* c.walk() } }
  querySelector(s: string): El | null { const l = s.split(','); for (const e of this.walk()) if (l.some((one) => fits(e, one))) return e; return null }
  querySelectorAll(s: string) { return [...this.walk()].filter((e) => s.split(',').some((one) => fits(e, one))) }
  getElementsByTagName(s: string) { return this.querySelectorAll(s) }
  closest(s: string): El | null { for (let e: El | null = this; e; e = e.parentNode) if (s.split(',').some((one) => fits(e!, one))) return e; return null }
  matches(s: string) { return s.split(',').some((one) => fits(this, one)) }
  contains(e: El | null) { for (; e; e = e.parentNode) if (e === this) return true; return false }
  setAttribute(k: string, v: string) { this.attrs[k] = String(v); if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); if (k === 'class') this.className = v; if (k === 'src') (this as any).src = v }
  getAttribute(k: string) { return this.attrs[k] ?? null } hasAttribute(k: string) { return k in this.attrs } removeAttribute(k: string) { delete this.attrs[k] } toggleAttribute(k: string, on = !(k in this.attrs)) { if (on) this.attrs[k] = ''; else delete this.attrs[k]; return on }
  getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, right: 1280, bottom: 720, width: 1280, height: 720 } }
  get clientWidth() { return 1280 } get clientHeight() { return 720 } get offsetWidth() { return 1280 } get offsetHeight() { return 720 } get scrollHeight() { return 0 } get scrollWidth() { return 0 }
  focus() {} blur() {} scrollTo() {} scrollIntoView() {} setPointerCapture() {} releasePointerCapture() {} hasPointerCapture() { return false } requestPointerLock() {} getRootNode() { return this.ownerDocument }
  animate() { return { cancel() {}, finish() {}, onfinish: null, finished: Promise.resolve() } }
  click() { for (let e: El | null = this; e; e = e.parentNode) e.dispatchEvent({ type: 'click', target: this, detail: 0, isTrusted: true }) }
  getContext(kind: string) { return kind === '2d' ? (this.pen ??= pen(this)) : null }
  toDataURL() { return 'data:image/png;base64,' }
  set src(_: string) { queueMicrotask(() => { this.dispatchEvent({ type: 'load' }); (this as any).onload?.({}) }) }
}

export interface PageOptions { time: FakeTime; seed: number; search?: string; /** What the page around the game hears. */ hears(m: unknown): void; /** Pictures a second. */ fps?: number; /** Milliseconds from one picture to the next, instead of fps. */ pictures?: () => number; /** Called after every picture. */ sees?: () => void }
export type Page = ReturnType<typeof createPage>
export function createPage({ time, seed, search = '', hears, fps = 60, pictures = () => 1000 / fps, sees }: PageOptions) {
  const win = new Target() as Target & Record<string, any>, r = chance(seed ^ 0x51de), born = time.now() - r() * 5000, jobs = new Set<() => void>()
  const doc = new Target() as Target & Record<string, any>
  let shut = false, draws: ((t: number) => void)[] = [], next = 0
  const now = () => time.now() - born
  const later = (ms: number, fn: () => void) => { const stop = time.after(ms, () => { jobs.delete(stop); if (!shut) fn() }); jobs.add(stop); return stop }
  const ids = new Map<number, () => void>(); let id = 0
  const setTimeout_ = (fn: (...a: unknown[]) => void, ms = 0, ...a: unknown[]) => { const n = ++id; ids.set(n, later(Math.max(1, ms), () => { ids.delete(n); fn(...a) })); return n }
  const setInterval_ = (fn: () => void, ms = 0) => { const n = ++id, again = () => ids.set(n, later(Math.max(1, ms), () => { again(); fn() })); again(); return n }
  const stop = (n: number) => { ids.get(n)?.(); ids.delete(n) }
  // A hidden page draws nothing.
  const draw = () => { next = 0; if (doc.hidden) { later(200, draw); next = 1; return } const l = draws; draws = []; for (const f of l) f(now()); sees?.() }
  Object.assign(doc, {
    hidden: false, visibilityState: 'visible', head: new El('head', doc), body: new El('body', doc), documentElement: new El('html', doc), fonts: { ready: Promise.resolve(), load: async () => [], add() {}, check: () => true }, pointerLockElement: null, activeElement: null,
    createElement: (t: string) => new El(t, doc), createElementNS: (_: string, t: string) => new El(t, doc), createTextNode: (s: string) => Object.assign(new El('#text', doc), { textContent: s }), createDocumentFragment: () => new El('fragment', doc),
    querySelector: (s: string) => doc.body.querySelector(s), querySelectorAll: (s: string) => doc.body.querySelectorAll(s), getElementById: (s: string) => doc.body.querySelector(`#${s}`), hasFocus: () => true, exitPointerLock() {}, defaultView: win,
  })
  const around = { postMessage: (m: unknown) => { const copy = structuredClone(m); if (!shut) hears(copy) } }
  const maths: Record<string, unknown> = {}
  for (const k of Object.getOwnPropertyNames(Math)) maths[k] = (Math as any)[k]
  maths.random = r
  class Day extends Date { constructor(...a: any[]) { if (a.length) super(...(a as [number])); else super(Day.now()) } static override now() { return 1_800_000_000_000 + Math.floor(time.now()) + (seed % 977) * 13 } }
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)) }, removeItem: (k: string) => { m.delete(k) }, clear: () => m.clear() } }
  const none = () => { throw new Error('A game has no network') }
  const names: Record<string, unknown> = {
    window: win, self: win, document: doc, parent: around, top: around, location: { search, href: `https://game.test/index.html${search}`, origin: 'https://game.test', pathname: '/index.html', hash: '' }, navigator: { maxTouchPoints: 0, userAgent: 'bench', getGamepads: () => [], hardwareConcurrency: 8, language: 'en', userActivation: { isActive: true } },
    performance: { now, mark() {}, measure() {} }, Math: maths, Date: Day, setTimeout: setTimeout_, setInterval: setInterval_, clearTimeout: stop, clearInterval: stop,
    requestAnimationFrame: (f: (t: number) => void) => { draws.push(f); if (!next) { next = 1; later(pictures(), draw) } return draws.length }, cancelAnimationFrame() {},
    addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win), matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {} }), innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    localStorage: store(), sessionStorage: store(), getComputedStyle: () => styles(), Image: function () { return new El('img', doc) }, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} }, AudioContext: undefined, OffscreenCanvas: undefined, createImageBitmap: undefined, fetch: none, XMLHttpRequest: none, WebSocket: none, Worker: none, HTMLElement: El, HTMLCanvasElement: El, HTMLImageElement: El, HTMLInputElement: El, Element: El, Node: El,
  }
  for (const [k, v] of Object.entries(names)) if (!(k in win)) win[k] = v
  win.parent = around
  return {
    win, doc,
    /** Runs code that is one function body, with this window around it. */
    run<T>(code: string): T { return new Function(...Object.keys(names), code)(...Object.values(names)) as T },
    /** The page around the game says something. */
    post(m: unknown) { const copy = structuredClone(m); later(1, () => win.dispatchEvent({ type: 'message', data: copy, source: around })) },
    hide(is: boolean) { doc.hidden = is; doc.visibilityState = is ? 'hidden' : 'visible'; doc.dispatchEvent({ type: 'visibilitychange' }) },
    key(code: string, down = true) { win.dispatchEvent({ type: down ? 'keydown' : 'keyup', code, key: code }) },
    close() { shut = true; for (const s of jobs) s(); jobs.clear(); draws = [] },
    /** What stands there, in the first thing that fits. */
    text: (where?: string) => (where ? (doc.body as El).querySelector(where)?.textContent ?? '' : (doc.body as El).textContent),
  }
}
