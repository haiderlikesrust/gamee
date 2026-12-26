import type { Player } from '../engine/players'
import type { SeatX } from '../engine/room'
import type { Ctx } from '../engine/types'
import type { Flight } from './parachute'
import { noises } from './rival'

// A map of a wide land: the land from above, drawn once while the game loads, as a small one in the corner and a
// large one on M. It shows the ring and the next one, the names of the places, the own side, the way of the
// aircraft, whatever the game marks, and where shots have just been heard. Only looks: nothing here decides.

export interface LandMark { x: number; z: number; label?: string; color?: string; /** 'dot' (left out), 'box' for a crate, 'coin' for a place to spend it. */ kind?: 'dot' | 'box' | 'coin'; /** Also in the corner, at its edge when it is far away. */ edge?: boolean }
export interface LandMapOptions {
  /** Side of the square that is drawn, around the middle. */ size: number
  /** Height of the water, false without any. */ water?: number | false
  roads?: readonly { points: readonly (readonly number[])[]; width: number; kind?: string }[]
  houses?: readonly { x: number; z: number; w: number; d: number; turn: number }[]
  trees?: readonly { x: number; z: number }[]
  places?: readonly { name: string; x: number; z: number }[]
  /** Metres from the middle of the corner map to its edge. Default 85. */ range?: number
}
const CSS = /* css */ `
.cg-map.cg-land{width:168px;height:168px;border-radius:3px;box-shadow:0 0 0 1px rgba(255,255,255,.16),0 4px 18px rgba(0,0,0,.35);background:#33474c}.cg.touch .cg-map.cg-land{width:104px;height:104px;pointer-events:auto}
/* On a phone held upright the lines at the top stand beside the map and not on it. */
@media (max-width:560px){.cg.touch .cg-map.cg-land{width:92px;height:92px}.cg.touch:has(.cg-land:not([hidden])) .cg-say{left:calc(50% + 4px)}.cg.touch:has(.cg-land:not([hidden])) .cg-say div{font-size:13px;padding:6px 12px}}
.cg-bigmap{position:absolute;inset:0;display:grid;place-items:center;background:rgba(9,11,12,.5);z-index:3;opacity:0;transition:opacity .12s}.cg-bigmap.on{opacity:1}.cg.touch .cg-bigmap{pointer-events:auto}.cg-bigmap[hidden]{display:none}
/* The map says itself how many are left. */
.cg:has(.cg-bigmap.on) .cg-say,.cg:has(.cg-bigmap.on) .cg-marks{visibility:hidden}
.cg-bigmap div{position:relative;width:min(84vh,94vw);aspect-ratio:1;background:#2c4249;box-shadow:0 0 0 1px rgba(255,255,255,.22),0 18px 60px rgba(0,0,0,.55);border-radius:3px;overflow:hidden}.cg-bigmap canvas{width:100%;height:100%;display:block}
.cg-bigmap p{position:absolute;left:0;right:0;bottom:0;margin:0;padding:22px 16px 10px;font:600 14px Bahnschrift,"DIN Alternate","Roboto Condensed","Arial Narrow","Segoe UI",sans-serif;letter-spacing:.04em;color:#f1efe8;background:linear-gradient(to top,rgba(9,11,12,.78),rgba(9,11,12,0));display:flex;justify-content:space-between;gap:12px}`
let styled = false
const FACE = 'Bahnschrift,"DIN Alternate","Roboto Condensed","Arial Narrow","Segoe UI",sans-serif'
const mix = (a: readonly number[], b: readonly number[], t: number) => a.map((v, i) => v + (b[i]! - v) * Math.min(1, Math.max(0, t)))
const DEEP = [38, 62, 73], SHOAL = [86, 128, 132], SAND = [203, 188, 150], LOW = [126, 137, 88], HIGH = [158, 150, 112], ROCK = [176, 170, 158]

export class LandMap {
  open = false
  /** What the game shows on it. Replace or change it whenever something changes. */ marks: LandMark[] = []
  /** Drawn until it has left. */ flight: Flight | null = null
  /** Said under the large map. */ line = ''
  private readonly land: HTMLCanvasElement; private readonly small: HTMLCanvasElement; private readonly box: HTMLElement; private readonly big: HTMLCanvasElement; private readonly foot: HTMLElement; private t = 0; private readonly k: number
  constructor(private readonly ctx: Ctx, private readonly o: LandMapOptions) {
    if (!styled) { styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s) }
    const el = (ctx.hud as unknown as { el: Record<string, HTMLElement> }).el
    this.small = el.map as HTMLCanvasElement; this.small.classList.add('cg-land'); this.small.width = this.small.height = 336
    this.box = document.createElement('div'); this.box.className = 'cg-bigmap'; this.box.hidden = true; this.box.innerHTML = '<div><canvas width="1" height="1"></canvas><p><span></span><span></span></p></div>'
    el.hud!.appendChild(this.box); this.big = this.box.querySelector('canvas')!; this.foot = this.box.querySelector('p')!
    this.box.addEventListener('pointerdown', (e) => { if (this.open) { e.stopPropagation(); this.toggle(false) } })
    // A finger on the small one opens the large one.
    this.small.onpointerdown = (e) => { if (ctx.input.touch && !this.open) { e.stopPropagation(); this.toggle(true) } }
    const n = ctx.renderer.touch ? 700 : 1024; this.k = n / o.size
    this.land = document.createElement('canvas'); this.land.width = this.land.height = n
    this.draw(n)
    ctx.input.bind('map', { keys: ['KeyM'], pad: [8], touch: 'Map' })
  }
  /** The land from above, with the light from the north-west as on every map. */
  private draw(n: number) {
    const g = this.land.getContext('2d', { willReadFrequently: true }), { o, k } = this, { physics } = this.ctx; if (!g) return
    // Heights on half of the picture's points are enough, the picture smooths them.
    const m = n >> 1, h = new Float32Array((m + 1) * (m + 1)), step = o.size / m, half = o.size / 2, sea = o.water === false ? -1e9 : o.water ?? 0
    for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) { const y = physics.fieldAt(i * step - half, j * step - half); h[j * (m + 1) + i] = Number.isFinite(y) ? y : sea - 9 }
    const small = document.createElement('canvas'); small.width = small.height = m; const s = small.getContext('2d')!, d = s.createImageData(m, m)
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const a = h[j * (m + 1) + i]!, x = (h[j * (m + 1) + i + 1]! - a) / step, z = (h[(j + 1) * (m + 1) + i]! - a) / step, q = (j * m + i) * 4
      let c: number[]
      if (a < sea) c = mix(SHOAL, DEEP, (sea - a) / 3.2)
      else { c = a - sea < 1.6 ? mix(SAND, LOW, (a - sea - 0.9) / 0.7) : mix(LOW, HIGH, (a - sea - 3) / 24); c = mix(c, ROCK, (Math.hypot(x, z) - 0.55) / 0.5); const l = 1 + (x + z) * -0.62; c = c.map((v) => v * Math.min(1.3, Math.max(0.55, l))); if (Math.floor((a - sea) / 4) !== Math.floor((h[j * (m + 1) + i + 1]! - sea) / 4) || Math.floor((a - sea) / 4) !== Math.floor((h[(j + 1) * (m + 1) + i]! - sea) / 4)) c = c.map((v) => v * 0.9) }
      d.data[q] = c[0]!; d.data[q + 1] = c[1]!; d.data[q + 2] = c[2]!; d.data[q + 3] = 255
    }
    s.putImageData(d, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, n, n)
    const X = (x: number) => (x + half) * k
    g.fillStyle = 'rgba(52,72,42,.5)'; for (const t of o.trees ?? []) { g.beginPath(); g.arc(X(t.x), X(t.z), 1.9 * k, 0, 7); g.fill() }
    g.lineCap = g.lineJoin = 'round'
    for (const over of [true, false]) for (const r of o.roads ?? []) { g.strokeStyle = over ? 'rgba(60,54,44,.55)' : r.kind === 'track' ? '#c5b48f' : '#d9d3c4'; g.lineWidth = (r.width + (over ? 1.6 : 0)) * k; g.beginPath(); r.points.forEach((p, i) => (i ? g.lineTo(X(p[0]!), X(p[1]!)) : g.moveTo(X(p[0]!), X(p[1]!)))); g.stroke() }
    for (const b of o.houses ?? []) { g.save(); g.translate(X(b.x), X(b.z)); g.rotate(-b.turn); g.fillStyle = 'rgba(30,26,22,.5)'; g.fillRect((-b.w / 2 + 0.8) * k, (-b.d / 2 + 0.8) * k, b.w * k, b.d * k); g.fillStyle = '#5d5148'; g.fillRect((-b.w / 2) * k, (-b.d / 2) * k, b.w * k, b.d * k); g.fillStyle = '#7b6c60'; g.fillRect((-b.w / 2) * k, (-b.d / 2) * k, b.w * k, (b.d / 2) * k); g.restore() }
  }
  toggle(on = !this.open) {
    this.open = on; this.t = 0
    // Its picture is only there while somebody looks at it: it takes memory, and the largest picture of a page counts as the game's when a game is tested.
    this.big.width = this.big.height = on ? (this.ctx.renderer.touch ? 1000 : 1400) : 1
    if (on) { this.box.hidden = false; requestAnimationFrame(() => this.box.classList.add('on')) } else { this.box.classList.remove('on'); this.box.hidden = true }
    this.ctx.audio.play('click', { volume: 0.4 })
  }
  /** Out of the way: no match is running. */
  hide() { this.small.hidden = true; if (this.open) this.toggle(false) }
  /** Every update of a match. */
  update(dt: number) {
    const { ctx } = this; this.small.hidden = false
    if (ctx.input.pressed('map')) this.toggle()
    if ((this.t -= dt) > 0) return
    this.t = this.open ? 0.033 : 0.05
    const p = this.eye(); if (!p) return
    this.paint(this.small, p.position.x, p.position.z, this.o.range ?? 85, p, false)
    if (this.open) { this.paint(this.big, 0, 0, this.o.size / 2, p, true); const [a, b] = this.foot.children as unknown as [HTMLElement, HTMLElement]; a.textContent = this.line; b.textContent = ctx.input.touch ? 'Tap to close' : ctx.input.device === 'pad' ? '' : 'M closes the map' }
  }
  /** Whose place the map shows: the own one, or that of the one he watches when he is out. */
  private eye(): Player | null { return (this.ctx.room.watched?.player ?? this.ctx.player) as Player | null }
  private paint(c: HTMLCanvasElement, cx: number, cz: number, range: number, me: Player, big: boolean) {
    const g = c.getContext('2d'); if (!g) return
    const { ctx, o, land, k } = this, { room } = ctx, W = c.width, f = W / (range * 2), X = (x: number) => (x - cx) * f + W / 2, Z = (z: number) => (z - cz) * f + W / 2, u = W / (big ? (ctx.input.touch ? 440 : 700) : 168)
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = `rgb(${DEEP.join()})`; g.fillRect(0, 0, W, W)
    g.drawImage(land, (cx - range + o.size / 2) * k, (cz - range + o.size / 2) * k, range * 2 * k, range * 2 * k, 0, 0, W, W)
    const z = room.zone
    if (z && z.hurt > 0) {
      g.fillStyle = 'rgba(104,58,40,.42)'; g.beginPath(); g.rect(0, 0, W, W); g.arc(X(z.x), Z(z.z), Math.max(0, z.r * f), 0, Math.PI * 2, true); g.fill('evenodd')
      g.strokeStyle = '#ffb27a'; g.lineWidth = 2 * u; g.beginPath(); g.arc(X(z.x), Z(z.z), Math.max(0, z.r * f), 0, 7); g.stroke()
    }
    if (z) { g.setLineDash([6 * u, 4 * u]); g.strokeStyle = '#ffffff'; g.lineWidth = 1.6 * u; g.beginPath(); g.arc(X(z.next.x), Z(z.next.z), Math.max(1, z.next.r * f), 0, 7); g.stroke(); g.setLineDash([]) }
    const fl = this.flight
    if (fl?.open) { const a = fl.o.from, b = fl.o.to; g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.4 * u; g.setLineDash([3 * u, 5 * u]); g.beginPath(); g.moveTo(X(a[0]), Z(a[1])); g.lineTo(X(b[0]), Z(b[1])); g.stroke(); g.setLineDash([]) }
    g.textAlign = 'center'; g.textBaseline = 'middle'
    const say = (t: string, x: number, y: number, px: number, color = '#fff') => { g.font = `600 ${px * u}px ${FACE}`; g.lineWidth = 3.4 * u; g.strokeStyle = 'rgba(14,16,16,.75)'; g.strokeText(t, x, y); g.fillStyle = color; g.fillText(t, x, y) }
    if (big) for (const q of o.places ?? []) say(q.name.toUpperCase(), X(q.x), Z(q.z), 13)
    const at = (x: number, y: number, edge?: boolean): [number, number] | null => { const m = 9 * u; if (x > m && y > m && x < W - m && y < W - m) return [x, y]; if (!edge) return null; return [Math.min(W - m, Math.max(m, x)), Math.min(W - m, Math.max(m, y))] }
    for (const m of this.marks) {
      const q = at(X(m.x), Z(m.z), m.edge); if (!q) continue
      const r = (big ? 6 : 4.6) * u; g.fillStyle = m.color ?? '#fff'; g.strokeStyle = 'rgba(14,16,16,.8)'; g.lineWidth = 1.6 * u; g.beginPath()
      if (m.kind === 'box') g.rect(q[0] - r, q[1] - r, r * 2, r * 2); else if (m.kind === 'coin') { g.moveTo(q[0], q[1] - r * 1.25); g.lineTo(q[0] + r * 1.25, q[1]); g.lineTo(q[0], q[1] + r * 1.25); g.lineTo(q[0] - r * 1.25, q[1]); g.closePath() } else g.arc(q[0], q[1], r * 0.8, 0, 7)
      g.fill(); g.stroke(); if (big && m.label) say(m.label, q[0], q[1] + 13 * u, 11, m.color)
    }
    // Shots nearby: a red spot that fades, at the edge when they come from further away.
    const now = ctx.time.now; for (const n of noises(ctx)) { const age = now - n.t, d = Math.hypot(n.at.x - me.position.x, n.at.z - me.position.z); if (n.by === me || age > 1.6 || age < 0 || d > 130) continue; const q = at(X(n.at.x), Z(n.at.z), true)!; g.globalAlpha = 1 - age / 1.6; g.fillStyle = '#ff5a42'; g.beginPath(); g.arc(q[0], q[1], (big ? 6 : 5) * u, 0, 7); g.fill(); g.globalAlpha = 1 }
    for (const s of room.seats as readonly SeatX[]) { if (s.me || s.side !== room.me.side || !s.player || s.out || room.seats.length < 2) continue; const q = at(X(s.player.position.x), Z(s.player.position.z), true)!; this.arrow(g, q[0], q[1], s.player.yaw, u * 0.85, s.color) }
    const q = at(X(me.position.x), Z(me.position.z), true)!; this.arrow(g, q[0], q[1], me.yaw, u * (big ? 1.25 : 1), '#ffffff')
    if (!big) say('N', W / 2, 9 * u, 10, 'rgba(255,255,255,.85)')
  }
  private arrow(g: CanvasRenderingContext2D, x: number, y: number, yaw: number, u: number, color: string) { g.save(); g.translate(x, y); g.rotate(Math.PI - yaw); g.beginPath(); g.moveTo(0, -8 * u); g.lineTo(5.4 * u, 6 * u); g.lineTo(0, 3.2 * u); g.lineTo(-5.4 * u, 6 * u); g.closePath(); g.fillStyle = color; g.strokeStyle = 'rgba(12,14,14,.9)'; g.lineWidth = 2 * u; g.stroke(); g.fill(); g.restore() }
}
/** The map of a wide land. In setup, after the land stands. */
export const landMap = (ctx: Ctx, o: LandMapOptions) => new LandMap(ctx, o)
