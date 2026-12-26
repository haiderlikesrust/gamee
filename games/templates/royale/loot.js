import { gun, Rng, THREE, wide } from '@ploot/engine'
import { GRADES, GUNS, KINDS, nameOf, statsOf, valueOf } from './guns.js'
import { PLACES } from './land.js'

// What lies around: where, what it is this time, how it looks and who takes it. The
// list is the same on every screen, because it follows from the dice of the match.
// Taking something is a message, so the first one who grabs it has it everywhere.

/** Things that are no gun. most: how many somebody carries. */
export const THINGS = {
  ammo: { name: 'Ammunition', color: '#d9c98a' }, vest: { name: 'Vest', color: '#d5d9dc', shield: 50 }, armour: { name: 'Heavy vest', color: '#62b4ee', shield: 100 },
  kit: { name: 'Bandage', color: '#e07a68', most: 5 }, grenade: { name: 'Grenade', color: '#a9c08a', most: 3 },
}
const BAG = ['gun', 'gun', 'ammo', 'gun', 'kit', 'gun', 'vest', 'gun', 'ammo', 'kit', 'gun', 'grenade', 'gun', 'vest', 'kit', 'ammo'], REACH = 1.9

/** Places where something can lie: on the floors of houses, at the props around them, and here and there on the way. Always the same ones. */
export function spotsOf(island) {
  const { ways, land, houses } = island, rng = new Rng(77), out = []
  const place = (x, z) => PLACES.find((p) => Math.hypot(x - p.at[0], z - p.at[1]) < p.radius + 6)
  const add = (x, y, z, inside) => {
    const low = Math.abs(y - land.height(x, z)) < 1.2, q = low && !ways.free(x, z) && ways.near(x, z, 1.6); if (q) { x = q.x; z = q.z }
    const p = place(x, z); if (out.some((o) => Math.hypot(o.x - x, o.z - z) < 1.1 && Math.abs(o.y - y) < 1.5)) return; out.push({ x, y, z, inside, place: p?.id ?? '', worth: p?.worth ?? (inside ? 0.4 : 0.15), free: low && ways.free(x, z) })
  }
  for (const h of houses) for (const r of h.rooms) { const [x, y, z] = r.at; add(x, y, z, true) }
  for (const p of PLACES) for (let i = 0, n = Math.round(p.radius / 3.2); i < n; i++) { const q = ways.point(rng, p.at[0], p.at[1], 3, p.radius); if (q) add(q.x, land.height(q.x, q.z), q.z, false) }
  for (let i = 0; i < 26; i++) { const q = ways.point(rng, 0, 0, 20, 190); if (q && !place(q.x, q.z)) add(q.x, land.height(q.x, q.z), q.z, false) }
  return out
}

/** What lies there in this match. rng is the same on every screen. */
export function deal(ctx, spots, amount) {
  const { rng } = ctx, bags = new Map(), bare = new Map(), empty = [], next = (id) => { let b = bags.get(id); if (!b?.length) bags.set(id, (b = rng.shuffle([...BAG]))); return b.pop() }, sum = KINDS.reduce((a, k) => a + GUNS[k].often, 0), things = []
  const kind = () => { let r = rng.next() * sum; for (const k of KINDS) if ((r -= GUNS[k].often) <= 0) return k; return 'rifle' }
  for (const s of rng.shuffle([...spots])) {
    if (rng.next() > amount * (s.inside ? 0.86 : 0.7)) { empty.push(s); continue }
    let what = next(s.place || 'out'), grade = 0
    if (what === 'gun') { const r = rng.next(); grade = r < 0.02 + s.worth * 0.2 ? 2 : r < 0.18 + s.worth * 0.55 ? 1 : 0; what = kind() } else if (what === 'vest' && rng.next() < s.worth * 0.6) what = 'armour'
    things.push(thing(what, grade, s.x, s.y, s.z, { free: s.free }))
    if (GUNS[what] && s.free) bare.set(s.place, (bare.get(s.place) ?? 0) + 1)
  }
  // Whoever lands at a place finds a gun there: two at least lie where everybody can walk to.
  for (const p of PLACES) for (const s of empty.filter((q) => q.free && q.place === p.id).slice(0, Math.max(0, 2 - (bare.get(p.id) ?? 0)))) things.push(thing(kind(), 0, s.x, s.y, s.z))
  return things
}
const thing = (what, grade, x, y, z, more = {}) => ({ what, grade, x, y, z, turn: (x * 7.3 + z * 3.1) % 6.28, gone: false, shut: false, free: true, ammo: undefined, left: undefined, ...more })
const colorOf = (t) => (GUNS[t.what] ? GRADES[t.grade].color : THINGS[t.what].color)
export const nameOfThing = (t) => (GUNS[t.what] ? nameOf(t.what, t.grade) : THINGS[t.what].name)

/** Everything on the ground in this match, and what somebody may do with it. */
export function createLoot(ctx, things, { onTake }) {
  const { room, player: p } = ctx, ways = wide(ctx), looks = new Looks(ctx, things), bags = new Map()
  /** What a computer carries. */
  const bagOf = (s) => { let b = bags.get(s.n); if (!b) bags.set(s.n, (b = { grade: 0, kits: 0 })); return b }
  room.on('take', (i, who) => { const t = things[i]; if (!t || t.gone) return; t.gone = true; looks.dirty = true; onTake(t, who, bagOf(who)) })
  // Whoever is beaten, or takes another gun, leaves what he had.
  // free: a computer gets there. What falls on a roof is only for people.
  room.on('lay', (list) => { for (const [what, grade, ammo, left, x, y, z] of list) if (GUNS[what] || THINGS[what]) things.push(thing(what, Math.min(2, Math.max(0, grade | 0)), x, y, z, { ammo, left, free: Math.abs(y - ctx.physics.fieldAt(x, z)) < 1.3 && !!ways.near(x, z, 1) })); looks.dirty = true })
  let ask = 0
  return {
    things, bagOf, looks,
    /** Lays things around a place: [what, grade, ammo, left]. */
    lay(list, at, as) {
      const all = list.map(([what, grade, ammo, left], i) => { const a = i * 2.4 + 0.6, r = list.length > 1 ? 0.75 : 0.4, x = at.x + Math.sin(a) * r, z = at.z + Math.cos(a) * r, y = Math.max(0, ctx.physics.groundAt(x, z, at.y + 1.2)); return [what, grade, ammo, left, ...[x, y, z].map((v) => Math.round(v * 100) / 100)] })
      if (all.length) room.send('lay', all, as ? { as } : {})
    },
    take(t) { if (ask > 0) return false; ask = 0.25; room.send('take', things.indexOf(t)); return true },
    /** What a computer would go for from where it stands. */
    finds(s, at) {
      const q = s.player, own = room.nameOf(q), bag = bagOf(s), has = valueOf(own, bag.grade), out = []
      for (const t of things) {
        if (t.gone || t.shut || !t.free || Math.abs(t.x - at.x) > 90 || Math.abs(t.z - at.z) > 90) continue
        const worth = worthOf(t, has, q, bag); if (worth > 0) out.push({ x: t.x, y: t.y, z: t.z, worth })
      }
      return out
    },
    update(dt) {
      ask -= dt; looks.update(dt)
      // Computers take what they stand at, when it is of use to them.
      for (const s of room.seats) {
        const q = s.player; if (!s.bot || !q || q.dead || !q.grounded || !room.mine(s)) continue
        const bag = bagOf(s), own = room.nameOf(q), has = valueOf(own, bag.grade)
        if ((bag.wait = (bag.wait ?? 0) - dt) > 0) continue
        for (let i = 0; i < things.length; i++) { const t = things[i]; if (t.gone || t.shut || Math.abs(t.x - q.position.x) > 1.3 || Math.abs(t.z - q.position.z) > 1.3 || Math.abs(t.y - q.position.y) > 1.4 || worthOf(t, has, q, bag) <= 0) continue; bag.wait = 0.5; room.send('take', i, { as: s }); break }
      }
    },
    /** The thing under his feet that he may want, the closest first. */
    near(want) { let best = null, far = REACH; for (const t of things) { if (t.gone || t.shut) continue; const d = Math.hypot(t.x - p.position.x, t.z - p.position.z); if (d < far && Math.abs(t.y - p.position.y) < 1.5 && want(t, d)) { far = d; best = t } } return best },
  }
}
/** What a thing is worth to a computer: nothing when it has as good. */
function worthOf(t, has, q, bag) {
  if (GUNS[t.what]) { const v = valueOf(t.what, t.grade); return v > has + 0.24 ? (has ? 0.5 + (v - has) : 2 + v * 0.35) : 0 }
  if (!has) return 0
  if (t.what === 'vest' || t.what === 'armour') return THINGS[t.what].shield > q.shield + 15 ? 1.2 + t.grade : 0
  return t.what === 'kit' && bag.kits < 3 ? 0.8 : 0
}

// ---- How it looks -----------------------------------------------------------------

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), E = new THREE.Euler(0, 0, 0, 'YXZ'), C = new THREE.Color(), MOST = 40, FAR = 46
/** One draw call for every kind of thing, only for those that are close. A light in its colour shows from further away what lies there. */
class Looks {
  constructor(ctx, things, stays = false) {
    this.ctx = ctx; this.things = things; this.dirty = true; this.t = 0; this.x = this.z = 1e9
    this.many = Object.fromEntries([...KINDS, ...Object.keys(THINGS)].map((k) => [k, this.make(k)]))
    const beam = new THREE.CylinderGeometry(0.035, 0.05, 1, 6, 1, true).translate(0, 0.5, 0), disc = new THREE.RingGeometry(0.16, 0.62, 28).rotateX(-Math.PI / 2)
    this.beams = this.glow(beam, 0.5, (y) => 1 - y); this.discs = this.glow(disc, 0.34, null)
    if (stays) { for (const m of [...Object.values(this.many), this.beams, this.discs]) { m.count = 1; m.visible = false }; return }
    ctx.run.own({ dispose: () => { for (const m of [...Object.values(this.many), this.beams, this.discs]) { m.removeFromParent(); m.dispose() } beam.dispose(); disc.dispose() } })
  }
  make(k) {
    const g = GUNS[k] ? gunShape(k) : shapeOf(k), m = new THREE.InstancedMesh(g.geometry, g.material, MOST)
    m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.name = `loot ${k}`; this.ctx.scene.add(m)
    return m
  }
  glow(geometry, opacity, fade) {
    if (fade) { const p = geometry.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) c.fill(fade(p.getY(i)), i * 3, i * 3 + 3); geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)) }
    const m = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexColors: !!fade, fog: false, toneMapped: false }), 160)
    m.count = 0; m.frustumCulled = false; m.renderOrder = 3; m.setColorAt(0, C.set('#fff')); this.ctx.scene.add(m)
    return m
  }
  update(dt) {
    const c = this.ctx.camera.position; this.t -= dt
    if (this.t > 0 && !this.dirty) return
    if (!this.dirty && Math.hypot(c.x - this.x, c.z - this.z) < 2.5) return
    this.t = 0.25; this.dirty = false; this.x = c.x; this.z = c.z
    const count = Object.fromEntries(Object.keys(this.many).map((k) => [k, 0])); let n = 0
    for (const t of this.things) {
      if (t.gone || t.shut) continue
      const d = Math.hypot(t.x - c.x, t.z - c.z); if (d > 75 || Math.abs(t.y - c.y) > 60) continue
      const isGun = !!GUNS[t.what]
      if (n < 160) { const high = t.grade === 2 || t.what === 'armour' ? 1.7 : 1; M.compose(P.set(t.x, t.y + 0.03, t.z), Q.identity(), S.set(1, 1, 1)); this.discs.setMatrixAt(n, M); M.compose(P, Q, S.set(1, high, 1)); this.beams.setMatrixAt(n, M); C.set(colorOf(t)); this.discs.setColorAt(n, C); this.beams.setColorAt(n, C); n++ }
      if (d > FAR || count[t.what] >= MOST) continue
      if (isGun) Q.setFromEuler(E.set(0, t.turn, Math.PI / 2)); else Q.setFromEuler(E.set(0, t.turn, 0))
      M.compose(P.set(t.x, t.y + (isGun ? 0.07 : 0.01), t.z), Q, S.set(1, 1, 1)); this.many[t.what].setMatrixAt(count[t.what]++, M)
    }
    for (const [k, m] of Object.entries(this.many)) { m.count = count[k]; m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true }
    for (const m of [this.beams, this.discs]) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true }
  }
}
/** Call it in setup: one of everything, hidden and without size, and a gun as people carry it. Their shaders are built while the game loads, not in the first second of a match. */
export function prepareLoot(ctx) { new Looks(ctx, [], true); const g = gun('rifle').object; g.visible = false; ctx.scene.add(g) }
/** A gun as one shape, the same that people hold. */
function gunShape(kind) { let mesh = null; gun(kind).object.traverse((o) => { if (o.isMesh && !mesh) mesh = o }); return mesh }

const shapes = new Map()
/** Small things from a few boxes: a chest, a vest, a roll of bandage, a grenade. */
function shapeOf(kind) {
  let s = shapes.get(kind); if (s) return s
  const parts = [], box = (w, h, d, x, y, z, color, turn = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateY(turn); g.translate(x, y, z); parts.push([g, color]) }, tube = (r, h, x, y, z, color, lie) => { const g = new THREE.CylinderGeometry(r, r, h, 14); if (lie) g.rotateZ(Math.PI / 2); g.translate(x, y, z); parts.push([g, color]) }
  if (kind === 'ammo') { box(0.42, 0.2, 0.24, 0, 0.1, 0, '#4f5a3a'); box(0.44, 0.05, 0.26, 0, 0.215, 0, '#414b30'); box(0.13, 0.03, 0.03, 0, 0.255, 0, '#22241f'); box(0.2, 0.08, 0.005, 0, 0.11, 0.122, '#c9b36a') }
  if (kind === 'vest' || kind === 'armour') { const c = kind === 'vest' ? '#5a5f4c' : '#3c464f', d = kind === 'vest' ? '#484d3c' : '#2c343b'; box(0.44, 0.13, 0.5, 0, 0.075, 0, c); box(0.34, 0.05, 0.34, 0, 0.16, 0.03, d); for (const k of [-1, 1]) { box(0.09, 0.09, 0.2, k * 0.14, 0.09, -0.33, c); box(0.11, 0.05, 0.12, k * 0.11, 0.2, 0.09, c) } if (kind === 'armour') box(0.26, 0.05, 0.1, 0, 0.2, -0.09, '#6b7680') }
  if (kind === 'kit') { box(0.32, 0.16, 0.24, 0, 0.08, 0, '#d9d5cb'); box(0.33, 0.03, 0.25, 0, 0.125, 0, '#b9b4a8'); box(0.17, 0.006, 0.055, 0, 0.163, 0, '#b8483a'); box(0.055, 0.007, 0.17, 0, 0.163, 0, '#b8483a') }
  if (kind === 'grenade') { for (const [x, z] of [[0, 0], [0.1, 0.07], [-0.03, 0.13]]) { const g = new THREE.SphereGeometry(0.05, 12, 9); g.scale(1, 1.2, 1); g.translate(x, 0.06, z); parts.push([g, '#46503a']); tube(0.017, 0.05, x, 0.135, z, '#8b8d85') } }
  const at = [], normal = [], color = [], c = new THREE.Color()
  for (const [g, tint] of parts) { const f = g.toNonIndexed(); c.set(tint); at.push(...f.attributes.position.array); normal.push(...f.attributes.normal.array); for (let i = 0; i < f.attributes.position.count; i++) color.push(c.r, c.g, c.b); g.dispose(); f.dispose() }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
  s = { geometry, material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }) }; shapes.set(kind, s)
  return s
}
export const statsFor = (t) => statsOf(t.what, t.grade)
