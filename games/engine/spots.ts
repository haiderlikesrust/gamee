import * as THREE from 'three'
import { tape } from './tape'
import { askSpot } from './coin'
import { shade, toColor, type Vec3 } from './math'
import type { Collider } from './physics'
import { Vehicle } from './players'
import { pickBox, rayBox } from './pointer'
import { sculpt } from './sculpt'
import type { Ctx } from './types'

// Stands where a player can open a pack of collectible cards. The page around the
// game shows the pack, its price and its odds, and sells it. A game only says where
// the stand is. It never learns what was in a pack, so luck cannot turn into points.

export interface StandOptions {
  /** On the floor, away from the way to the goal. */
  at: Vec3 | THREE.Vector3
  /** Which way the front looks, in radians. 0 is +Z. */
  turn?: number
  scale?: number
}
export interface Stand { readonly object: THREE.Group; readonly position: THREE.Vector3 }
/** ok: a player can use it, on foot or, where nobody walks, by pressing it. Everything else tells the AI builder what is wrong. */
type Place = 'ok' | 'floating' | 'blocked' | 'cut-off' | 'no-walker' | 'out-of-view' | 'unknown'
interface Placed extends Stand { id: string; state: Place; title: string; collider: Collider; write(title: string): void; sign: THREE.CanvasTexture }

/** Metres from the middle of the stand. */
const REACH = 2.3
/** Tried in this order. E means something else in some games, a parry for example, and that must never open a pack. */
const KEYS = ['KeyE', 'KeyV', 'KeyB', 'KeyO', 'KeyU', 'KeyN']
/** The small button left of the middle. Every other one fights, jumps or drives in some game. */
const PAD = 8
const [W, H, D] = [1.3, 2.3, 0.7]
const V = new THREE.Vector3(), OUT = new THREE.Vector3()

export class Spots {
  private list: Placed[] = []
  private near: Placed | null = null
  private ready = false
  private key = ''; private keysAt = -1; private device = ''
  private wanted = false; private padDown = true
  private checked = false; private checkAt = 0.5
  /** When a person last let go of the mouse or the screen. Code can move the pointer too, and that must never open a pack. */
  private pressedAt = -Infinity

  constructor(private ctx: Ctx) {
    ctx.coin.on('change', () => this.refresh())
    // Not an action of ctx.input: a game can press those itself, or move them to a key the player holds anyway.
    addEventListener('keydown', (e) => { if (e.isTrusted && !e.repeat && !e.metaKey && !e.ctrlKey && this.near && e.code === this.key && ctx.input.enabled) this.wanted = true })
    addEventListener('pointerup', (e) => { if (tape.trusted(e) && e.button === 0) this.pressedAt = performance.now() }, true)
  }

  /**
   * Puts the stand of a pack spot into the world. It shows only while the creator has the spot switched on.
   * A second call with the same id moves it.
   */
  add = (id: string, o: StandOptions): Stand => {
    if (typeof id !== 'string' || !o?.at) throw new Error('ctx.spot(id, { at }) needs the id of the pack spot and a place for it')
    const { ctx } = this, at = o.at instanceof THREE.Vector3 ? o.at.clone() : new THREE.Vector3(...o.at), k = o.scale ?? 1
    if (!Number.isFinite(at.x + at.y + at.z)) throw new Error(`ctx.spot("${id}"): at must be three numbers, not ${at.toArray().join(', ')}`)
    this.remove(id)
    const { object, write, sign } = this.build()
    object.position.copy(at); object.rotation.y = o.turn ?? 0; object.scale.setScalar(k)
    ctx.scene.add(object)
    const collider = ctx.physics.add({ at, size: [W * k, H * k, D * k], turn: o.turn ?? 0, tag: 'metal' })
    const p: Placed = { id, state: 'unknown', title: '', object, position: object.position, collider, write, sign }
    this.list.push(p); this.checked = false; this.tell()
    if (this.ready) this.refresh()
    return p
  }

  /** The level is finished. Before that the page has not said which spots are on, and the stands count as solid, so the walking grid goes round them. */
  start() { this.ready = true; this.refresh() }

  /** Lets the playtest say which stands the level really has, and what is wrong with them. */
  private tell() { this.ctx.hud.root.dataset.spots = this.list.map((p) => `${p.id}:${p.state}`).join(' ') }

  /** Nobody walks or drives: a valley seen from above, a table. There a stand is pressed where it stands. */
  private get byHand() { return !this.ctx.player && !this.ctx.drive.vehicle }
  /** The stand under the pointer, if nothing is in front of it. */
  private pointed(): Placed | null {
    const p = this.ctx.pointer
    if (!p.present || p.kind === 'bot') return null
    // What a stand stands behind hides it, but not the box of the stand itself: a game may lean it back.
    const hit = p.hit, over = hit && !this.list.some((s) => s.collider === hit.collider) ? hit.distance : Infinity
    let best: Placed | null = null, near = over + 0.6 * (this.list[0]?.object.scale.x ?? 1)
    for (const s of this.list) {
      if (!s.object.visible) continue
      s.object.updateWorldMatrix(true, false)
      const d = rayBox(p.ray, s.object.matrixWorld, pickBox(s.object), p.metres(p.kind === 'touch' ? 14 : 3, s.position.distanceTo(p.ray.origin)))
      if (d < near) { near = d; best = s }
    }
    return best
  }

  /** Once per run, when the player stands in the level. Where nobody walks it goes on until the camera has seen every stand. */
  private check() {
    const { player, physics, navGrid, drive, camera } = this.ctx, byHand = this.byHand
    for (const p of this.list) {
      if (byHand) {
        p.object.updateWorldMatrix(true, false); V.set(0, H / 2, 0).applyMatrix4(p.object.matrixWorld).project(camera)
        if (p.state !== 'ok') p.state = Math.abs(V.x) < 0.98 && Math.abs(V.y) < 0.98 && V.z < 1 ? 'ok' : 'out-of-view'
        continue
      }
      const { position: at, object } = p, reach = D * object.scale.x * 0.5 + 0.75
      const x = at.x + Math.sin(object.rotation.y) * reach, z = at.z + Math.cos(object.rotation.y) * reach, y = physics.groundAt(x, z, at.y + 0.7)
      p.state = !player || player instanceof Vehicle || drive.vehicle ? 'no-walker'
        : Math.abs(y - at.y) > 0.7 ? 'floating'
        : physics.sphereContact(V.set(x, y + 1, z), 0.35) ? 'blocked'
        : navGrid && !navGrid.dir(V.set(x, y, z), OUT) ? 'cut-off' : 'ok'
    }
    this.checked = !byHand || this.list.every((p) => p.state === 'ok')
    this.tell()
  }

  private remove(id: string) {
    const i = this.list.findIndex((p) => p.id === id), p = this.list[i]
    if (!p) return
    this.list.splice(i, 1); this.tell()
    if (this.near === p) this.leave()
    p.object.removeFromParent(); p.collider.remove(); p.sign.dispose()
    p.object.traverse((x) => { if (x instanceof THREE.Mesh) x.geometry.dispose() })
  }

  private refresh() {
    if (!this.ready) return
    for (const p of this.list) {
      const s = this.ctx.coin.spots.find((x) => x.id === p.id && x.place === 'world')
      p.object.visible = p.collider.enabled = s !== undefined
      if (s && s.title !== p.title) { p.title = s.title; p.write(s.title); if (this.near === p) this.near = null }
    }
  }

  /** Before the game's own update, so the same key press does not also open a door. */
  step() {
    const { player, hud, input, run, bot, coin, drive } = this.ctx, byHand = this.byHand && run.active && this.list.some((p) => p.object.visible)
    let best: Placed | null = byHand ? this.pointed() : null, d = REACH
    if (run.active && player && !player.dead && player.enabled && !(player instanceof Vehicle) && !drive.vehicle) {
      for (const p of this.list) { if (!p.object.visible) continue; const x = p.position.distanceTo(player.position) - (p.object.scale.x - 1) * 0.6; if (x < d) { d = x; best = p } }
    }
    // The path finder needs a moment to know where the player is.
    if (!this.checked && this.list.length && run.active && this.ctx.time.now > this.checkAt) { this.checkAt = this.ctx.time.now + 0.5; this.check() }
    if (!best) { if (this.near) this.leave(); return }
    if (best !== this.near || input.changes !== this.keysAt || input.device !== this.device) {
      const { id, title } = best
      if (best !== this.near) { this.wanted = false; this.padDown = true }
      this.near = best; this.keysAt = input.changes; this.device = input.device; this.key = input.freeKey(KEYS, ['interact'])
      // A finger presses the stand itself.
      if (!byHand || !input.touch) hud.hold(title, this.key.slice(3), () => askSpot(coin, id))
    }
    // The game does not get this press as well.
    if (byHand) { const p = this.ctx.pointer; if (p.tapped && p.kind !== 'pad' && performance.now() - this.pressedAt < 500) { p.tapped = false; this.wanted = true } }
    if (input.device === 'pad') { const down = navigator.getGamepads().some((p) => p?.mapping === 'standard' && p.buttons[PAD]?.pressed); if (down && !this.padDown) this.wanted = true; this.padDown = down }
    if (!this.wanted) return
    this.wanted = false
    // Only a person can ask for a pack.
    if (bot.active) return
    if (this.key === 'KeyE') input.take('interact')
    askSpot(coin, best.id)
  }
  private leave() { this.near = null; this.ctx.hud.hold(null) }
  /** A new run starts. */
  reset() { this.leave(); this.checked = false; this.checkAt = 0.5 }

  private build() {
    const { palette } = this.ctx.world, glow = palette.glow, body = shade(palette.main, -0.08), dark = '#23262e'
    // Realistic light is dim in places, and paint there is dull. So the sign shines by itself, light on dark, and the box is sheet metal.
    const lit = this.ctx.manifest.look === 'real'
    const backs = [palette.trim, glow, palette.main]
    const object = sculpt({ surface: lit ? 'panel' : 'plain', rough: 0.48, metal: 0.15 })
      .box([W, 0.14, D], { at: [0, 0.07, 0], color: dark })
      .box([W - 0.08, 1.86, D - 0.2], { at: [0, 1.05, -0.08], color: body, round: 0.05 })
      // Window with a frame around it, so the cards sit inside.
      .box([0.98, 0.94, 0.03], { at: [0, 1.32, 0.175], color: dark, rough: 0.9 })
      .box([0.12, 1.08, 0.2], { at: [-0.55, 1.32, 0.24], color: body })
      .box([0.12, 1.08, 0.2], { at: [0.55, 1.32, 0.24], color: body })
      .box([W - 0.06, 0.12, 0.3], { at: [0, 0.79, 0.24], color: glow })
      .box([0.94, 0.05, 0.06], { at: [0, 1.79, 0.26], color: '#fff3d6', glow: 2.2 })
      // Tray.
      .box([0.62, 0.22, 0.05], { at: [0, 0.44, 0.17], color: dark })
      .box([0.7, 0.06, 0.18], { at: [0, 0.32, 0.22], color: glow })
      // Blank cards in a fan. What is in a pack is never shown in a game.
      .group({ at: [0, 1.06, 0.24] }, (s) => {
        backs.forEach((color, i) => {
          const a = (1 - i) * 0.3
          s.group({ at: [0, 0, i === 1 ? 0.03 : i * 0.008], rot: [0, 0, a] }, () => {
            s.box([0.35, 0.49, 0.014], { at: [0, 0.27, 0], color: '#f6f1e6', rough: 0.6, metal: 0, round: 0.006 })
            s.box([0.29, 0.43, 0.006], { at: [0, 0.27, 0.009], color, rough: 0.5, metal: 0, glow: 0.35, round: 0.002 })
            s.torus(0.075, 0.012, { at: [0, 0.27, 0.014], color: '#f6f1e6', metal: 0 })
          })
        })
      })
      .box([W, 0.36, 0.24], { at: [0, 2.1, 0.14], color: lit ? dark : glow, round: 0.05 })
      .mesh()
    const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 256
    const sign = new THREE.CanvasTexture(canvas); sign.colorSpace = THREE.SRGBColorSpace; sign.anisotropy = 8
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, (W - 0.1) / 4), new THREE.MeshStandardMaterial({ map: sign, transparent: true, roughness: 0.6, ...(lit && { emissive: '#ffffff', emissiveMap: sign, emissiveIntensity: 0.7 }) }))
    face.position.set(0, 2.1, 0.264); object.add(face)
    const c = toColor(glow), ink = lit ? '#ffdfa0' : 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.22 ? '#1d1a14' : '#ffffff'
    const write = (title: string) => {
      const g = canvas.getContext('2d')!
      g.clearRect(0, 0, 1024, 256); g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'
      let px = 150; const font = () => { g.font = `800 ${px}px ui-rounded, "Segoe UI", system-ui, sans-serif` }
      font(); const w = g.measureText(title).width; if (w > 960) { px *= 960 / w; font() }
      g.fillText(title, 512, 134); sign.needsUpdate = true
    }
    return { object, write, sign }
  }
}
