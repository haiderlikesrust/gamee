import { Swing, soft } from './weight'
import type { Act, Build, Stand } from './types'

// What an animal does with its head, ears, eyes, tail and trunk while its legs carry it: grazing, listening, freezing,
// flies, chewing, breath, lying. Everything is a wish that a spring follows, so nothing ever jumps.
// Numbers from the literature: red deer bite 48 times a minute (sambar and red deer, Massey University), chew 81 times
// a minute (Cambridge J. Agric. Sci., red deer on ryegrass). Cows need 4.5 to 4.9 s to lie down and 3.1 to 3.9 s to get
// up (Animals 2020, 10, 431); the smaller deer gets three quarters of that here [estimated].

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a: number, b: number, t: number) => a + (b - a) * t, smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t) }, wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2))
/** Up at a, held until b, gone at c. */
export const window = (t: number, a: number, b: number, c: number, rise = a) => smooth((t - (a - rise)) / Math.max(rise, 1e-3)) * (1 - smooth((t - b) / Math.max(c - b, 1e-3)))
/** Follows a wish as fast as `w` says (1/s), never beyond it, at any step length. */
export class Spring {
  v = 0
  constructor(public x = 0) {}
  to(t: number, w: number, dt: number) { const e = Math.exp(-w * dt), d = this.x - t, n = (this.v + w * d) * dt; this.x = t + (d + n) * e; this.v = (this.v - w * n) * e; return this.x }
}
/** Swings after what it hangs on. */
class Late { x = 0; private v = 0; to(push: number, w: number, damp: number, dt: number) { const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (-w * w * this.x - 2 * damp * w * this.v - push) * h; this.x += this.v * h } return this.x } }

export type Play = 'fly-ear' | 'fly-head' | 'fly-flank' | 'stamp' | 'scrape' | 'shake' | 'call'
const LASTS: Record<Play, number> = { 'fly-ear': 0.7, 'fly-head': 0.9, 'fly-flank': 2.6, stamp: 0.75, scrape: 3.5, shake: 1.5, call: 3.4 }
/** What the legs tell the rest of the body. */
export interface Going { v: number; push: number; turn: number; phase: number; rate: number; walk: number; trot: number; run: number; accF: number; accH: number; /** Hips against the way they go, radians. */ hip: number; rootY: number; groundAhead: number; settled: boolean; leap: number }

export class Mood {
  // ---- For the legs ----
  /** 0 stands, 1 lies. Which haunch it lies on: 1 left. */
  lying = 0; readonly haunch: 1 | -1
  /** Lowers of shoulder line and hips; how far the trunk hangs between the blades; one fore foot before the other; feet apart. */
  dropF = 0; dropH = 0; sink = 0; split = 0; wide = 0
  /** A fore leg that does something of its own: which leg, what, how far. */
  play: Play | null = null; playT = 0; readonly first: 2 | 3
  lean = 0; twist = 0
  // ---- For the rig ----
  up = 1.05; long = 1; side = 0; headYaw = 0; nose = -0.35; headRoll = 0; jaw = 0; chew = 0; readonly ears: [number, number, number, number] = [0, 0, 0, 0]; gazeYaw = 0; gazePitch = 0; lids = 0
  tailUp = 0; tailSide = 0; tailLag = 0; readonly belly: [number, number, number] = [0, 0, 0]; readonly throat: [number, number, number] = [0, 0, 0]
  /** For breath in cold air, nostrils and coat: 0 empty .. 1 full; true in the step in which it breathes out; how hard it has worked. */
  breath = 0; puff = false; effort = 0; flinch = 0
  /** 0 grazes .. used by the legs to keep steps short. */
  get grazing() { return this.graze.x }
  private readonly graze = new Spring(); private readonly wake = new Spring(); private readonly sUp = new Spring(1.05); private readonly sSide = new Spring(); private readonly sYaw = new Spring(); private readonly sNose = new Spring(-0.35); private readonly sRoll = new Spring()
  private readonly sDropF = new Spring(); private readonly sDropH = new Spring(); private readonly sSink = new Spring(); private readonly sSplit = new Spring(); private readonly sWide = new Spring(); private readonly sLean = new Spring(); private readonly sRoot = new Spring(1.02)
  private readonly e: Spring[] = [new Spring(), new Spring(), new Spring(), new Spring()]; private readonly gaze = new Spring(); private readonly eyeUp = new Spring(); private readonly tUp = new Spring(); private readonly tSide = new Spring(); private readonly tLag = new Spring(); private readonly patch = new Spring(); private readonly skim = new Spring()
  private readonly neck = new Swing(); private readonly flop = new Swing(); private readonly wag = new Swing(); private readonly wag2 = new Swing(); private readonly by = new Late(); private readonly bx = new Late(); private readonly bz = new Late(); private readonly ty = new Late(); private readonly tx = new Late()
  private n: number; private act: Act = 'still'; private actT = 0; private lastGraze = 99; private t = 0
  private earT = [0.6, 1.7]; private earTo = [0.2, 0.5]; private lookT = 2; private lookTo = 0; private blinkT = 3; private blink = 9; private flyT: number; private swishT = 4; private swish = 9
  private bite = 9; private biteT = 0; private bites = 6; private raise = 0; private nextUp: number; private need = 0; private wind = 0; private chewT = 0; private chewing = 0; private stampT = 1.2; private queue: Play[] = []; private pawing = 0; private lieRate = 0; private nibble = 0
  private hitT = 9; private readonly nose0: number; private tornT = 0
  /** For a body that is no deer: neck from its root to the skull, and nose from there, in metres. */
  constructor(seed: number, private readonly b: Build | null = null, private readonly neckLong = 0.572) { this.nose0 = b ? Math.hypot(b.nose[1], b.nose[2]) : 0.4; this.n = (seed * 2654435761) >>> 0 || 1; this.haunch = this.dice() < 0.5 ? 1 : -1; this.first = this.dice() < 0.5 ? 2 : 3; this.flyT = 5 + 9 * this.dice(); this.nextUp = 14 + 18 * this.dice(); this.wind = this.dice() * 4 }
  /** Own dice: the picture never takes from the dice of the game. */
  dice() { this.n = (Math.imul(this.n ^ (this.n >>> 15), 2246822519) + 0x9e3779b9) >>> 0; let a = this.n; a = Math.imul(a ^ (a >>> 13), 3266489917) >>> 0; return ((a ^ (a >>> 16)) >>> 0) / 4294967296 }
  /** Asks for a small act of its own. */
  ask(p: Play) { if (this.play === null) { this.play = p; this.playT = 0; this.pawing = 0 } else if (this.queue.length < 2) this.queue.push(p) }
  struck() { this.hitT = 0; this.wake.x = 1 }
  /** Everything at once where it belongs, for a body that has just come into being. */
  settle(at: Stand, g: Going) { this.lying = at.act === 'lie' ? 1 : 0; for (let i = 0; i < 90; i++) this.step(1 / 30, at, g); this.play = null; this.swish = this.blink = 9 }

  step(dt: number, at: Stand, g: Going) {
    const calm = at.act === 'graze' || at.act === 'drink' || at.act === 'lie' || at.act === 'still' || at.act === 'walk', low = at.act === 'graze' || at.act === 'drink'
    this.t += dt; if (at.act !== this.act) { this.act = at.act; this.actT = 0 } else this.actT += dt; this.hitT += dt
    this.lastGraze = low ? 0 : this.lastGraze + dt
    const scared = at.act === 'run' || at.act === 'hurt' || at.fear > 0.6, alert = at.act === 'alert' || at.act === 'warn' || (at.fear > 0.3 && !scared && at.act !== 'walk')
    // ---- Lying down and getting up: one way there, the same way back, quicker.
    const lie = at.act === 'lie' && g.v < 0.3, was = this.lying; this.lieRate += ((lie ? 1 / 3.7 : scared ? -1 / 1.15 : -1 / 2.7) - this.lieRate) * (1 - Math.exp(-dt * 7)); if (lie ? (g.settled || was > 0.02) : was > 0) this.lying = clamp(was + this.lieRate * dt); else this.lieRate = 0
    const L = this.lying, moving = L > 0.001 && L < 0.999, rising = moving && this.lieRate < 0
    // ---- Grazing: some bites, on to the next tuft, now and then the head comes up and chews.
    const eats = (low || (at.act === 'walk' && g.v < 0.8 && this.lastGraze < 3.4)) && L < 0.001 && at.fear < 0.3
    if (eats && at.act !== 'drink') { this.nextUp -= dt; if (this.nextUp < 0) { this.raise = 3 + 4.5 * this.dice(); this.nextUp = this.raise + 18 + 26 * this.dice() } } else if (!eats) this.raise = 0
    this.raise = Math.max(0, this.raise - dt); const down = eats && this.raise === 0, gw = this.graze.to(down ? 1 : 0, alert || scared ? 11 : down ? 3.4 : 4.2, dt), G = clamp(gw)
    if (down && G > 0.93 && at.act === 'graze') {
      this.biteT -= dt; if (this.biteT < 0) { this.bite = 0; this.biteT = 0.85 + 0.5 * this.dice(); this.bites--; this.nibble = (this.dice() - 0.5) * 0.09; if (this.bites <= 0) { this.bites = 5 + Math.floor(6 * this.dice()); this.lookTo = (this.dice() - 0.5) * 0.5 } }
    }
    this.bite += dt; const tear = this.bite < 0.45 ? Math.sin(Math.PI * clamp(this.bite / 0.45)) ** 2 : 0
    // ---- Chewing: sideways mill, a pause to swallow.
    const mill = (this.raise > 0 && G < 0.3) || (L > 0.98 && this.actT % 52 < 46) || (at.act === 'still' && this.actT % 31 < 12 && !this.b?.prey) || (down && this.bite > 0.5 && at.act === 'graze'); this.chewing += ((mill && !alert && !scared ? 1 : 0) - this.chewing) * (1 - Math.exp(-dt * 6)); this.chewT += dt * (81 / 60) * Math.PI * 2
    // ---- Waking up
    const W = clamp(this.wake.to(alert ? 1 : 0, alert ? 13 : 2.2, dt)), frozen = alert && this.actT < 5
    // ---- Where to look
    const look = Number.isNaN(at.look) ? NaN : wrap(at.look - at.yaw); this.lookT -= dt
    if (this.lookT < 0) { const idle = this.raise > 0 || at.act === 'still' || at.act === 'lie'; this.lookT = idle ? 2.5 + 5 * this.dice() : 3 + 5 * this.dice(); this.lookTo = idle ? (this.dice() - 0.5) * 2.1 : (this.dice() - 0.5) * 0.45 }
    let yaw = scared ? clamp(g.turn * 0.16, -0.5, 0.5) : Number.isNaN(look) ? (eats && down ? 0 : this.lookTo) + clamp(g.turn * 0.45, -0.6, 0.6) : clamp(look, -2.2, 2.2)
    // ---- Carriage of neck and head by what it does. nose: angle of the face over the horizon.
    let up = 0.82, nose = -0.5, w = 4
    if (at.act === 'still') { up = 0.92; nose = -0.42 } if (at.act === 'lie') { up = 1.0; nose = -0.36 }
    const m = clamp(g.v / 1.2); if (at.act === 'walk') { up = lerp(0.86, 0.74, m); nose = -0.5 }
    if (g.trot > 0.01) { up = lerp(up, 0.98, g.trot); nose = lerp(nose, -0.3, g.trot) }
    if (g.run > 0.01) { up = lerp(up, 0.88, g.run); nose = lerp(nose, -0.15, g.run) }
    if (this.raise > 0) { up = 0.72; nose = -0.42 }
    if (alert) { up = 1.2; nose = -0.24; w = 13 } if (scared) w = 9
    if (at.act === 'charge') { up = 0.05; nose = -1.15; w = 6 } if (at.act === 'hurt') { up = 0.42; nose = -0.55; w = 4 }
    if (at.act === 'warn') { const s = this.actT % 5.2; up -= 0.5 * window(s, 3.1, 3.7, 4.4, 0.5); nose -= 0.1 * window(s, 3.1, 3.7, 4.4, 0.5) }
    if (g.push < -2) { up += clamp((-g.push - 2) * 0.05, 0, 0.3); nose += clamp((-g.push - 2) * 0.03, 0, 0.12) }
    // Another build carries its head in its own way: a boar level and before him. Attacking he only lowers it a little.
    const b = this.b; if (b) { if (at.act === 'charge') { up = 0.66; nose = -0.62 } up = b.carry[0] + b.carry[1] * up; nose = -0.349 + (nose + 0.42) * b.carry[2] + b.carry[3]; yaw = clamp(yaw, -b.side, b.side) }
    if (b?.heads) {
      // A beast of prey: level with the back on its way, up only to look, far down when it creeps or threatens.
      const H = b.heads, q = (at.act === 'sniff' ? b.sniff : at.act === 'dig' ? b.dig : at.act === 'walk' || at.act === 'trot' || at.act === 'run' ? H.still : H[at.act as 'still']) ?? H.still, own = at.act === 'sniff' || at.act === 'dig' || at.act === 'warn' || at.act === 'charge' || at.act === 'stalk' || at.act === 'howl' || at.act === 'hurt'; up = q[0]; nose = q[1]
      if (!own) { up = lerp(up, H.walk[0], m * (alert ? 0.6 : 1)); nose = lerp(nose, H.walk[1], m); up = lerp(up, H.trot[0], g.trot); nose = lerp(nose, H.trot[1], g.trot); up = lerp(up, H.run[0], g.run); nose = lerp(nose, H.run[1], g.run) }
      if (at.act === 'howl') { const e = window(this.actT % 7.2, 0.9, 4.3, 5.4, 0.9); up = lerp(H.still[0], up, 0.35 + 0.65 * e); nose = lerp(H.still[1], nose, e); w = 3.6 } if (at.act === 'warn' || at.act === 'stalk') w = 5
      // Nose in the wind: slowly to and fro, with short pulls of breath.
      if (at.act === 'sniff') { yaw = 0.55 * Math.sin(this.actT * 0.95); up += 0.09 * Math.sin(this.actT * 0.7 + 1); nose += 0.028 * Math.sin(this.actT * 15) * smooth(Math.sin(this.actT * 1.5) * 2); w = 3.2 } if (at.act === 'dig') { nose += 0.1 * Math.sin(this.actT * 2.4); w = 3.5 }
    }
    // Somebody hangs at its hind leg: the head flies up and back to him, then forward again to get away, over and over.
    const pull = at.pulled ?? 0, torn = Math.abs(pull) > 0.05; this.tornT = torn ? this.tornT + dt : 0; const back = torn ? Math.max(window(this.tornT, 0.12, 0.5, 0.85, 0.12), window((this.tornT + 0.35) % 1.25, 0.3, 0.6, 0.95, 0.3) * 0.8) : 0
    if (torn) { up = lerp(1.0, 1.3, back) - 0.25 * window((this.tornT + 0.1) % 1.25, 0.2, 0.3, 0.55, 0.2); nose = lerp(-0.3, 0.12, back); w = 11; yaw = lerp(yaw, Math.sign(pull) * 2.1, back) }
    up += g.leap
    // Lying down: nose to the ground first. Getting up: the head swings forward and down, the rump comes up.
    if (moving) { const b = rising ? window(L, 0.86, 0.9, 1.02, 0.42) : window(L, 0.12, 0.3, 0.62, 0.12); up -= (rising ? 0.75 : 0.7) * b; nose -= 0.2 * b; w = 5 }
    let roll = 0, jaw = torn ? 0.1 + 0.08 * back : 0, earFlat = torn ? 0.6 : 0, extraYaw = 0; const howls = b?.prey && at.act === 'howl' ? window(this.actT % 7.2, 1.0, 4.2, 4.7, 0.35) : 0
    if (b?.prey) { jaw += 0.3 * howls + (at.act === 'warn' ? 0.19 + 0.035 * Math.sin(this.t * 23) : at.act === 'charge' ? 0.24 : 0) + g.run * 0.12; earFlat += 0.55 * howls + (at.act === 'warn' ? 0.7 : at.act === 'stalk' ? 0.25 : 0); this.flyT = Math.max(this.flyT, 0.5) }
    // ---- Small acts
    this.flyT -= dt * (calm ? 1 : 0); if (this.flyT < 0 && this.play === null) { const d = this.dice(); this.flyT = 7 + 13 * this.dice(); this.ask(d < 0.62 ? 'fly-ear' : d < 0.84 ? 'fly-head' : d < 0.93 && !eats ? 'fly-flank' : L > 0 ? 'fly-ear' : 'stamp'); this.swish = 0 }
    if (at.act === 'warn' && (!b?.prey || b.dig)) { this.stampT -= dt; if (this.stampT < 0) { this.pawing++; const n = this.pawing; this.stampT = 2.1 + 1.6 * this.dice() + (n % 3 === 0 ? 3 : 0); this.ask(n % 3 === 0 && !b?.prey ? 'scrape' : 'stamp'); this.pawing = n } }
    if (this.play) {
      const p = this.play, T = LASTS[p], t = (this.playT += dt)
      if (p === 'fly-head') { const e = Math.sin(Math.PI * clamp(t / T)) ** 0.7; roll += 0.24 * e * Math.sin(t * 34); extraYaw += 0.1 * e * Math.sin(t * 34 + 1); earFlat += 0.5 * e * (0.5 + 0.5 * Math.sin(t * 34 - 1.2)) }
      if (p === 'shake') { const e = Math.sin(Math.PI * clamp(t / T)) ** 0.8; roll += 0.32 * e * Math.sin(t * 29); this.twist = 0.07 * e * Math.sin(t * 29 - 1.1); up -= 0.35 * e; earFlat += 0.6 * e * (0.5 + 0.5 * Math.sin(t * 29 - 1.2)) } else this.twist = 0
      if (p === 'fly-flank') { const e = window(t, 0.6, 1.9, T, 0.6); yaw = lerp(yaw, 2.05 * this.haunch, e); up = lerp(up, 0.28, e); nose = lerp(nose, -0.7, e); jaw += 0.12 * e * Math.max(0, Math.sin(t * 40)); w = 9 }
      if (p === 'scrape') { up = lerp(up, 0.12, window(t, 0.5, 2.9, T, 0.5)); nose = lerp(nose, -0.9, window(t, 0.5, 2.9, T, 0.5)); w = 6 }
      if (p === 'call') { const e = window(t, 0.6, 2.6, T, 0.6); up = lerp(up, 0.5, e); nose = lerp(nose, 0.32, e); jaw += 0.42 * window(t, 0.75, 2.5, 3, 0.25) * (0.9 + 0.1 * Math.sin(t * 21)); earFlat += 0.5 * e; w = 6 }
      if (t > T || (scared && p !== 'stamp')) { this.play = this.queue.shift() ?? null; this.playT = 0; this.twist = 0 }
    }
    // ---- Head: the neck takes 6 tenths of a look, the skull the rest; beyond 70 degrees all goes to the neck.
    if (eats) yaw = clamp(yaw, -0.5, 0.5); if (b) { yaw = clamp(yaw, -b.side, b.side); up = Math.max(up, -0.75) }
    const fast = scared || alert ? 9 : w, side = this.sSide.to(clamp(yaw * 0.62, -1.75, 1.75), fast * 0.85, dt), hy = this.sYaw.to(clamp(yaw, -2.35, 2.35), fast * 1.1, dt)
    // The skull keeps still: its height follows the smoothed root of the neck, not the bounce.
    const root = this.sRoot.to(g.rootY, lerp(5, moving ? 9 : 3.5, Math.max(g.run, moving ? 1 : 0)), dt), carried = clamp(1 - G - L), pace = clamp(g.walk + g.trot + g.run), cosUp = Math.max(0.45, Math.cos(this.sUp.x)), own = lerp(lerp(11, 6, g.trot), 4.5, g.run), nod = this.neck.to(0, lerp(9, own, pace), lerp(0.7, lerp(0.32, 0.5, g.trot + g.run), pace), dt, -g.accF / 0.58 * lerp(cosUp * (1 + 1.6 * g.walk), 0.8 / cosUp, g.trot) * (1 - 0.85 * clamp(g.run)) * carried), level = clamp((root - g.rootY) / 0.575 / cosUp, -0.5, 0.5) * 0.62 * g.run * carried
    const upS = this.sUp.to(up, w, dt) + soft(nod + level, 0.45), noseS = this.sNose.to(nose, w, dt) + soft(nod, 0.45) * lerp(0.35, -0.1, g.trot + g.run) - this.neck.v * 0.02
    // Muzzle on the ground: the height angle of the neck is worked out from where the root is now.
    const drink = at.act === 'drink', stretch = 1 + 0.17 * smooth(G), face = drink ? -0.7 : -1.08 + 0.14 * tear + 0.04 * Math.sin(this.t * 1.9), stepping = g.v > 0.08 && at.act !== 'drink' ? 1 : 0, clear = this.skim.to(stepping * 0.05 + 0.006 + 0.05 * tear, 9, dt), want = (g.groundAhead + clear + (b?.food ?? 0) + this.nose0 * Math.sin(b ? -(face + 0.349 + b.face) : -face) - g.rootY) / (this.neckLong * stretch), reach = Math.asin(clamp(want, -0.97, 0.9))
    this.need = clamp(this.need + (want < -0.86 ? 0.5 : want > -0.78 ? -0.25 : 0) * dt * G, 0, 0.13)
    this.long = stretch; this.up = lerp(upS, reach, smooth(G)); this.nose = lerp(noseS, face, smooth(G * 1.1)); this.side = side + this.patch.to(this.nibble + this.lookTo * G * 0.5, 5, dt) * G; this.headYaw = hy + extraYaw + this.side * G * 0.5 * (eats ? 1 : 0); this.headRoll = this.sRoll.to(-this.side * 0.18, 5, dt) + roll
    const F = this.hitT < 0.6 ? window(this.hitT, 0.09, 0.15, 0.6, 0.09) : 0; this.flinch = F
    const creep = b?.prey ? (at.act === 'stalk' ? 1.6 : at.act === 'warn' ? 0.6 : 0) : 0
    this.dropF = this.sDropF.to((down ? 0.045 + this.need : 0) + 0.15 * creep + (scared && g.v < 2 ? 0.05 : 0) - W * 0.012, down ? 3.4 : 8, dt) + 0.05 * F; this.sink = this.sSink.to(down ? 0.06 : 0, down ? 3.4 : 7, dt); this.dropH = this.sDropH.to((scared && g.v < 2.5 ? 0.09 : 0) + 0.1 * creep, creep ? 4 : 12, dt) + 0.07 * F
    this.split = this.sSplit.to(down && !drink ? 1 : 0, 4, dt); this.wide = this.sWide.to(drink ? 0.09 : down ? 0.035 : frozen ? 0.01 : 0, 4, dt)
    // Weight goes from one side to the other every few breaths, not while it listens.
    this.lean = this.sLean.to(frozen || g.v > 0.1 ? 0 : 0.016 * Math.sin(this.t * 0.37) + 0.007 * Math.sin(this.t * 0.93 + 1), 2.5, dt)
    // ---- Ears: each for itself, both to the noise when it listens. They are loose at the tip: every push from below lays them back a moment later.
    const flop = soft(this.flop.to(0, 24, 0.22, dt, g.accF * 9 * clamp(g.walk + g.trot + g.run) * carried), 0.3)
    for (let j = 0; j < 2; j++) {
      this.earT[j]! -= dt; if (this.earT[j]! < 0) { this.earT[j] = (W > 0.5 ? 0.9 : 0.8) + (W > 0.5 ? 2.6 : 3.2) * this.dice(); const d = this.dice(); this.earTo[j] = W > 0.5 ? (d < 0.72 ? -0.25 : 1.5 * d) : d < 0.35 ? -0.1 : d < 0.7 ? 0.5 + 0.5 * this.dice() : 1.2 + 0.7 * this.dice() }
      const s = j ? -1 : 1, keen = b?.prey ? 0.28 : 1 /* A hunter's ears stand up and look ahead. */, off = Number.isNaN(look) || scared ? 0 : wrap(look - hy) * s, to = scared ? 1.25 + 0.3 * Math.sin(this.t * 1.7 + j * 2) : alert ? this.earTo[j]! * keen - clamp(off, -1.2, 0.3) * 0.9 * keen : this.earTo[j]! * keen, flat = scared ? 0.5 + 0.15 * g.run : at.act === 'charge' ? (b?.dig ? 1.35 : 0.9) : at.act === 'hurt' ? 0.45 : low ? 0.12 : 0
      let f = 0; if (this.play === 'fly-ear' && (j === 0) === (this.haunch > 0)) f = Math.sin(this.playT * 52) * Math.exp(-this.playT * 5)
      this.ears[j * 2] = this.e[j * 2]!.to(to, alert ? 24 : 15, dt) + f * 0.8; this.ears[j * 2 + 1] = this.e[j * 2 + 1]!.to(flat, 14, dt) + flop * (j ? 0.85 : 1) + earFlat + Math.abs(f) * 0.35
    }
    // ---- Eyes go first and stay level; the lids follow the nose down.
    const gy = Number.isNaN(look) ? 0 : wrap(look - this.headYaw); this.gazeYaw = this.gaze.to(clamp(gy, -0.45, 0.45), 38, dt); this.gazePitch = this.eyeUp.to(clamp(-(this.nose + 0.35) * 0.7, -0.5, 0.5), 20, dt)
    this.blinkT -= dt; if (this.blinkT < 0) { this.blinkT = frozen ? 6 + 6 * this.dice() : 2.5 + 6 * this.dice(); this.blink = 0 } this.blink += dt; const doze = L > 0.99 ? 0.28 + 0.2 * smooth(Math.sin(this.t * 0.11) * 2) : G * 0.22; this.lids = Math.max(lerp(Math.max(doze, 0.2), 0.1, W) + (b?.prey ? 0.3 : 0), this.blink < 0.17 ? Math.sin(Math.PI * this.blink / 0.17) : 0, F * 0.7)
    // ---- Mouth
    const c = Math.sin(this.chewT), open = Math.max(0, Math.cos(this.chewT)); this.jaw = clamp(jaw + this.chewing * 0.028 * open + (down && this.bite < 0.45 ? 0.2 * Math.sin(Math.PI * clamp(this.bite / 0.24)) * (this.bite < 0.24 ? 1 : 0) : 0) + (drink && G > 0.95 ? 0.03 * (1 + Math.sin(this.t * 7)) : 0) + clamp(this.effort - 0.55, 0, 0.45) * 0.2, 0, 0.6); this.chew = this.chewing * c * (0.4 + 0.6 * open)
    // ---- Tail
    this.swishT -= dt; if (this.swishT < 0) { this.swishT = (calm ? 4 : 9) + 9 * this.dice(); this.swish = 0 } this.swish += dt; const sw = this.swish < 1.4 && !frozen ? 0.6 * Math.sin(this.swish * 13.5) * Math.sin(Math.PI * this.swish / 1.4) : 0
    this.tailUp = this.tUp.to((b?.tail ? (g.trot > 0.5 || g.run > 0.3 ? b.tail[1] : b.tail[0]) : scared ? 0.85 : g.trot > 0.5 ? 0.35 : 0) + (scared ? 0 : W * 0.25), 8, dt) + Math.abs(sw) * 0.25 + soft(this.wag.to(0, 15, 0.25, dt, -g.accH * 4), 0.35); this.tailSide = this.tSide.to(sw + clamp(-g.turn * 0.1, -0.3, 0.3), 22, dt) + soft(this.wag2.to(g.hip * 1.6, 11, 0.25, dt), 0.4); this.tailLag = this.tLag.to(this.tSide.v * 0.05, 14, dt)
    // ---- Breath: 15 a minute at rest, once every 0.9 s after flight, one a stride while it gallops.
    this.effort = clamp(this.effort + (g.v > 3.5 ? dt * g.v / 60 : -dt / 24)); const rate = g.run > 0.5 ? g.rate : lerp(0.25, 1.75, this.effort), b0 = this.wind; this.wind += dt * rate * (frozen && this.effort < 0.2 ? 0.45 : 1); this.puff = Math.floor(b0 + 0.5) !== Math.floor(this.wind + 0.5); this.breath = 0.5 - 0.5 * Math.cos(this.wind * Math.PI * 2)
    // ---- Late masses: belly 2.6 swings a second, throat 3.6. Pushed by what the trunk does.
    const acc = (g.accF + g.accH) / 2, k = 0.55; this.belly[1] = soft(this.by.to(acc * k, 16, 0.3, dt), 0.045) + 0.022 * g.run - 0.004 * this.breath; this.belly[0] = clamp(this.bx.to(g.turn * g.v * 0.3 + this.twist * 60, 14, 0.25, dt), -0.03, 0.03); this.belly[2] = clamp(this.bz.to(g.push * 0.5, 15, 0.3, dt), -0.03, 0.03)
    this.throat[1] = soft(this.ty.to(g.accF * 0.7, 20, 0.25, dt), 0.03) + (drink && G > 0.95 ? 0.006 * Math.sin(this.t * 6) : 0); this.throat[0] = clamp(this.tx.to(g.turn * g.v * 0.3 + roll * 90, 21, 0.22, dt), -0.025, 0.025); this.throat[2] = 0.004 * this.chew
  }
}
