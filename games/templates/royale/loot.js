import { gun, Rng, surface, THREE, wide } from '@ploot/engine'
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
    // On the floor and not in it: a step, a slab or a kerb may lie a little higher than the land.
    const floor = ways.ctx.physics.groundAt(x, z, y + 0.6); if (Math.abs(floor - y) < 0.4) y = floor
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

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), E = new THREE.Euler(0, 0, 0, 'YXZ'), C = new THREE.Color(), MOST = 40, FAR = 40
/** Metres in which a thing has a bright rim, throws a shadow, and shows its name: indoors, and in the grass, where it is harder to find. */
const RIM = 14, DARK = 11, NAME = 4.5, WILD = 9
/** One draw call for every kind of thing, only for those that are close. Nothing glows: the closest have a thin rim over which a glint runs now and then. */
class Looks {
  constructor(ctx, things, stays = false) {
    this.ctx = ctx; this.things = things; this.dirty = true; this.t = 0; this.x = this.z = 1e9; this.clock = 0; this.named = null
    this.shine = { uTime: { value: 0 }, uEyes: { value: null }, uBright: { value: 1 } }; this.rim = this.shell()
    this.many = Object.fromEntries([...KINDS, ...Object.keys(THINGS)].map((k) => [k, this.make(k)])); this.rims = Object.fromEntries(Object.keys(this.many).map((k) => [k, this.edge(k)])); this.stars = this.star()
    const all = [...Object.values(this.many), ...Object.values(this.rims), this.stars]
    if (stays) { for (const m of all) { m.count = 1; m.visible = false }; return }
    ctx.run.own({ dispose: () => { for (const m of all) { m.removeFromParent(); m.dispose() } this.rim.dispose(); this.stars.geometry.dispose(); this.stars.material.dispose(); ctx.scene.userData.lying = [] } })
  }
  make(k) {
    const g = GUNS[k] ? gunShape(k) : shapeOf(k), m = new THREE.InstancedMesh(g.geometry, g.material, MOST), was = { all: 0, near: 0 }
    m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.name = `loot ${k}`; m.userData.amount = was; this.ctx.scene.add(m)
    // Things this small throw a shadow that anybody sees only close by, and only on the finer shadow maps. The closest stand first in the list.
    m.onBeforeShadow = (_r, _o, _c, sun) => { m.count = sun.isOrthographicCamera && sun.right - sun.left > 60 ? 0 : was.near }
    m.onBeforeRender = () => { m.count = was.all }
    return m
  }
  edge(k) {
    const m = new THREE.InstancedMesh(this.many[k].geometry, this.rim, MOST); m.count = 0; m.frustumCulled = false; m.renderOrder = 3; m.name = `loot rim ${k}`; m.setColorAt(0, C.set('#fff')); this.ctx.scene.add(m)
    // How bright it is drawn follows from how wide the eye stands open, so it is as clear in a cellar as on the beach.
    m.onBeforeRender = () => this.sees()
    return m
  }
  sees() { const r = this.ctx.light?.renderer ?? {}; this.shine.uEyes.value = r.eyes?.[0]?.texture ?? null; this.shine.uBright.value = r.eyes ? r.post?.exposure ?? 1 : 0 }
  /** What lies in the open flashes over the grass for a moment, every few seconds, as metal and buckles do in the sun. */
  star() {
    const w = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }), m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), w, 24)
    w.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.shine)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uBright; uniform sampler2D uEyes; varying vec3 vStar;')
        .replace('#include <project_vertex>', `vec3 at = instanceMatrix[3].xyz; vec4 mvPosition = viewMatrix * vec4(at, 1.); float far = -mvPosition.z, turn = fract(uTime * .3 + at.x * .37 + at.z * .19), on = smoothstep(0., .07, turn) * (1. - smoothstep(.1, .24, turn)) * smoothstep(1.5, 3., far) * (1. - smoothstep(18., 24., far));
        mvPosition.xy += position.xy * (.3 + far * .035) * (.6 + .4 * on); gl_Position = projectionMatrix * mvPosition; vStar = vec3(position.xy * 2., on * (uBright > 0. ? 2.6 / max(texelFetch(uEyes, ivec2(0), 0).r * uBright, .02) : .9));`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vStar;').replace('#include <color_fragment>', '#include <color_fragment>\nvec2 q = abs(vStar.xy); float ray = exp(-q.x * 5. - q.y * 26.) + exp(-q.y * 5. - q.x * 26.) + exp(-dot(q, q) * 50.); diffuseColor.rgb *= vStar.z; diffuseColor.a = min(ray, 1.) * (1. - smoothstep(.75, 1., max(q.x, q.y)));')
    }
    w.customProgramCacheKey = () => 'loot-star'
    m.count = 0; m.frustumCulled = false; m.renderOrder = 4; m.name = 'loot star'; m.setColorAt(0, C.set('#fff')); this.ctx.scene.add(m); m.onBeforeRender = () => this.sees()
    return m
  }
  /** The back of the thing, a little bigger than the thing itself: what looks out behind it is the rim. */
  shell() {
    const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide, fog: false, toneMapped: false })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.shine)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uBright; uniform sampler2D uEyes; varying vec2 vRim;')
        .replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(transformed, 1.); vec3 out_ = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal); float away = -mvPosition.z, far = length((viewMatrix * vec4(instanceMatrix[3].xyz, 1.)).xyz);
        // As thin on the screen from near as from further away.
        mvPosition.xyz += out_ * clamp(away * .0019, .002, .02);
        // A little further back, so that it does not draw the lines inside the thing.
        mvPosition.xyz *= 1. + .022 / max(away, .2); gl_Position = projectionMatrix * mvPosition;
        float wave = fract(uTime * .32 + instanceMatrix[3].x * .37 + instanceMatrix[3].z * .19) * 3.2 - .6, glint = exp(-pow((position.x + position.y + position.z - wave) * 5., 2.));
        vRim = vec2((.26 + glint * .6) * (1. - smoothstep(${RIM - 4}., ${RIM}., far)), uBright > 0. ? (.62 + glint * .8) / max(texelFetch(uEyes, ivec2(0), 0).r * uBright, .02) : .8);`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRim;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vRim.y; diffuseColor.a = vRim.x;')
    }
    m.customProgramCacheKey = () => 'loot-rim'
    return m
  }
  update(dt) {
    const c = this.ctx.camera.position; this.t -= dt; this.shine.uTime.value = this.clock = (this.clock + dt) % 1000; this.tells()
    if (this.t > 0 && !this.dirty) return
    if (!this.dirty && Math.hypot(c.x - this.x, c.z - this.z) < 1.5) return
    this.t = 0.2; this.dirty = false; this.x = c.x; this.z = c.z
    const near = []
    for (const t of this.things) { if (t.gone || t.shut) continue; const d = Math.hypot(t.x - c.x, t.z - c.z); if (d < FAR && Math.abs(t.y - c.y) < 60) near.push([d + Math.abs(t.y - c.y) * 0.3, t]) }
    near.sort((a, b) => a[0] - b[0]); const open = near.filter(([d, t]) => d < 26 && this.wild(t)).slice(0, 24), { stars } = this
    this.ctx.scene.userData.lying = open.slice(0, 8).map(([, t]) => t)
    open.forEach(([, t], i) => { stars.setMatrixAt(i, M.makeTranslation(t.x, t.y + 0.4, t.z)); stars.setColorAt(i, C.set(GUNS[t.what] && !t.grade ? '#f1ece0' : colorOf(t)).lerp(PALE, 0.5)) })
    stars.count = open.length; stars.visible = open.length > 0; stars.instanceMatrix.needsUpdate = stars.instanceColor.needsUpdate = true
    const count = Object.fromEntries(Object.keys(this.many).map((k) => [k, [0, 0, 0]]))
    for (const [d, t] of near) {
      const n = count[t.what], isGun = !!GUNS[t.what], m = this.many[t.what], rim = this.rims[t.what]; if (n[0] >= MOST) continue
      if (isGun) Q.setFromEuler(E.set(0, t.turn, Math.PI / 2)); else Q.setFromEuler(E.set(0, t.turn, 0))
      M.compose(P.set(t.x, t.y + (isGun ? 0.07 : 0.01), t.z), Q, S.set(1, 1, 1)); m.setMatrixAt(n[0]++, M)
      if (d < DARK + 1.5) n[1]++
      if (d < RIM + 1.5) { rim.setMatrixAt(n[2], M); rim.setColorAt(n[2]++, C.set(isGun && !t.grade ? '#f1ece0' : colorOf(t)).lerp(PALE, 0.35)) }
    }
    for (const [k, [all, dark, rims]] of Object.entries(count)) {
      const m = this.many[k], r = this.rims[k]; m.count = m.userData.amount.all = all; m.userData.amount.near = dark; m.visible = all > 0; m.instanceMatrix.needsUpdate = true
      r.count = rims; r.visible = rims > 0; if (rims) r.instanceMatrix.needsUpdate = r.instanceColor.needsUpdate = true
    }
  }
  /** Whether it lies on the land and not on a floor. */
  wild(t) { return (t.wild ??= Math.abs(t.y - this.ctx.physics.fieldAt(t.x, t.z)) < 0.12) }
  /** The name of the thing he looks at from close by. What he has no gun for yet the match itself points at. */
  tells() {
    const { ctx } = this, c = ctx.camera, p = ctx.player; if (!p || p.dead || !ctx.room?.nameOf || ctx.hud.screen) return
    let best = null, most = 0.86; const armed = !!GUNS[ctx.room.nameOf(p)]
    c.getWorldDirection(P)
    for (const t of this.things) {
      if (t.gone || t.shut || Math.abs(t.x - c.position.x) > WILD || Math.abs(t.z - c.position.z) > WILD || (GUNS[t.what] && !armed)) continue
      const x = t.x - c.position.x, y = t.y + 0.1 - c.position.y, z = t.z - c.position.z, d = Math.hypot(x, y, z) || 1, k = (x * P.x + y * P.y + z * P.z) / d; if (d < (this.wild(t) ? WILD : NAME) && k > most) { most = k; best = t }
    }
    if (best) ctx.hud.marker('thing', { x: best.x, y: best.y + 0.45, z: best.z }, { label: nameOfThing(best), color: colorOf(best), edge: false })
  }
}
const PALE = new THREE.Color('#fff6e4')
/** Call it in setup: one of everything, hidden and without size, and a gun as people carry it. Their shaders are built while the game loads, not in the first second of a match. */
export function prepareLoot(ctx) { new Looks(ctx, [], true); const g = gun('rifle').object; g.visible = false; ctx.scene.add(g) }
/** A gun as one shape, the same that people hold. */
function gunShape(kind) { let mesh = null; gun(kind).object.traverse((o) => { if (o.isMesh && !mesh) mesh = o }); return mesh }

/** A box with round edges, as anything has that is filled or pressed from sheet. */
function soft(w, h, d, r) {
  // Straps and seams are too thin for that.
  if (r < 0.007) return new THREE.BoxGeometry(w, h, d)
  const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3), p = g.attributes.position, n = g.attributes.normal, half = [w / 2, h / 2, d / 2], v = [0, 0, 0], k = [0, 0, 0]
  for (let i = 0; i < p.count; i++) {
    // Outer rows of the grid lie on the round part, the others on the flat one.
    for (let a = 0; a < 3; a++) { const q = [p.getX(i), p.getY(i), p.getZ(i)][a]; v[a] = Math.sign(q) * (Math.abs(q) > half[a] * 0.9 ? half[a] : half[a] - r); k[a] = v[a] - Math.max(-half[a] + r, Math.min(half[a] - r, v[a])) }
    const l = Math.hypot(...k) || 1; for (let a = 0; a < 3; a++) if (l !== 1 || k[a]) v[a] += (k[a] / l) * r - k[a]
    p.setXYZ(i, ...v); if (Math.hypot(...k)) n.setXYZ(i, k[0] / l, k[1] / l, k[2] / l)
  }
  return g
}
const shapes = new Map(), SKIN = { ammo: ['metal-painted', { wear: 0.5, dirt: 0.45 }], vest: ['canvas', { dirt: 0.35 }], armour: ['canvas', { dirt: 0.3 }], kit: ['canvas', { dirt: 0.3 }], grenade: ['metal-painted', { wear: 0.35, dirt: 0.3 }] }
/** Small things: a tin of cartridges, a vest with its pouches, a bag of bandages, three grenades. */
function shapeOf(kind) {
  let s = shapes.get(kind); if (s) return s
  const parts = [], box = (w, h, d, x, y, z, color, r = 0.012) => { const g = soft(w, h, d, Math.min(r, w * 0.45, h * 0.45, d * 0.45)); g.translate(x, y, z); parts.push([g, color]) }, tube = (r, h, x, y, z, color, lie) => { const g = new THREE.CylinderGeometry(r, r, h, 14); if (lie) g.rotateZ(Math.PI / 2); g.translate(x, y, z); parts.push([g, color]) }
  if (kind === 'ammo') {
    const c = '#4b4f3a', d = '#3c402e'; box(0.3, 0.16, 0.15, 0, 0.08, 0, c, 0.008); box(0.312, 0.034, 0.162, 0, 0.172, 0, d, 0.008); tube(0.006, 0.13, 0, 0.212, 0, '#2b2d27', true)
    for (const k of [-1, 1]) { box(0.012, 0.03, 0.02, k * 0.066, 0.198, 0, '#2b2d27', 0.003); box(0.008, 0.1, 0.05, k * 0.153, 0.1, 0, d, 0.003); box(0.25, 0.006, 0.004, 0, 0.08 + k * 0.05, 0.076, d, 0.0015) }
    box(0.15, 0.028, 0.003, -0.02, 0.09, 0.0765, '#c4b06a', 0.001); box(0.09, 0.012, 0.003, -0.05, 0.062, 0.0765, '#c4b06a', 0.001); box(0.03, 0.06, 0.012, 0.09, 0.15, 0.08, '#6d6f66', 0.004)
  }
  if (kind === 'vest' || kind === 'armour') {
    const heavy = kind === 'armour', c = heavy ? '#4a5158' : '#6a6a4e', d = heavy ? '#3a4047' : '#56573f', e = heavy ? '#2b3036' : '#434431'
    // It lies on its back: the plate in front, two straps over the shoulders, the sides folded in, pouches in a row.
    box(0.36, 0.085, 0.42, 0, 0.05, 0.02, c, 0.035); box(0.25, 0.04, 0.2, 0, 0.098, -0.11, d, 0.018)
    for (const k of [-1, 1]) { box(0.075, 0.05, 0.2, k * 0.115, 0.055, -0.27, c, 0.022); box(0.05, 0.016, 0.06, k * 0.115, 0.086, -0.24, e, 0.006); box(0.09, 0.06, 0.24, k * 0.2, 0.04, 0.08, d, 0.026) }
    for (let i = -1; i <= 1; i++) { box(0.092, 0.05, 0.14, i * 0.1, 0.112, 0.11, d, 0.014); box(0.094, 0.012, 0.06, i * 0.1, 0.139, 0.068, c, 0.005); box(0.022, 0.006, 0.05, i * 0.1, 0.147, 0.09, e, 0.002) }
    for (let i = 0; i < 3; i++) box(0.24, 0.006, 0.018, 0, 0.119, -0.175 + i * 0.048, e, 0.002)
    if (heavy) { box(0.2, 0.05, 0.16, 0, 0.05, 0.3, c, 0.022); for (const k of [-1, 1]) { box(0.12, 0.045, 0.16, k * 0.225, 0.062, -0.17, c, 0.022); box(0.1, 0.006, 0.018, k * 0.225, 0.087, -0.17, e, 0.002) } box(0.1, 0.008, 0.045, 0, 0.122, -0.03, '#7f8a92', 0.003) }
  }
  if (kind === 'kit') {
    const c = '#6f3a30', d = '#572d26', w = '#ded9cc'; box(0.26, 0.12, 0.18, 0, 0.06, 0, c, 0.03); box(0.264, 0.012, 0.184, 0, 0.074, 0, d, 0.005); box(0.02, 0.124, 0.186, -0.085, 0.06, 0, d, 0.006); box(0.02, 0.124, 0.186, 0.085, 0.06, 0, d, 0.006)
    box(0.09, 0.005, 0.026, 0, 0.122, 0, w, 0.002); box(0.026, 0.005, 0.09, 0, 0.1225, 0, w, 0.002)
    // Two rolls of gauze beside it.
    for (const [x, z, t] of [[0.185, 0.03, 0.4], [0.17, -0.06, -0.5]]) { const g = new THREE.CylinderGeometry(0.031, 0.031, 0.07, 16); g.rotateZ(Math.PI / 2); g.rotateY(t); g.translate(x, 0.031, z); parts.push([g, w]) }
  }
  if (kind === 'grenade') { for (const [x, z] of [[0, 0], [0.1, 0.07], [-0.03, 0.13]]) { const g = new THREE.SphereGeometry(0.036, 16, 12); g.scale(1, 1.2, 1); g.translate(x, 0.043, z); parts.push([g, '#4c553c']); tube(0.0365, 0.006, x, 0.043, z, '#b59a3f'); tube(0.013, 0.03, x, 0.095, z, '#7d7f77'); box(0.012, 0.05, 0.008, x + 0.022, 0.085, z, '#8b8d85', 0.003) } }
  const at = [], normal = [], color = [], c = new THREE.Color()
  for (const [g, tint] of parts) { const f = g.toNonIndexed(); c.set(tint); at.push(...f.attributes.position.array); normal.push(...f.attributes.normal.array); for (let i = 0; i < f.attributes.position.count; i++) color.push(c.r, c.g, c.b); g.dispose(); f.dispose() }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
  const [name, more] = SKIN[kind]; s = { geometry, material: surface(name, { tint: '#ffffff', vertexColors: true, space: 'object', ...more }) }; shapes.set(kind, s)
  return s
}
export const statsFor = (t) => statsOf(t.what, t.grade)
