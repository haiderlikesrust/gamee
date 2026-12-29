import { Canopies, sail, smokeColumn, sound, surface, THREE } from '@ploot/engine'
import manifest from './manifest.json'

/** Whether a crate can come down there: nothing but sky above it, and room to walk around it. */
export function open(ctx, x, z) {
  const y = Math.max(0, ctx.physics.fieldAt(x, z))
  if (ctx.physics.groundAt(x, z, y + 60) > y + 0.7) return false
  return !ctx.physics.overlap(new THREE.Vector3(x, y + 1.6, z), 2.6, ['world', 'prop']).some((c) => c.solid && c.kind !== 'field' && c.pos.y + c.height > y + 0.7)
}

// A supply crate that comes down under a canopy where everybody sees it. When and
// where follows from the clock and the dice of the match, so nobody has to be told.

const HIGH = 118, FALL = 19
export class Crate {
  /** at: seconds of the match clock at which it lands. things: what lies in it, shut until then. */
  constructor(ctx, ways, { x, z, at, things }) {
    this.ctx = ctx; this.ways = ways; this.x = x; this.z = z; this.at = at; this.things = things; this.y = Math.max(0, ctx.physics.fieldAt(x, z)); this.landed = this.opened = false
    this.object = box(); this.object.name = 'supply-crate'; this.object.position.set(x, this.y + HIGH, z); this.turn = this.object.rotation.y = (x + z) % 3; this.object.visible = false
    this.cloth = canopy(); this.object.add(this.cloth)
    ctx.scene.add(this.object)
    ctx.run.own({ dispose: () => { this.object.removeFromParent(); this.cloth.geometry.dispose(); this.off?.() } })
  }
  /** It is on its way or lies there with something in it. */
  get shows() { return this.object.visible && this.things.some((t) => !t.gone) }
  update() {
    const { ctx, object: o } = this, left = this.at - ctx.time.now
    if (left > FALL) return null
    if (!o.visible) { o.visible = true; return 'comes' }
    if (!this.landed) {
      o.position.y = this.y + Math.max(0, (left / FALL) * HIGH); o.rotation.z = Math.sin(ctx.time.now * 0.8) * 0.06 * Math.min(1, left)
      // By the clock and not by the pictures: what it is on one screen when it lands, it is on every screen.
      o.rotation.y = this.turn - Math.max(0, left) * 0.12
      if (left > 0) return null
      this.lands(); return 'landed'
    }
    if (this.cloth.visible) { const k = (ctx.time.now - this.at) / 1.6; this.cloth.scale.set(1.25, 1.25 * Math.max(0.02, 1 - k), 1.25); this.cloth.position.z = -k * 1.6; if (k > 1) this.cloth.visible = false }
    if (!this.opened && this.things.some((t) => t.gone)) { this.opened = true; return 'opened' }
    return null
  }
  lands() {
    const { ctx, object: o, x, z, y } = this
    this.landed = true; o.position.y = y; o.rotation.z = 0
    for (const t of this.things) t.shut = false
    sound(ctx, 'blast-far', { at: o.position, volume: 0.6 }); sound(ctx, 'hit-wood', { at: o.position, volume: 1.4, pitch: 0.6 }); ctx.fx.dust(o.position, 4)
    const c = ctx.physics.add({ kind: 'box', at: [x, y, z], size: [2.1, 1.35, 1.35], turn: o.rotation.y, tag: 'wood' }), back = this.ways.put(x, z, 1.1)
    // Grey smoke with a breath of the colour of the game. The column asks for the density of each puff, the lowest first:
    // at the landing only the foot of it stands there, and from then on it climbs.
    let puffs = 0, rises = false
    const smoke = smokeColumn(ctx, { at: [x + 1.4, y, z + 0.6], height: 62, width: 9, color: new THREE.Color(manifest.theme.accent).lerp(new THREE.Color('#a3a39f'), 0.93), get density() { return rises ? 0.75 : 0.62 * Math.max(0, 1 - puffs++ / 13) ** 1.4 } })
    rises = true
    this.off = () => { ctx.physics.remove?.(c); back(); smoke.stop() }
  }
}
function canopy() { const m = new THREE.Mesh(sail(), Canopies.cloth(manifest.theme.accent)); m.scale.setScalar(1.25); m.castShadow = true; return m }
/** Call it in setup: a hidden one, so that its shaders are ready before the first comes down. */
export function prepareCrates(ctx) { const o = box(); o.add(canopy()); o.visible = false; ctx.scene.add(o) }
/** Planks in a steel frame, with a belt in the colour of the game. */
function box() {
  const g = new THREE.Group(), wood = surface('wood', { tint: '#9a7f58', wear: 0.4, space: 'object' }), steel = surface('metal-painted', { tint: '#3d4648', wear: 0.5, space: 'object' }), belt = new THREE.MeshStandardMaterial({ color: manifest.theme.accent, roughness: 0.7 })
  const add = (w, h, d, x, y, z, m) => { const s = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); s.position.set(x, y, z); s.castShadow = s.receiveShadow = true; g.add(s) }
  add(2, 1.15, 1.25, 0, 0.7, 0, wood)
  for (const x of [-0.98, 0.98]) for (const z of [-0.6, 0.6]) add(0.12, 1.3, 0.12, x, 0.68, z, steel)
  for (const y of [0.08, 1.28]) { for (const z of [-0.6, 0.6]) add(2.1, 0.1, 0.12, 0, y, z, steel); for (const x of [-0.98, 0.98]) add(0.12, 0.1, 1.3, x, y, 0, steel) }
  for (const x of [-0.5, 0.5]) add(0.16, 1.2, 1.29, x, 0.7, 0, belt)
  return g
}
