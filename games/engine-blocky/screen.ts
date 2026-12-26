import * as THREE from 'three'
import { clamp } from '../engine/math'
import type { Ctx } from '../engine/types'

// What the blocky look changes about the display of the engine: markers that stay
// calm at the edge and never lie under a panel, messages that come one after
// another beside the fight and not on top of it. It wraps the methods of ctx.hud and gives them back at the end.

interface Mark { el: HTMLElement; at: THREE.Vector3; edge: boolean }
interface Display {
  marks: Map<string, Mark>; root: HTMLElement; screen: string | null; modal: unknown
  frame(dt: number, camera: THREE.PerspectiveCamera, ...rest: unknown[]): void
  toast(text: string, o?: ToastOptions): void
  banner(title: string, sub?: string, seconds?: number): void
  reset(): void
}
export interface ToastOptions { tone?: 'plain' | 'good' | 'bad'; seconds?: number }
/** Where a marker was drawn: its place, a rest that runs out after a jump, the side of the screen it is on and the way it went out from under a panel. */
interface Spot { x: number; y: number; ox: number; oy: number; way: string; side: number; out: number; at: THREE.Vector3; seen: number }
type Box = [left: number, top: number, right: number, bottom: number]

const V = new THREE.Vector3()
/** Panels a marker must not lie under. */
const PANELS = '.cg-tl .cg-panel,.cg-tr .cg-panel,.cg-bl .cg-panel,.cg-tc .cg-panel,.cg-boss,.cg-bc>*,.cg-prompt,.cg-pad,.cg-stick'
/** Half of a marker with its label. */
const HALF_W = 38, HALF_H = 36

export class BlockScreen {
  private readonly hud: Display; private readonly undo: () => void
  private spots = new Map<string, Spot>(); private boxes: Box[] = []; private boxT = 0; private turn = 0; private loud = 0
  private queue: { text: string; o: ToastOptions }[] = []; private shown: HTMLElement | null = null; private left = 0
  private say: HTMLElement; private sayLeft = 0; private fills = new Map<string, string>(); private style: HTMLStyleElement

  constructor(ctx: Ctx) {
    const hud = (this.hud = ctx.hud as unknown as Display), { frame, toast, banner, reset } = hud
    if (![frame, toast, banner, reset].every((f) => typeof f === 'function') || !(hud.marks instanceof Map)) throw new Error('games/engine/hud.ts changed: BlockScreen needs marks, frame, toast, banner and reset')
    this.style = document.createElement('style'); this.style.textContent = CSS; hud.root.appendChild(this.style); hud.root.classList.add('cg-blocky')
    this.say = document.createElement('div'); this.say.className = 'cg-tell'; this.say.setAttribute('role', 'status'); this.say.hidden = true; hud.root.appendChild(this.say)
    hud.frame = (dt, camera, ...rest) => { frame.call(hud, dt, camera, ...rest); this.frame(dt, camera) }
    hud.toast = (text, o = {}) => {
      // Menus keep the messages of the engine. In a run a plain one answers the player, so it comes at once.
      if (!ctx.run.active || hud.screen) toast.call(hud, text, o)
      else if (o.tone === 'good') { if (this.queue.length < 5 && !this.queue.some((q) => q.text === text)) this.queue.push({ text, o }) } else this.tell(text, o)
    }
    hud.banner = (title, sub, seconds = 2.2) => { banner.call(hud, title, sub, seconds); this.loud = seconds }
    hud.reset = () => { reset.call(hud); this.clear() }
    this.undo = () => { Object.assign(hud, { frame, toast, banner, reset }) }
  }

  /** One line under the middle of the view. The next one takes its place. */
  tell(text: string, o: ToastOptions = {}) {
    const same = this.sayLeft > 0 && this.say.textContent === text
    this.sayLeft = o.seconds ?? 2.6; this.say.hidden = false
    if (same) return
    this.say.textContent = text; this.say.className = 'cg-tell'; void this.say.offsetWidth; this.say.className = `cg-tell on ${o.tone ?? ''}`
  }
  /** A thin bar at the lower edge of a hud.stat box, 0 to 1, for example how far the night is. */
  fill(id: string, part: number) {
    const k = String(Math.round(clamp(part) * 100) / 100)
    if (this.fills.get(id) === k) return
    const e = this.hud.root.querySelector<HTMLElement>(`.cg-stat[data-id="${id}"]`)
    if (e) { this.fills.set(id, k); e.classList.add('cg-fill'); e.style.setProperty('--k', k) }
  }
  private clear() { this.spots.clear(); this.queue.length = 0; this.shown?.remove(); this.shown = null; this.left = this.sayLeft = this.loud = 0; this.say.hidden = true; this.fills.clear(); this.boxT = 0 }

  private frame(dt: number, camera: THREE.PerspectiveCamera) {
    const { hud } = this, still = !!hud.modal || !!hud.screen
    if (this.sayLeft > 0 && (this.sayLeft -= still ? 0 : dt) <= 0) this.say.hidden = true
    this.loud = Math.max(0, this.loud - dt)
    this.say.style.visibility = still ? 'hidden' : ''
    if (this.shown) this.shown.hidden = still
    if (!still) {
      if (this.shown && (this.left -= dt) <= 0) { this.shown.remove(); this.shown = null }
      if (!this.shown && this.queue.length) {
        const { text, o } = this.queue.shift()!, e = document.createElement('div')
        e.className = o.tone ?? 'plain'; e.textContent = text; this.shown = e; this.left = this.queue.length ? 1.9 : (o.seconds ?? 3); hud.root.querySelector('.cg-toasts')!.appendChild(e)
      } else if (this.shown && this.queue.length) this.left = Math.min(this.left, 1.9)
    }
    if ((this.boxT -= dt) <= 0) { this.boxT = 0.4; this.measure() }
    this.turn++
    for (const [id, m] of hud.marks) this.place(id, m, camera, dt)
    for (const [id, s] of this.spots) if (s.seen !== this.turn) this.spots.delete(id)
  }
  private measure() {
    this.boxes.length = 0
    for (const e of this.hud.root.querySelectorAll<HTMLElement>(PANELS)) { const r = e.getBoundingClientRect(); if (r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden') this.boxes.push([r.left - HALF_W, r.top - HALF_H, r.right + HALF_W, r.bottom + HALF_H]) }
  }
  /** The panel over a point, or null. */
  private under(x: number, y: number): Box | null { for (const b of this.boxes) if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) return b; return null }
  /** How far a point has to go to be free: left, right, up or down. More than 1e8 when the screen ends first. */
  private slide(x: number, y: number, way: number, W: number, H: number): number {
    const x0 = x, y0 = y
    for (let n = 0, b = this.under(x, y); b && n < 8; n++, b = this.under(x, y)) { if (way === 0) x = b[0] - 0.5; else if (way === 1) x = b[2] + 0.5; else if (way === 2) y = b[1] - 0.5; else y = b[3] + 0.5 }
    return x < 30 || x > W - 30 || y < 34 || y > H - 34 ? 1e9 : Math.abs(x - x0) + Math.abs(y - y0)
  }
  /**
   * Draws one marker. In view it sits on its place without any delay. Out of view
   * it goes to the border in the direction the player has to turn. Only a jump
   * from one to the other is smoothed.
   */
  private place(id: string, m: Mark, camera: THREE.PerspectiveCamera, dt: number) {
    const W = innerWidth, H = innerHeight, touch = this.hud.root.classList.contains('touch'), tanV = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom, tanH = tanV * camera.aspect
    let s = this.spots.get(id)
    const first = !s
    if (!s) this.spots.set(id, (s = { x: 0, y: 0, ox: 0, oy: 0, way: '', side: 1, out: -1, at: m.at.clone(), seen: 0 }))
    V.copy(m.at).applyMatrix4(camera.matrixWorldInverse)
    const far = Math.hypot(V.x, V.y, V.z) || 1, ahead = -V.z, ex = (W / 2 - (touch ? 34 : 46)) / (W / 2), top = 1 - (2 * 58) / H, low = -(1 - (2 * (touch ? 40 : 64)) / H)
    let x = V.x / Math.max(ahead, 1e-3) / tanH, y = V.y / Math.max(ahead, 1e-3) / tanV, way = ''
    if (ahead <= 0.05 || Math.abs(x) > ex || y > top || y < low) {
      // The direction in the plane of the picture. It stays steady while a place moves from the side to the back.
      const back = clamp(-ahead / far * 1.4 + 0.2), dx = V.x, dy = V.y * (1 - 0.8 * back)
      if (Math.abs(dx) > far * (back > 0.9 ? 0.14 : back > 0.3 ? 0.02 : 0)) s.side = Math.sign(dx)
      const ax = Math.max(Math.abs(dx), far * 0.05 * back) / tanH, ay = Math.abs(dy) / tanV, k = Math.min(ex / Math.max(ax, 1e-6), (dy > 0 ? top : -low) / Math.max(ay, 1e-6))
      x = s.side * ax * k; y = Math.sign(dy) * ay * k; way = ax * ex > ay && s.side < 0 ? 'l' : ax * ex > ay ? 'r' : dy > 0 ? 't' : 'b'
    }
    let px = ((x + 1) / 2) * W, py = ((1 - y) / 2) * H
    // Out from under the panels, the shortest way that stays on the screen.
    if (this.under(px, py)) {
      let best = -1, least = 1e9
      for (let d = 0; d < 4; d++) { const go = this.slide(px, py, d, W, H) - (d === s.out ? 24 : 0); if (go < least) { least = go; best = d } }
      if (best >= 0) { const go = this.slide(px, py, best, W, H); if (best < 2) px += best ? go : -go; else py += best === 3 ? go : -go; way += best }
      s.out = best
    } else s.out = -1
    // Another side, another panel or another place: go there, do not jump.
    if (first) s.at.copy(m.at); else if (way !== s.way || s.at.distanceToSquared(m.at) > 0.2) { s.ox = s.x - px; s.oy = s.y - py }
    s.way = way; s.at.copy(m.at); s.seen = this.turn
    const rest = Math.exp(-14 * dt); s.ox *= rest; s.oy *= rest
    s.x = px + s.ox; s.y = py + s.oy
    // It steps back while a title stands in the middle.
    const quiet = this.loud > 0.3 && Math.abs(s.x - W / 2) < W * 0.36 && s.y > H * 0.14 && s.y < H * 0.46
    // Over the thing that is being dug right now it would only be in the way.
    const near = !way && far < 3.4 && Math.hypot(s.x - W / 2, s.y - H / 2) < 90
    m.el.style.opacity = (way && !m.edge) || quiet ? '0' : near ? '0.3' : '1'
    m.el.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px) translate(-50%,-50%)`
  }
  dispose() { this.undo(); this.clear(); this.say.remove(); this.style.remove(); this.hud.root.classList.remove('cg-blocky') }
}

const CSS = /* css */ `
.cg-fill{position:relative;overflow:hidden}.cg-fill:after{content:"";position:absolute;left:0;bottom:0;height:4px;width:100%;transform-origin:left;transform:scaleX(var(--k,0));background:var(--a);transition:transform .4s linear}
.cg.cg-blocky .cg-banner b{line-height:1.16}
.cg.cg-blocky .cg-marks div{transition:opacity .2s linear}
.cg.cg-blocky:not(:has(.cg-screen.on)) .cg-toasts{left:auto;right:calc(24px + env(safe-area-inset-right));top:calc(26px + var(--tr,80px) + env(safe-area-inset-top));bottom:auto;transform:none;width:auto;max-width:min(300px,46vw);justify-items:end;text-align:right}
.cg.cg-blocky.touch:not(:has(.cg-screen.on)) .cg-toasts{right:calc(14px + env(safe-area-inset-right));top:calc(20px + var(--tr,70px) + env(safe-area-inset-top))}
.cg.cg-blocky.touch .cg-toasts div[hidden]{display:none}.cg.cg-blocky.touch .cg-toasts div{padding:8px 14px;border-radius:14px;font-size:14px}
.cg-tell{position:absolute;left:50%;bottom:calc(var(--bc,86px) + 34px);transform:translateX(-50%);z-index:40;pointer-events:none;max-width:min(520px,88vw);padding:10px 18px;border-radius:16px;background:var(--panel,rgba(18,22,30,.86));color:var(--ink,#fff);font-weight:650;font-size:16px;line-height:1.3;text-align:center;box-shadow:var(--shadow)}.cg-tell[hidden]{display:none}.cg-tell.bad{background:#b93830;color:#fff}
.cg-tell.on{animation:cg-nudge .28s ease-out}@keyframes cg-nudge{0%{transform:translateX(calc(-50% - 7px))}40%{transform:translateX(calc(-50% + 5px))}100%{transform:translateX(-50%)}}
.cg.touch .cg-tell{font-size:14.5px;padding:8px 14px}
/* The middle belongs to the steps on a phone, so what a match says stands on the right, and the other words below it. */
@media (max-width:560px){.cg.cg-blocky.touch .cg-say{left:auto;right:calc(14px + env(safe-area-inset-right));transform:none;justify-items:end;top:calc(env(safe-area-inset-top) + 82px)}.cg.cg-blocky.touch .cg-say div{font-size:13px;padding:6px 12px;border-radius:13px;max-width:44vw;text-align:right}.cg.cg-blocky.touch:not(:has(.cg-screen.on)):has(.cg-say div:not([hidden])) .cg-toasts{top:calc(200px + env(safe-area-inset-top))}}
.cg.cg-blocky .cg-pad.on{background:#fff;color:#17191f}.cg.cg-blocky .cg-pad.big.on{background:color-mix(in srgb,var(--a) 78%,#fff);color:var(--ai)}
`
