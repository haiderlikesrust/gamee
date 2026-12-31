import { angleDelta, clamp, Player, smooth, THREE } from '@ploot/engine'
import { EYE, FALL, KIND, LAND, liftOf, LOUD, RIFLE, SKIN, WALK } from './tune.js'
import { outOf } from './places.js'

// Where the hunter is, how he stands, where he aims. Only numbers in fixed steps: the same keys give the same way, also on our server.
// He has weight: he gets going, turns on his way and comes to rest. The body one sees follows this in hunter.js, the picture in camera.js.

const TAU = Math.PI * 2, near = [], AT = new THREE.Vector3()
/** What he keeps from this trunk. */
const keep = (land, k) => (land.trunks[k * 4 + 3] > 2 ? WALK.keep : WALK.keepLow)
const toward = (x, goal, by) => (x < goal ? Math.min(goal, x + by) : Math.max(goal, x - by))

export class Walker extends Player {
  capture = true
  /** o: land, x, z, yaw, sway (how much the sight moves). */
  constructor(ctx, o) {
    super(ctx, { at: [o.x, o.land.height(o.x, o.z), o.z], yaw: o.yaw }, WALK.wide, 1.8)
    this.showHealth = false; this.land = o.land; this.swayBy = o.sway ?? 1
    /** What he is told, filled by controls.js. x to the right, y ahead. */ this.wish = { x: 0, y: 0, run: false, aim: false, hold: false, zoom: 0 }
    this.x = o.x; this.z = o.z; this.way = this.face = o.yaw; this.v = 0; this.goal = 0; this.turning = 0; this.was = { x: o.x, z: o.z, way: o.yaw, v: 0, low: 0, knee: 0 }
    /** Crouched, chosen. low, knee, up: 0 to 1, how far he is down, on the knee, and the rifle at the shoulder. */
    this.crouched = false; this.low = 0; this.knee = 0; this.up = 0; this.tired = 0; this.breath = 1; this.held = 0; this.gasp = 0; this.kick = 0; this.side = 0; this.still = 0; this.t = 0; this.unrest = 0
    /** Seconds until the rifle can be fired again. */ this.wait = 0; this.sinceShot = 99; this.moved = 0; this.dodge = 0
    /** A trunk is where his rifle would be: { back, side, by } with the metres he has to go, or null. tight: seconds of that. lowered: gets up from the knee first. anyway: there is no room on either side, he aims all the same. */ this.gap = null; this.tight = 0; this.lowered = this.anyway = false; this.gapFree = { back: 0, side: 0, by: 0 }
    /** Knocked down: { t, way, v }, or null. down: 0 to 1, how far he is down with it. */ this.fall = null; this.down = 0
    /** Goes to an animal by himself and kneels beside it: { m, job, way, yaw, t }. job: 'take' looks at it, 'lift' takes it on his shoulders, 'lay' puts it down, 'skin' takes its hide, 'hang' puts the hides down in the camp. */ this.beside = null; /** The hides at his pack: the animals they are from. */ this.hides = []; /** The animal on his shoulders, and on which side its head hangs: 1 left, -1 right. */ this.load = null; this.hand = 1; /** What he cannot walk through besides trunks: { x, z, r }. */ this.blocks = []
  }
  /** Thrown over. way: where to. under: something stays on top of him. hard: 0 to 1, how far he flies and slides before he lies. side: on which side he comes down, 1 left. The time it costs him is always the same. */
  knock(way, { under = false, hard = 0, side = 1 } = {}) { this.fall = { t: 0, way, v: FALL.thrown + 2.2 * hard, under, hard, side }; this.crouched = false; this.v = this.goal = 0; this.gap = null; this.lowered = this.anyway = false; this.held = 0; this.gasp = 1.6 }
  get aiming() { return this.wish.aim && !this.fall && !this.beside && !this.load && !this.lowered && this.wait < RIFLE.bolt + RIFLE.wait + 1 }
  /** Looks through the glass. */ get scoped() { return this.up >= 1 && this.aiming }
  get zoomed() { return RIFLE.glass[this.wish.zoom] ?? RIFLE.glass[0] }
  /** 0 still, 1 crouched, 2 walks, 3 runs. */ get pace() { return this.v < 0.15 ? 0 : this.low > 0.5 || this.v < 0.7 ? 1 : this.v < 2.3 ? 2 : 3 }
  /** 0 stands, 1 crouched, 2 on the knee. */ get lowness() { return this.knee > 0.5 ? 2 : this.low > 0.5 ? 1 : 0 }
  get louder() { return LOUD[this.land.floor(this.x, this.z)] ?? 1 }

  look(v) {
    if (this.beside) return
    const k = this.scoped ? this.zoomed / 0.95 : 1; this.yaw -= v.x * k; this.pitch = clamp(this.pitch + v.y * k, this.scoped ? -0.7 : -0.95, 0.7)
  }

  step(dt) {
    if (!this.wish) return
    this.t += dt; const w = this.wish, b = this.was; b.x = this.x; b.z = this.z; b.way = this.way; b.v = this.v; b.low = this.low; b.knee = this.knee; this.wait = Math.max(0, this.wait - dt); this.sinceShot += dt
    let mx = w.x, my = w.y, push = Math.min(1, Math.hypot(mx, my)), want = this.yaw + Math.atan2(-mx, my), face = null; const aiming = this.aiming
    if (this.load && !this.beside) this.crouched = false
    // Down he does nothing but get up again. He is thrown so that he sees what threw him.
    const f = this.fall; if (f) { f.t += dt; push = 0; f.v *= Math.exp(-dt * (f.hard && f.t < 0.42 ? 5.5 - 5 * f.hard : 5.5)); face = this.face; this.crouched = false; const away = angleDelta(this.face, f.way + Math.PI); if (f.t < FALL.sits) this.face += clamp(away, -1.2, 1.2) * dt * (f.under || f.hard ? 6 : 2.4); this.way = this.face; if (f.t >= FALL.up) this.fall = null }
    this.down = f ? smooth(clamp((f.t - 0.08) / 0.4)) * (1 - smooth(clamp((f.t - FALL.rise) / (FALL.up - FALL.rise - 0.2)))) : 0
    if (this.beside) ({ push, want, face } = this.goBeside(dt)); else if (w.aim && !this.load) { const go = this.makeRoom(dt, push > 0.12); if (go !== null) { push = 1; want = go } } else { this.gap = null; this.tight = 0; this.lowered = this.anyway = false }
    // ---- Down and up ----
    const low = this.crouched || (this.beside && this.beside.there && !this.beside.rises), heavy = !!this.beside && (this.beside.job === 'lift' || this.beside.job === 'lay') && this.beside.there, settled = this.v < 0.08; this.still = settled ? this.still + dt : 0
    const kneels = this.beside ? this.beside.there && !this.beside.rises : low && aiming && settled && this.still > 0.1 && (!this.gap || this.anyway || this.knee > 0); this.kneels = kneels
    this.low = toward(this.low, low ? 1 : 0, dt / 0.55); this.knee = toward(this.knee, kneels ? 1 : 0, dt / (heavy ? (kneels ? (this.beside.job === 'lay' ? liftOf(this.beside.m).slowDown : RIFLE.knee) : liftOf(this.beside.m).slowUp) : RIFLE.knee)); if (kneels || this.knee > 0.02) push = 0
    // Going down on the knee and getting up again he comes forward a little, as his body does.
    const shift = this.beside ? 0 : Math.abs(smooth(this.knee) - smooth(b.knee)) * (kneels ? WALK.down : WALK.rise)
    // ---- On his way ----
    const load = !!this.load, runs = w.run && !low && !aiming && !this.beside && !load && push > 0.5, top = load ? KIND[this.load.kind]?.load ?? WALK.load : this.beside ? WALK.walk : aiming || this.up > 0.6 ? WALK.aim : low ? WALK.low : runs ? WALK.run : WALK.walk
    this.runs = runs; this.goal = push > 0.12 ? top * (w.run && !load ? 1 : Math.max(0.35, push)) * this.speedScale * (1 - SKIN.slow * this.hides.length) : 0
    const free = aiming || this.up > 0.6; if (free && !this.beside) face = this.yaw
    if (this.goal > 0) {
      if (!free && !this.beside) want = this.around(want)
      // Beside the way he looks he can only go slowly, with the rifle up. Otherwise he turns first and gets going while he turns.
      const off = angleDelta(this.way, want), most = free ? 9 : load ? WALK.loadTurn : WALK.turn + (WALK.turnRun - WALK.turn) * clamp(this.v / WALK.run); if (free && this.v < 0.1) this.way = want
      this.turning += clamp(clamp(off * 7, -most, most) - this.turning, -dt * 16, dt * 16); this.way += this.turning * dt; if (!free) this.goal *= clamp(0.3 + 0.7 * Math.cos(off), 0.12, 1)
    } else this.turning *= Math.exp(-dt * 9)
    this.v = toward(this.v, this.goal, dt * (this.goal < this.v ? (load ? WALK.stop * 0.45 : WALK.stop) : load ? WALK.loadStart : runs ? WALK.hurry : WALK.start)); if (!this.goal && this.v < 0.03) this.v = 0
    if (!this.v && !free && !this.beside) this.way = this.face
    // He looks where he goes. Standing still he stays as he is until he sets off or aims.
    const to = face ?? (this.v > 0 || this.goal > 0 ? this.way : this.face); this.face += angleDelta(this.face, to) * (1 - Math.exp(-dt * (this.goal > 0 && this.v < 0.3 ? 3 : 7)))
    const slides = f ? f.v * dt : 0, sx = Math.sin(this.way) * this.v * dt + Math.sin(this.face) * shift + (f ? Math.sin(f.way) * slides : 0), sz = Math.cos(this.way) * this.v * dt + Math.cos(this.face) * shift + (f ? Math.cos(f.way) * slides : 0); AT.set(this.x + sx, 0, this.z + sz)
    // The end of the land: outwards he gets slower until he stands.
    const far = Math.hypot(AT.x, AT.z); this.edge = far > LAND.radius - LAND.soft; if (this.edge) { const out = (sx * AT.x + sz * AT.z) / far; if (out > 0) { const less = out * (1 - clamp((LAND.radius - far) / LAND.soft)); AT.x -= (AT.x / far) * less; AT.z -= (AT.z / far) * less } }
    if (this.v > 0 || shift > 0 || slides > 0.0005) { if (!this.beside) this.apart(dt); outOf(this.land, AT, WALK.wide, near); if (!this.beside) for (const o of this.blocks) { const dx = AT.x - o.x, dz = AT.z - o.z, d = Math.hypot(dx, dz) || 1e-4; if (d < o.r) { AT.x = o.x + (dx / d) * o.r; AT.z = o.z + (dz / d) * o.r } } }
    const gone = Math.hypot(AT.x - this.x, AT.z - this.z); if (this.v > 0) this.v = Math.min(this.v, gone / dt + WALK.start * dt * 1.5); this.x = AT.x; this.z = AT.z; this.moved += gone
    // ---- Rifle, breath and unrest ----
    // With a trunk before the barrel it comes up only when he has made room. Once it is up he makes room with it at the shoulder.
    const calm = this.v < 1.2 && (!this.gap || this.anyway || this.up >= 1); this.up = toward(this.up, aiming && calm ? 1 : 0, dt / (aiming && calm ? RIFLE.up : RIFLE.down))
    this.tired = clamp(this.tired + (this.v > 2.5 ? dt / 9 : -dt / 7)); this.gasp = Math.max(0, this.gasp - dt); const holds = w.hold && this.up > 0.8 && this.breath > 0 && !this.gasp; this.breath = clamp(this.breath + (holds ? -dt / RIFLE.breath : dt / RIFLE.back)); if (holds && this.breath <= 0) this.gasp = 1.6; this.held = toward(this.held, holds ? 1 : 0, dt / 0.45)
    const s = RIFLE.sway, base = s[0] + (s[1] - s[0]) * smooth(this.low) + (s[2] - s[1]) * smooth(this.knee); this.unrest += (base * this.swayBy * (1 + (RIFLE.moving - 1) * clamp(this.v / 0.5)) * (1 + RIFLE.tired * this.tired) * (1 + 0.7 * clamp(this.gasp)) * (1 - (1 - RIFLE.held) * this.held) - this.unrest) * (1 - Math.exp(-dt * 6))
    const back = Math.exp(-dt * RIFLE.settle); this.kick *= back; this.side *= back
    this.position.set(this.x, this.land.height(this.x, this.z), this.z); this.velocity.set(Math.sin(this.way) * this.v, 0, Math.cos(this.way) * this.v); const a = this.line(this.t); this.forward.copy(a.dir); this.eyeAt(1, this.eye)
  }
  /** Keeps shoulder and rifle off the bark: what leads nearer to a trunk is taken out of his step, and he drifts out while he walks. Works on AT. */
  apart(dt) {
    const { trunks } = this.land, more = this.load ? WALK.loadKeep : 0; for (const k of this.land.near(AT.x, AT.z, WALK.keep + more, near)) {
      const dx = AT.x - trunks[k * 4], dz = AT.z - trunks[k * 4 + 1], d = Math.hypot(dx, dz) || 1e-4, in1 = trunks[k * 4 + 2] + keep(this.land, k) + more - d; if (in1 <= 0) continue
      const nx = dx / d, nz = dz / d, inward = Math.max(0, -((AT.x - this.x) * nx + (AT.z - this.z) * nz)), out = Math.min(in1, inward + dt * 0.8); AT.x += nx * out; AT.z += nz * out
    }
  }
  /** What stands where the barrel would be: metres to go back, or to the side (left is positive), until it is free. null when it is. */
  barrel(slack) {
    const { trunks } = this.land, s = Math.sin(this.yaw), c = Math.cos(this.yaw), g = this.gapFree; g.back = 0; g.side = 0
    // Low he is about to kneel, and that takes him forward: the room for it is counted in, or he would kneel, get up and step back for ever.
    const long = RIFLE.long + (this.crouched ? WALK.down * (1 - smooth(this.knee)) : 0)
    for (const k of this.land.near(this.x, this.z, long, near)) {
      if (trunks[k * 4 + 3] < 1.2) continue; const dx = trunks[k * 4] - this.x, dz = trunks[k * 4 + 1] - this.z, on = dx * s + dz * c, off = dx * c - dz * s, need = trunks[k * 4 + 2] + RIFLE.slim; if (on < 0 || Math.abs(off) >= need) continue
      const room = on - Math.sqrt(need * need - off * off); if (room < long - slack && Math.abs(need - Math.abs(off)) > slack) { g.back = Math.max(g.back, long - room + 0.03); const side = (off > 0 ? -1 : 1) * (need - Math.abs(off) + 0.03); if (Math.abs(side) > Math.abs(g.side)) g.side = side }
    }
    return g.back > 0 ? g : null
  }
  /** Before he aims he makes room for the rifle, by the shorter way. Gives the way he has to go, or null. */
  makeRoom(dt, goes) {
    const g = this.barrel(this.gap ? 0 : 0.05); if (!g) { this.gap = null; this.tight = 0; this.lowered = this.anyway = false; return null }
    this.gap ??= { back: Math.abs(g.back) < Math.abs(g.side), way: 0 }; if (goes) { this.tight = 0; this.lowered = false; return null } if (this.anyway) return null
    this.tight += dt
    // On the knee he gets up first. When the one way does not help he tries the other, and then he aims all the same: a button that does nothing would be worse.
    if (this.knee > 0.02) { if (this.tight > 0.7) this.lowered = true; return null }
    if (this.lowered && this.gap.way < 2) { this.lowered = false; this.tight = 0 }
    if (this.tight > RIFLE.tries) { this.tight = 0; if (++this.gap.way < 2) this.gap.back = !this.gap.back; else { this.anyway = true; return null } }
    return this.gap.back ? this.yaw + Math.PI : this.yaw + (g.side > 0 ? 1 : -1) * Math.PI / 2
  }
  /** Whoever walks at a trunk goes around it on the nearer side, as one does without thinking, and stays on that side. */
  around(want) {
    const { trunks } = this.land, more = this.load ? WALK.loadKeep : 0, list = this.land.near(this.x, this.z, 1.5 + more, near); if (!list.length) { this.dodge = 0; return want }
    const open = (a) => { const s = Math.sin(a), c = Math.cos(a); for (const k of list) { const dx = trunks[k * 4] - this.x, dz = trunks[k * 4 + 1] - this.z, on = dx * s + dz * c, need = trunks[k * 4 + 2] + keep(this.land, k) + more + 0.06; if (on > 0 && on < need + 1 && Math.abs(dx * c - dz * s) < Math.min(need, Math.hypot(dx, dz) * 0.985)) return false } return true }
    if (open(want)) { this.dodge = 0; return want }
    for (let i = 1; i <= 13; i++) for (const side of this.dodge < 0 ? [-1, 1] : [1, -1]) { if (this.dodge && side !== this.dodge && i < 13) continue; if (open(want + side * i * 0.13)) { this.dodge = side; return want + side * i * 0.13 } }
    this.dodge = 0; return want
  }
  /** The last metres to the animal, then down beside it. */
  goBeside(dt) {
    const b = this.beside; b.t += dt; while (b.way.length > 1 && Math.hypot(b.way[0].x - this.x, b.way[0].z - this.z) < 0.4) b.way.shift()
    const dx = b.way[0].x - this.x, dz = b.way[0].z - this.z, last = b.way.length < 2, d = Math.hypot(dx, dz); if (!b.there && ((last && d < 0.1 && (!this.load || this.v < 0.12)) || b.t > (this.load ? 14 : 10))) { b.there = true; b.at = b.t + (b.job === 'lift' ? liftOf(b.m).first : b.job === 'skin' || b.job === 'hang' ? SKIN.first : 0) } if (b.there) { if (this.v < 0.05) this.way = b.yaw; return { push: 0, want: b.yaw, face: b.yaw } }
    return { push: last ? (this.load && d < 0.14 ? 0 : clamp(d / 0.9, 0.36, 1)) : 1, want: Math.atan2(dx, dz), face: null }
  }
  /** Where his eye is. alpha: between the last two steps. */
  eyeAt(alpha, out) { const b = this.was, x = b.x + (this.x - b.x) * alpha, z = b.z + (this.z - b.z) * alpha, low = b.low + (this.low - b.low) * alpha, knee = b.knee + (this.knee - b.knee) * alpha, h = EYE.stand + (EYE.low - EYE.stand) * smooth(low) + (EYE.knee - EYE.low) * smooth(knee); return out.set(x + Math.sin(this.yaw) * 0.12, this.land.height(x, z) + h, z + Math.cos(this.yaw) * 0.12) }
  /** The line of the barrel at a moment: what one sees in the middle of the glass, and what the bullet follows. */
  line(t) {
    const u = this.unrest, up = u * (0.62 * Math.sin(t * 1.62) + 0.3 * Math.sin(t * 0.74 + 1) + 0.16 * Math.sin(t * 3.7 + 2)) + this.kick, left = u * (0.55 * Math.sin(t * 0.93 + 4) + 0.3 * Math.sin(t * 2.31 + 1.3) + 0.12 * Math.sin(t * 4.3)) + this.side
    const l = LINE; l.yaw = (this.yaw + left) % TAU; l.pitch = this.pitch + up; const c = Math.cos(l.pitch); l.dir.set(Math.sin(l.yaw) * c, Math.sin(l.pitch), Math.cos(l.yaw) * c); return l
  }
  /** Takes the shot when he can. */
  shoots() { if (!this.scoped || this.wait > 0) return false; this.wait = RIFLE.wait + RIFLE.bolt; this.sinceShot = 0; return true }
  /** The blow, after the bullet has left. */
  struck(side) { this.kick += RIFLE.kick; this.side += RIFLE.kick * side; this.held = 0 }
  /** The picture: main.js puts its own function here. */
  frame() {}
}
const LINE = { yaw: 0, pitch: 0, dir: new THREE.Vector3() }
