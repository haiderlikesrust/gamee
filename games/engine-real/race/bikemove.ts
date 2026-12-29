// How a superbike moves. Nothing here knows the picture: runs in Node, the same everywhere, in steps of one length.
//
// A motorbike cannot simply turn. It balances on two round tyres like a broom on a hand: whoever wants to lean it to the
// right has to move the tyres to the LEFT first, by steering against the bend, and then it falls into the lean by itself.
// So the only thing that is commanded here is what a rider commands, a lean, and what the tyres have to do sideways
// follows from the balance: first against the bend, then into it. The rest is loads and grip: braking lifts the back,
// the engine lifts the front, and whatever a tyre is asked for beyond its grip makes it slide.
//
// World: x east, y up, z south, metres, seconds. Axes of the bike: x LEFT, y up, z forward. lean > 0 and turn > 0 go RIGHT,
// steer > 0 is the bar to the LEFT. x, z is the place on the road below the middle of the bike, where the tyres touch.
//
//   const m = new BikeMove(course).put(s, side, speed);  each step of the game (1/60 s), twice: m.step(hands)

/** What the bike has to know about a road. Every Course of the race fits. */
export interface BikeRoad {
  readonly length: number; readonly step: number; readonly count: number; readonly bends: ArrayLike<number>
  at(x: number, z: number, out: RoadSpot): unknown; point(s: number, side: number, out: XYZ): unknown; half(s: number): number
  touch?(from: XYZ, to: XYZ, radius: number, out: RoadWall): boolean
}
// biome-ignore lint: these are the shapes of types.ts, loose enough for a test road.
interface RoadSpot { i: number; s: number; side: number; y: number; yaw: number; bend: number; nx: number; ny: number; nz: number; ground: any; grip: number }
interface RoadWall { depth: number; nx: number; ny: number; nz: number; s: number }
interface XYZ { x: number; y: number; z: number }

export interface BikeTune {
  /** Bike and rider together, kg. */ mass: number
  /** Metres from the middle of the bike to its centre of mass, forward, and above the road. */ centre: [number, number]
  /** Grip of a tyre, front and rear. */ mu: [number, number]
  /** Watts at the rear wheel, and speed at the red line in each gear, m/s. */ power: number; gears: readonly number[]
  /** Newtons for (m/s)2 with the chest on the tank; sitting up it is half as much again. */ drag: number
  /** Farthest lean, rad, for somebody who can, and for beginners. */ most: number; mild: number
  /** Fastest fall into a lean, rad/s, and how hard it is started, rad/s2. */ flick: number; throwIn: number
  /** Springs at the wheels, N/m, share of the best damping. */ spring: [number, number]; damp: number
}
export const BIKE: BikeTune = { mass: 220, centre: [-0.02, 0.6], mu: [1.6, 1.62], power: 142e3, gears: [41, 53, 63, 71.5, 79, 86], drag: 0.232, most: 0.96, mild: 0.86, flick: 1.5, throwIn: 6.6, spring: [17e3, 24e3], damp: 0.55 }
/** Steps a second. Two of them for one step of a game. */ export const BIKE_STEP = 1 / 120

/** What the hands and the body want. */
export interface BikeHands {
  gas: number; brake: number; /** -1 to 1, + is right. */ turn: number
  /** easy: the bike goes round with the road for a part, brakes itself before a bend that is too tight, and cannot fall by a mistake with gas or brake.
   *  full: turn is the lean; both brakes, wheelies and slides are his own business, and he can fall.  aim: `lean` in rad, for computers and films. */
  mode: 'easy' | 'full' | 'aim'
  lean?: number
  /** Rear brake alone, 0 to 1. */ rear?: number
  /** Weight back and arms pulled, 0 to 1: holds a wheelie while there is gas. Below 0: weight forward, holds the back up under the brake. */ pull?: number
  /** How far the tyres may be asked for more than they have before the electronics step in, 0 to 1. Default 0.3, full 0.55. */ loose?: number
  /** easy: how much of the road it takes by itself, 0 to 1. Default 0.8. */ help?: number
}
/** For whoever makes the sound. One object, always the same. */
export interface BikeVoice {
  /** 0 to 1 of the red line, 14,500 a minute. */ rpm: number; /** 1 pulls, 0 rolls, -1 is pushed by the bike and crackles. */ load: number; gear: number
  /** 1 or -1 in the one step in which the gear changes. */ shift: -1 | 0 | 1; clutch: number
  /** Tyres over their grip, front and rear, 0 to 1. */ skid: [number, number]; /** Metal and leather on the road, 0 to 1. */ scrape: number
  speed: number; /** m/s of the air at his head. */ wind: number; /** A bang in the exhaust in this step, 0 to 1. */ pop: number; ground: number
}
/** While he lies on the road: bike and rider go their own ways. */
export interface BikeDown {
  on: boolean; t: number; /** low: a wheel slid away, high: thrown over it, hit: against a wall. */ kind: 'low' | 'high' | 'hit'
  /** Way and turning of the bike. */ vx: number; vz: number; wy: number; dl: number
  /** Rider: place of his hips above the road, way, the way his head points, how far he has rolled about that and how fast, 0 on his feet as he sat. */
  x: number; y: number; z: number; ux: number; uy: number; uz: number; yaw: number; roll: number; wr: number; wh: number
  /** Metres his lowest point is above the road. */ air: number; /** Arms and legs pulled in 1, let go 0. */ curl: number
  /** Grip of leather and metal on what is under them now, for sparks and dust. */ rub: number
}

const G = 9.81, TAU = 6.283185307, clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }, turned = (d: number) => (d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d)
/** Half the distance of the axles, radius across each tyre, radius of the wheels. As in bike.ts. */
const HALF = 0.72, CROWN = [0.0582, 0.097] as const, WHEEL = [0.3, 0.33] as const, BASE = 2 * HALF, ROUND = (CROWN[0] + CROWN[1]) / 2
/** How high the bike has to lie for each lean from 50 degrees on, every 5, so that nothing of it is in the road: on its left side, on its right. Measured on the shape (race-work/bike2/ride/look.ts). */
const LIE = [[0.03, 0.035, 0.043, 0.062, 0.088, 0.152, 0.231, 0.308, 0.383], [0.03, 0.035, 0.043, 0.062, 0.088, 0.152, 0.231, 0.308, 0.383]] as const
const spot = (): RoadSpot => ({ i: -1, s: 0, side: 0, y: 0, yaw: 0, bend: 0, nx: 0, ny: 1, nz: 0, ground: 0, grip: 1 })

export class BikeMove {
  x = 0; y = 0; z = 0; /** m/s along its way. */ v = 0; /** Where it goes, and where the nose points. */ way = 0; yaw = 0
  /** rad and rad/s. */ lean = 0; dl = 0; /** Bar as seen, + left. */ steer = 0
  /** Front wheel off the road, rad, and rear wheel off the road. */ wheelie = 0; stoppie = 0
  /** Nose against the way, rad: the back has come round. Below 0 the nose is to the right of the way. */ slide = 0
  /** Metres each spring is pushed in beyond its rest, front and rear. */ readonly travel = [0, 0]; readonly spin = [0, 0]
  /** What gas and brakes really do, after the hands have moved. */ gas = 0; brake = 0; rear = 0
  gear = 1; /** 0 to 1 of the red line. */ rpm = 0.09; /** 1 is pulled. */ clutch = 0; /** Foot on the lever: -1, 0, 1. */ pedal: -1 | 0 | 1 = 0
  /** g forward, to the right, and along the bike's own up. */ ahead = 0; aside = 0; load = 1
  /** Newtons on the road, front and rear. */ readonly loads = [1000, 1100]; /** Share of its grip that each tyre is asked for. */ readonly use = [0, 0]
  /** m/s that the tread of the rear tyre runs faster than the road, below 0 slower. */ slip = 0
  /** Shaking of bar and body, 0 to 1. */ shake = 0; /** Metres from the peg on the inside to the road. */ peg = 0.3
  /** What the rider wants to do now, for his body: rad. */ intent = 0; /** Air pushed away by somebody ahead, 0 to 1. */ draft = 0; /** His body, always a little ahead of the bike: chest on the tank 0 to 1, sitting up against the wind 0 to 1, hips -1 left to 1 right, eyes in rad to the right of the nose. */ tuck = 0; sit = 0; hang = 0; look = 0; private dhang = 0; private dtuck = 0; private dsit = 0; private dlook = 0
  clock = 0; /** False on the grid: held on the brake, the engine may be revved. */ enabled = true; /** It touched a wall in this step, m/s. */ hit = 0; hitX = 0; hitZ = 0
  readonly front = spot(); readonly back = spot(); readonly down: BikeDown = { on: false, t: 0, kind: 'low', vx: 0, vz: 0, wy: 0, dl: 0, x: 0, y: 0, z: 0, ux: 0, uy: 0, uz: 0, yaw: 0, roll: 0, wr: 0, wh: 0, air: 0, curl: 0, rub: 0 }
  readonly voice: BikeVoice = { rpm: 0.09, load: 0, gear: 1, shift: 0, clutch: 0, skid: [0, 0], scrape: 0, speed: 0, wind: 0, pop: 0, ground: 0 }
  /** Where the model stands: origin and turn, after this step and after the one before. */ readonly now = new Float64Array(7); readonly was = new Float64Array(7)
  private readonly wall: RoadWall = { depth: 0, nx: 0, ny: 0, nz: 0, s: -1 }; private acc = 0; private dw = 0; private ds = 0; private dslide = 0; private readonly hv = [0, 0]; private readonly h = [0, 0]; private pause = 0; private since = 1; private wob = 0; private dwob = 0; private weave = 0; private dweave = 0; private slope = 0; private crest = 0; private start = 0; private wash = 0; private free = 0; private pressed = 0; private lift = 0; private readonly A: XYZ = { x: 0, y: 0, z: 0 }; private readonly B: XYZ = { x: 0, y: 0, z: 0 }

  constructor(readonly road: BikeRoad, readonly tune: BikeTune = BIKE) {}

  /** At a metre of the course, metres to the left of its middle. At speed in a bend he already leans as the bend needs it. */
  put(s: number, side = 0, speed = 0) {
    const p = this.A; this.road.point(s, side, p); const o = this.back; o.i = this.front.i = -1; this.road.at(p.x, p.z, o); this.wall.s = -1; const b = this.bendAt(s); this.place(p.x, p.z, o.yaw, speed); if (speed > 8) { this.lean = this.intent = clamp(this.leans(clamp(-speed * speed * b, -13, 13)), -this.tune.mild, this.tune.mild); this.hang = Math.sign(this.lean) * smooth(0.2, 0.75, Math.abs(this.lean)); this.gas = 0.4; this.seat(); this.was.set(this.now) } return this
  }
  place(x: number, z: number, yaw: number, speed = 0) {
    this.clock = 0; this.told = 0; this.x = x; this.z = z; this.yaw = this.way = yaw; this.v = speed; this.tuck = this.sit = this.hang = this.look = this.dhang = this.dtuck = this.dsit = this.dlook = this.lean = this.dl = this.steer = this.wheelie = this.stoppie = this.slide = this.acc = this.dw = this.ds = this.dslide = this.pause = this.wob = this.dwob = this.weave = this.dweave = this.slip = this.wash = this.crest = this.gas = this.brake = this.rear = this.intent = this.shake = this.hit = this.lift = 0
    this.gear = 1; const g = this.tune.gears; while (this.gear < g.length && speed > g[this.gear - 1]! * 0.86) this.gear++; this.rpm = Math.max(0.09, speed / g[this.gear - 1]!); this.clutch = speed < 1 ? 1 : 0; this.pedal = 0; this.since = 1; this.start = speed < 5 ? 1 : 0; this.down.on = false; this.pressed = 0
    this.sample(); this.h[0] = this.front.y; this.h[1] = this.back.y; this.travel[0] = this.travel[1] = 0; this.slope = (this.front.y - this.back.y) / BASE; this.hv[0] = this.hv[1] = this.slope * speed; this.seat(); this.was.set(this.now); return this
  }
  private sample() { const s = Math.sin(this.yaw) * HALF, c = Math.cos(this.yaw) * HALF; this.road.at(this.x + s, this.z + c, this.front); this.road.at(this.x - s, this.z - c, this.back); this.y = (this.front.y + this.back.y) / 2 }

  /** Sideways push that holds a lean, m/s2 to the right. Hips on the inside help, wide round tyres cost. */
  holds(lean: number, hang = this.hang) { const [a, u] = this.arms(lean, hang); return (G * a) / u }
  /** The lean that a push needs. */
  leans(push: number, hang = Math.sign(push) * smooth(2, 9, Math.abs(push))) { let l = Math.atan(push / G); for (let i = 0; i < 5; i++) l += Math.atan(push / G) - Math.atan(this.holds(l, hang) / G); return l }
  /** Where the centre of mass is, seen from the place where the tyres touch: to the right and up. */
  private arms(lean: number, hang: number): [number, number] { const s = 0.05 * hang, h = this.tune.centre[1] - ROUND, a = Math.sin(lean), c = Math.cos(lean); return [h * a + s * c, ROUND + h * c - s * a] }

  /** One step of BIKE_STEP. */
  step(o: BikeHands, dt = BIKE_STEP) {
    this.was.set(this.now); this.clock += dt; this.hit = 0; const V0 = this.voice; if (++this.told > 1) { V0.shift = 0; V0.pop = 0; this.told = 0 }
    if (this.down.on) { this.tumble(dt); this.seat(); this.tell(); return }
    const T = this.tune, M = T.mass, v = Math.max(this.v, 0), full = o.mode === 'full', hands = this.enabled, loose = clamp(o.loose ?? (full ? 0.55 : 0.3)), pull = clamp(o.pull ?? 0, -1, 1)
    this.sample(); const f = this.front, b = this.back, slope = (f.y - b.y) / BASE, gf = f.grip, gr = b.grip
    // A crest lets it float, a dip presses it down.
    const soft = 1 - Math.exp(-dt * 14), was = this.slope; this.slope += (slope - was) * soft; this.crest += (clamp((v * (this.slope - was)) / dt, -6, 9) - this.crest) * soft; const g = G + this.crest
    // Hands are not switches: gas comes in a tenth of a second, the brake is built up while the fork goes down.
    const e = (r: number) => 1 - Math.exp(-dt * r); let gas = hands ? clamp(o.gas) : 0, brake = clamp(o.brake), rear = clamp(o.rear ?? 0), turn = clamp(o.turn, -1, 1)

    // ---- The lean he wants.
    const grip = Math.min(gf * T.mu[0], gr * T.mu[1]), holds = this.leans(grip * 0.93 * g), cap = Math.min(o.mode === 'easy' ? T.mild : T.most, holds), slow = Math.atan((v * v * 0.34) / G); let want: number
    if (o.mode === 'aim') want = clamp(o.lean ?? 0, -cap, cap)
    else {
      want = turn * (full ? 1 : 0.6 + 0.4 * Math.abs(turn)) * cap
      const help = full ? 0 : clamp(o.help ?? 0.8)
      if (help > 0 && v > 3) {
        // Where he will be in a second if nobody does anything: near the edge the road pulls him back, all of it.
        const L = this.fast(v), bend = this.bendAt(b.s + v * 0.45), aside = v * Math.sin(turned(this.way - b.yaw)), room = this.road.half(b.s) - 2.2, soon = b.side + aside * 1.1 - 0.5 * this.holds(this.lean) - 0.5 * v * v * bend, out = clamp(soon > room ? soon - room : soon < -room ? soon + room : 0, -4, 4), near = smooth(0, 1.5, Math.abs(out)), share = Math.max(help, near * Math.min(1, help * 1.6))
        want = clamp(want * (1 - 0.75 * near * (out * turn < 0 ? 1 : 0)) + this.leans(clamp(-v * v * bend, -13, 13)) * share + this.leans(clamp(aside * 1.1 * (1 - 0.8 * Math.abs(turn)) + out * 2.4, -7, 7), 0) * help, -cap, cap)
        const over = v - L; if (over > 0) { gas *= 1 - clamp(over * 0.4); brake = Math.max(brake, clamp(over * 0.14, 0, 0.75) * Math.min(1, help * 1.6)) }
      }
    }
    want = clamp(want, -Math.min(cap, slow), Math.min(cap, slow)); if (!hands) want = 0; this.intent = want

    this.body(dt, v, want, gas, brake)

    // ---- How he gets there: he throws it in, lets it fall and catches it. Fast wheels are gyros and resist.
    const wheels = 1 / (1 + 0.75 * (v / 80) ** 2), A = T.throwIn * wheels * (full || o.mode === 'aim' ? 1 : 0.85), R = T.flick * (0.55 + 0.45 * wheels) * (full || o.mode === 'aim' ? 1 : 0.88), left = want - this.lean, [a1, u1] = this.arms(want, Math.abs(this.hang) * Math.sign(want)), spare = this.limit * u1 - g * Math.abs(a1), C = left * want > 0 ? Math.min(A, Math.max(0.6, (spare * 0.9) / (a1 * a1 + u1 * u1 + 0.055))) : A, rate = Math.sign(left) * Math.min(R, Math.abs(left) * 4.6, Math.sqrt(1.1 * C * Math.abs(left)))
    // Catching it costs grip on top of what the bend takes: the deeper he is, the softer he lays it down.
    this.acc += (clamp((rate - this.dl) * 10, -A, A) - this.acc) * e(26)
    // The push of the tyres that makes the bike fall just so. Too much for them, and it falls by itself.
    const [arm, up] = this.arms(this.lean, this.hang), I = arm * arm + up * up + 0.055, balance = smooth(1.2, 4.5, v)
    const all = T.mu[0] * gf * g, dF = Math.min(this.pushes, all * (full ? 0.8 : 0.3)), ask = (g * arm - I * this.acc) / up, most = Math.max(1, Math.sqrt(all * all - dF * dF), o.mode === 'easy' ? (Math.abs(g * arm) / up) * 1.2 : 0); this.limit = most; const push = clamp(ask, -most, most)
    const fall = (g * arm - push * up) / I; this.dl += (fall * balance + (clamp((rate - this.dl) * 10, -A, A)) * (1 - balance)) * dt; this.lean += this.dl * dt
    const deep = Math.abs(this.lean); this.wash = Math.abs(ask) > most * 1.02 && deep > 0.5 ? this.wash + dt : Math.max(0, this.wash - dt * 2)

    // ---- Engine, clutch and gears.
    this.gears(dt, gas, brake, v, V0); this.gas += (gas - this.gas) * e(gas > this.gas ? 9 : 16); const up1 = brake - this.brake; this.brake += clamp(up1, -9 * dt, 5.5 * dt); this.rear += (Math.max(rear, this.brake * 0.35) - this.rear) * e(14)
    const k = clamp(Math.max(v / T.gears[this.gear - 1]!, 0.5 + 0.2 * this.start), 0, 1.02), T0 = 1 - 0.9 * (k - 0.82) ** 2 - 9 * Math.max(0, k - 0.94) ** 2, force = hands && this.pause <= 0 ? Math.min((T.power * k * T0 * 1.09) / Math.max(v, 9), 3300) * this.gas * (1 - 0.25 * this.start) : 0
    // Engine brake: only when the gas is shut and the chain pushes back.
    const coast = (1 - clamp(this.gas * 5)) * (60 + 190 * this.rpm) * smooth(2, 9, v)

    // ---- Loads. g is what presses it down, felt stronger in a lean.
    const [cz, high] = T.centre, h = high, ga = Math.hypot(g, push), toF = HALF - cz, toR = HALF + cz, liftF = (ga * toR) / h, liftR = (ga * toF) / h
    let ax = force / M, dec = brake > 0 || this.brake > 0 ? this.brake * 1.32 * G : 0
    // Rear tyre: side and drive share one grip.
    const Nr = Math.max(0.05, (g * toF + ax * h) / BASE), side = (push * toF) / BASE, own = T.mu[1] * gr * Nr, pulls = 1 - 0.42 * smooth(0.35, 0.95, deep), uLat = Math.abs(side) / own, limit = 0.97 + 0.55 * loose * loose, room = Math.sqrt(Math.max(0, limit * limit - uLat * uLat)) * own * pulls // on its shoulder a tyre holds sideways, it does not pull as well
    ax = Math.min(ax, Math.max(room, 0.12 * own)); let u = 0
    // A wheelie: as much lift as he allows it, and less gas before it goes over.
    const wanted = pull > 0 ? pull * 0.62 : full ? 0.10 : 0.045, hold = (ga * (toR * Math.cos(this.wheelie) - h * Math.sin(this.wheelie))) / (h * Math.cos(this.wheelie) + toR * Math.sin(this.wheelie))
    ax = Math.min(ax, Math.max(0, hold + (wanted - this.wheelie) * 13 - this.dw * 3.6))
    if (pull > 0 && this.wheelie < pull * 0.5) this.dw += pull * 1.5 * dt * smooth(3, 8, v) * this.gas
    // Brakes: the front one alone could turn it over; the electronics keep the tyre from locking.
    const ownF = T.mu[0] * gf * Math.max(0.05, (g * toR + dec * h) / BASE), latF = Math.abs(((full ? push : Math.abs(ask) > Math.abs(push) ? ask : push) * toR) / BASE), most1 = Math.sqrt(Math.max(0.02, 1 - Math.min(0.97, latF / ownF) ** 2)) * ownF * 0.97 / 0.94, wantS = pull < 0 ? -pull * 0.45 : full ? 0.05 : 0.015
    const holdS = (ga * (toF * Math.cos(this.stoppie) - h * Math.sin(this.stoppie))) / (h * Math.cos(this.stoppie) + toF * Math.sin(this.stoppie)); dec = Math.min(dec, most1, Math.max(0, (this.stoppie > 0 || wantS > 0.02 ? holdS : holdS * 0.97) + (wantS - this.stoppie) * 12 - this.ds * 3.4)); if (!hands) dec = v > 0.05 ? 8 : 0
    this.use[0] = Math.hypot(latF, dec * 0.92) / ownF; const lock = clamp(rear * 1.5 - Math.max(0.15, (g * toF - dec * h) / BASE / 5)) * smooth(2, 6, v)
    if (this.start > 0) this.start = Math.max(0, v > T.gears[0]! * 0.62 ? 0 : this.start - (gas > 0.1 && hands ? dt * 0.55 : 0))

    const air = T.drag * (1.35 - 0.35 * this.tuck) * (1 - 0.28 * this.draft), along = ax - dec - lock * 2.2 - coast / M - (air * v * v) / M - G * this.slope - (v > 0.1 ? 0.13 + (b.ground >= 2 ? 1.6 : 0) : 0)
    this.pushes = clamp(-along, 0, 14) * 0.9; const v1 = Math.max(0, v + along * dt); this.ahead += ((v1 - v) / dt / G + this.slope - this.ahead) * e(18); this.v = v1; this.aside += (push / G - this.aside) * e(18); this.load = ga / G
    // Front wheel up, rear wheel up.
    const J = h * h + 0.5 + 0.34, lifts = (a: number, t: number, arm1: number) => (a * (h * Math.cos(t) + arm1 * Math.sin(t)) - ga * (arm1 * Math.cos(t) - h * Math.sin(t))) / J
    this.dw += (lifts(ax - Math.max(0, dec), this.wheelie, toR) - 0.9 * this.dw * (this.wheelie > 0 ? 1 : 0)) * dt; this.wheelie += this.dw * dt; if (this.wheelie <= 0) { if (this.dw < -0.15) { this.hv[0]! += this.dw * 0.55; this.dwob += this.dw * 0.25 * smooth(15, 50, v) } this.wheelie = 0; this.dw = Math.max(0, this.dw) }
    this.ds += (lifts(dec - ax, this.stoppie, toF) - 0.9 * this.ds * (this.stoppie > 0 ? 1 : 0)) * dt; this.stoppie += this.ds * dt; if (this.stoppie <= 0) { if (this.ds < -0.15) this.hv[1]! += this.ds * 0.55; this.stoppie = 0; this.ds = Math.max(0, this.ds) }

    // ---- The back comes round when it is asked for more than it has.
    u = Math.hypot(uLat, (ax + coast / M) / (own * pulls)) + lock * 0.5; this.use[1] = u; const over = Math.max(0, u - 1), to = -Math.sign(this.lean) * smooth(0.12, 0.4, deep) * clamp(over * 0.95, 0, o.mode === 'easy' ? 0.1 : 0.6) + (lock > 0 ? Math.sin(this.clock * 3.1) * 0.05 * lock : 0)
    this.dslide += ((to - this.slide) * 30 - this.dslide * 5.6) * dt; this.slide += this.dslide * dt
    const spinTo = this.loads[1]! < 40 ? 0 : lock > 0.05 ? -v * lock * 0.8 : Math.min(9, over * 17) + Math.max(0, ax) * 0.045 - dec * 0.02 + (this.start > 0 ? 1.6 * gas * loose * 2 * smooth(9, 2, v) : 0); this.slip += (spinTo - this.slip) * e(spinTo > this.slip ? 9 : 15)

    // ---- Round it goes.
    const c1 = push * (1 - 0.10 * Math.min(1, over * 3)); this.way = turned(this.way - (v > 0.3 ? (c1 / Math.max(v, 2.5)) * balance : 0) * dt - (1 - balance) * turn * 0.34 * v * dt); this.yaw = turned(this.way + this.slide + this.weave * 0.25)
    const bent = v > 1 ? push / Math.max(v * v, 4) : 0, bar = Math.atan(BASE * (bent * balance + (1 - balance) * turn * 0.34)) * Math.cos(this.lean) * (1 + 1.3 * smooth(12, 30, v))
    // The bar shakes at seven beats a second, the whole bike sways at two and a half; the faster, the longer.
    const rough = (this.front.y - this.h[0]! - this.travel[0]!) * 0, bump = this.bumps(v) + rough, w1 = TAU * 7.1, d1 = 0.34 - 0.24 * smooth(25, 85, v) + 0.12 * this.brake; this.dwob += (bump * 5.5 * smooth(18, 70, v) * (1.3 - 0.8 * clamp(this.loads[0]! / 1100)) - w1 * w1 * this.wob - 2 * d1 * w1 * this.dwob) * dt; this.wob = clamp(this.wob + this.dwob * dt, -0.05, 0.05)
    const w2 = TAU * 2.4, d2 = 0.5 - 0.3 * smooth(30, 85, v); this.dweave += (this.gusts() * 0.55 * smooth(30, 85, v) + this.dwob * 0.10 - w2 * w2 * this.weave - 2 * d2 * w2 * this.dweave) * dt; this.weave += this.dweave * dt
    this.steer += (clamp(-bar - this.slide * 0.9 + this.wob, -0.5, 0.5) - this.steer) * e(38)
    this.shake = clamp(Math.max(this.shake * Math.exp(-dt * 5), Math.abs(this.wob) * 26, 0.62 * smooth(25, 84, v), b.ground >= 2 ? 0.8 * smooth(4, 20, v) : 0))

    const px = this.x, pz = this.z; this.x += Math.sin(this.way) * v1 * dt; this.z += Math.cos(this.way) * v1 * dt
    this.springs(dt, ga, ax, dec, h, T); this.turnWheels(dt, v1, lock)
    this.peg = 0.351 * Math.cos(deep) - 0.29 * Math.sin(deep) + ROUND * (1 - Math.cos(deep)) - ((this.travel[0]! + this.travel[1]!) / 2) * Math.cos(deep)

    // ---- Walls, and what ends on the road.
    if (this.road.touch) {
      const A0 = this.A, B0 = this.B; A0.x = px; A0.y = this.y; A0.z = pz; B0.x = this.x; B0.y = this.y; B0.z = this.z
      if (this.road.touch(A0, B0, 0.42, this.wall)) { const w = this.wall, into = -(Math.sin(this.way) * w.nx + Math.cos(this.way) * w.nz) * v1; this.x += w.nx * w.depth; this.z += w.nz * w.depth
        if (into > 0) { this.hit = into; this.hitX = w.nx; this.hitZ = w.nz; if (into > (full ? 6.5 : 9) || (full && deep > 0.5 && into > 5)) { this.crash('hit'); this.seat(); this.tell(); return }
          const tx = -w.nz, tz = w.nx, s = Math.sign(Math.sin(this.way) * tx + Math.cos(this.way) * tz) || 1; this.way = Math.atan2(tx * s + w.nx * 0.03, tz * s + w.nz * 0.03); this.v = Math.max(0, v1 - into * 0.35 - 0.6); this.dl += Math.sign(w.nx * -Math.cos(this.way) + w.nz * Math.sin(this.way)) * Math.min(0.5, into * 0.12) } } }
    if (deep > 1.1 && o.mode !== 'easy') this.crash('low'); else if (this.wash > 0.32 && full) this.crash('low'); else if (Math.abs(this.slide) > 0.5 && o.mode !== 'easy') this.crash('high')
    this.seat(); this.tell()
  }
  /** Steps since the last bang or shift: both stay for two, so that a step of the game always sees them. */ private told = 0
  /** m/s2 the tyres can push sideways, from the last step. */ private limit = 14
  /** He moves before the bike does: for a bend that is coming his hips are half out of the seat while it still runs straight, and his eyes are at its exit. */
  private body(dt: number, v: number, want: number, gas: number, brake: number) {
    const s = this.back.s, k = v > 8 ? this.bendAt(s + v * 0.9 + 6) : 0, soon = this.leans(clamp(-v * v * k, -13, 13)), to = Math.sign(want) * smooth(0.2, 0.75, Math.abs(want)), early = Math.sign(soon) * smooth(0.3, 0.85, Math.abs(soon)) * 0.62, L = Math.abs(this.lean) / 0.95
    // Half way from one side to the other he passes over the seat, not before the bike comes up.
    const other = early * to < 0 && Math.abs(this.lean) > 0.35, hips = Math.abs(to) >= Math.abs(early) || other ? to : early, tight = smooth(28, 52, v) * smooth(0.25, 0.75, gas) * (1 - smooth(0.25, 0.8, L)) * (1 - 0.8 * Math.abs(early)) * (1 - smooth(0.02, 0.2, brake)), up = smooth(0.1, 0.6, brake) * smooth(6, 24, v) * (1 - 0.6 * smooth(0.3, 0.9, L)) + 0.4 * smooth(5, 1, v)
    let eyes = 0; if (v > 2 && this.road.bends.length) { const P = this.A; this.road.point(s + 14 + v * 1.15, 0, P); eyes = clamp(-turned(Math.atan2(P.x - this.x, P.z - this.z) - this.yaw) * 2.4, -0.85, 0.85) } else eyes = clamp(want * 0.6, -0.7, 0.7)
    this.dhang += ((hips - this.hang) * 38 - this.dhang * 11.5) * dt; this.hang += this.dhang * dt; this.dtuck += ((tight - this.tuck) * 22 - this.dtuck * 9.4) * dt; this.tuck += this.dtuck * dt; this.dsit += ((up - this.sit) * 52 - this.dsit * 11.5) * dt; this.sit += this.dsit * dt; this.dlook += ((eyes - this.look) * 40 - this.dlook * 12.6) * dt; this.look += this.dlook * dt
  }
  /** What brakes and engine took from the front tyre in the last step, m/s2. */ private pushes = 0

  /** Six gears. The box shifts by itself, without a hole in the pull: a cut of 45 thousandths up, a stab of gas down. */
  private gears(dt: number, gas: number, brake: number, v: number, V0: BikeVoice) {
    const tops = this.tune.gears, on = this.enabled; this.pause = Math.max(0, this.pause - dt); this.since += dt; this.pressed = Math.max(0, this.pressed - dt); if (!this.pressed) this.pedal = 0
    const now = (v + Math.max(0, this.slip)) / tops[this.gear - 1]!
    if (on && this.gear < tops.length && gas > 0.25 && now > 0.955 && this.since > 0.25) { this.pedal = 1; this.pressed = Math.max(this.pressed, 0.06); if (now > 0.975 && this.wheelie < 0.2) { this.gear++; this.pause = 0.045; this.since = 0; this.pressed = 0.11; V0.shift = 1; V0.pop = 0.55 + 0.45 * gas; this.told = 0 } }
    else if (this.gear > 1 && this.since > 0.24 && v < tops[this.gear - 2]! * (brake > 0.15 ? 0.86 : gas > 0.85 ? 0.74 : 0.62)) { this.gear--; this.since = 0; this.pedal = -1; this.pressed = 0.13; this.free = 0.11; V0.shift = -1; V0.pop = brake > 0.1 ? 0.5 : 0.2; this.told = 0 }
    // Revs. While the clutch slips they follow the hand; a free engine jumps up and falls back a little slower.
    this.free = Math.max(0, this.free - dt); const road = now, slips = !on || this.start > 0 || v < tops[0]! * 0.12; let to = road + (this.free > 0 ? 0.07 : 0) - (this.pause > 0 ? 0.05 : 0); if (slips) to = Math.max(road, on ? 0.09 + 0.6 * gas * Math.max(this.start, 0.25) : 0.09 + 0.86 * gas)
    if (!on && this.rpm > 0.93) to = 0.86 + 0.05 * Math.sin(this.clock * 90) // the limiter
    const old = this.rpm; this.rpm += (clamp(to, 0.085, 1.02) - this.rpm) * (1 - Math.exp(-dt * (slips ? (to > this.rpm ? 9 : 4.2) : 34))); if (V0.pop === 0 && gas < 0.05 && this.rpm > 0.5) { const n = Math.floor(this.clock * 13), r = Math.sin(n * 127.1 + 3.7) * 43758.5; if (Math.floor((this.clock - dt) * 13) !== n && r - Math.floor(r) < (old - this.rpm > 0 ? 0.42 : 0.2) * smooth(0.45, 0.8, this.rpm)) { V0.pop = 0.25 + 0.4 * (r * 7 - Math.floor(r * 7)); this.told = 0 } }
    const c = !on ? 1 : this.start > 0 ? smooth(0.05, 0.9, this.start) : v < 1.5 ? 1 : this.free > 0 ? 0.45 : 0; this.clutch += (c - this.clutch) * (1 - Math.exp(-dt * 18))
  }
  /** Springs: they feel the road, the brake, the engine and the weight of a bend. The fork goes down, the rear comes up. */
  private springs(dt: number, ga: number, ax: number, dec: number, h: number, T: BikeTune) {
    const M = T.mass, y = [this.front.y + this.wavy(this.front.s, this.v), this.back.y + this.wavy(this.back.s + 3.1, this.v)], vy = this.slope * this.v, move = (M * (dec - ax) * h) / BASE, hard = (ga / G - 1) * 0.45, sinks = (ga / G - 1) * 0.6 // a bend pushes both in, 20 to 30 mm at 50 degrees; brake, engine and air never pull a wheel to the end of its way
    for (let i = 0; i < 2; i++) {
      const share = i ? 0.514 : 0.486, m = M * share, k = T.spring[i]!, c = 2 * T.damp * Math.sqrt(k * m), f = y[i]! - this.h[i]!, more = i ? (dec > ax ? -move * 0.62 : -move * 0.42) : move > 0 ? move * 1.0 : move * 0.3, extra = sinks * m * G
      let up = k * f + c * (vy - this.hv[i]!) - more - extra; if (f > 0.055) up += (f - 0.055) * k * 7; if (f < -0.024) up += (f + 0.024) * k * 2.2
      this.hv[i] = this.hv[i]! + (up / m) * dt; this.h[i] = this.h[i]! + this.hv[i]! * dt; const n = y[i]! - this.h[i]!; if (n > 0.078) this.h[i] = y[i]! - 0.078; else if (n < -0.055) this.h[i] = y[i]! + 0.055; this.travel[i] = clamp(n, -0.05, 0.078)
      this.loads[i] = Math.max(0, (i ? this.stoppie : this.wheelie) > 0.004 ? 0 : m * G + (i ? -move : move) + hard * 2.2 * m * G + clamp(k * f * 0 + c * (vy - this.hv[i]!) * 0.4, -500, 900))
    }
    if (this.wheelie > 0) this.travel[0] = Math.max(-0.05, this.travel[0]! - this.wheelie * 0.4); if (this.stoppie > 0) this.travel[1] = Math.max(-0.05, this.travel[1]! - this.stoppie * 0.4)
  }
  private turnWheels(dt: number, v: number, lock: number) { const f = this.wheelie > 0.01 ? 0.995 : 1; void lock; this.free1 = this.wheelie > 0.01 ? this.free1 * f : v; this.spin[0] = (this.spin[0]! + (this.free1 / (WHEEL[0] - CROWN[0] * (1 - Math.cos(this.lean)))) * dt) % (TAU * 700); this.spin[1] = (this.spin[1]! + (Math.max(0, v + this.slip) / (WHEEL[1] - CROWN[1] * (1 - Math.cos(this.lean)))) * dt) % (TAU * 900) }
  private free1 = 0
  /** Long waves of the road under a wheel, metres: what the springs work on between bumps. Always the same at one place. */
  private wavy(s: number, v: number) { return (Math.sin(s * 0.171) * Math.sin(s * 0.043 + 1) * 0.0085 + Math.sin(s * 0.47 + 2) * Math.sin(s * 0.113) * 0.005 + Math.sin(s * 1.31) * Math.sin(s * 0.29 + 0.6) * 0.0022) * smooth(3, 25, v) }
  /** Unevenness as the front tyre feels it, and gusts of the air: never the same twice along the road, always the same at one place. */
  private bumps(v: number) { const s = this.front.s; return (Math.sin(s * 2.03) * Math.sin(s * 0.61 + 1) + 0.6 * Math.sin(s * 3.7 + 2) * Math.sin(s * 0.23) + 0.5 * Math.sin(s * 0.9 + this.front.side)) * Math.min(1, v / 40) * (this.front.ground >= 1 ? 2.4 : 1) }
  private gusts() { const t = this.clock, s = this.front.s; return Math.sin(t * 2.1 + s * 0.013) * Math.sin(t * 0.83 + 1) + 0.7 * Math.sin(t * 5.3 + s * 0.04) * Math.sin(t * 1.27) }

  // ---- What lies ahead: for the help, for computers and for the rider's eyes.
  /** Bend of the road at a metre, over some 16 metres. */
  bendAt(s: number) { const c = this.road, n = c.count; let q = 0; if (!c.bends.length) return 0; const i = Math.round(s / c.step); for (let j = -4; j <= 4; j++) q += c.bends[(((i + j) % n) + n) % n]!; return q / 9 }
  /** The speed at which the bends of the next seconds can still be reached, for beginners. */
  private fast(v: number) { let least = 999; const g = this.holds(this.tune.mild * 0.86, 1) * Math.min(1, this.back.grip + 0.03); for (let d = 0; d < 20 + v * 3.4; d += 6) { const k = Math.abs(this.bendAt(this.back.s + d)); if (k > 1e-4) least = Math.min(least, Math.sqrt(g / k + 2 * 6.6 * Math.max(0, d - v * 0.35))) } return least }

  // ---- On the road without wheels.
  /** Throws him off. It looks bad and is over in seconds; both stay whole. */
  crash(kind: BikeDown['kind']) {
    const d = this.down; if (d.on) return; const s = Math.sin(this.way), c = Math.cos(this.way), v = this.v, side = Math.sign(this.lean) || 1, w = this.wall; d.on = true; d.t = 0; d.kind = kind; d.vx = s * v; d.vz = c * v; d.dl = this.dl; d.wy = -side * 0.7
    // He starts where he sat; his hips hung to the inside.
    d.x = this.x - c * side * 0.35 * Math.sin(Math.abs(this.lean)); d.z = this.z + s * side * 0.35 * Math.sin(Math.abs(this.lean)); d.y = this.y; d.ux = d.vx * 0.97; d.uz = d.vz * 0.97; d.uy = 0; d.yaw = this.yaw; d.roll = this.lean; d.wr = this.dl; d.wh = 0; d.air = 0.25; d.curl = 0.2
    if (kind === 'low') { d.dl = side * Math.max(1.2, Math.abs(this.dl)); d.wr = side * 2.2; d.wh = side * 0.5; d.air = 0.12 }
    // The rear tyre bites again and throws both upright and over.
    if (kind === 'high') { d.dl = -side * 5.2; d.uy = 3.4; d.wr = -side * 3.4; d.ux += c * side * 1.8; d.uz -= s * side * 1.8; d.air = 0.4; d.wy = side * 1.6; d.wh = -side * 0.8 }
    if (kind === 'hit') { const into = -(d.vx * w.nx + d.vz * w.nz); d.vx += w.nx * into * 1.3; d.vz += w.nz * into * 1.3; d.vx *= 0.75; d.vz *= 0.75; d.ux += w.nx * into * 1.25; d.uz += w.nz * into * 1.25; d.uy = 1.8 + Math.min(2, into * 0.12); d.dl = this.lean * 2 + side * 2.5; d.wr = side * 3; d.wy = side * 2.2; d.wh = 1.2; d.air = 0.35; this.hit = Math.max(this.hit, into) }
    this.wheelie = this.stoppie = this.dw = this.ds = 0; this.v = 0; this.brake = this.gas = 0
  }
  private tumble(dt: number) {
    const d = this.down, o = this.back, L = this.lean; d.t += dt; this.sample(); const soft = o.ground >= 2
    // The bike falls on its side and slides: metal on asphalt holds little, gravel more. It lies on bar end, peg and tail.
    const deep = Math.abs(L), side = Math.sign(L) || Math.sign(d.dl) || 1, rest = 1.235; d.dl += (G / 0.62) * Math.sin(L) * dt * (deep < rest ? 1 : 0); let l = L + d.dl * dt; if (Math.abs(l) >= rest) { l = Math.sign(l) * rest; if (Math.abs(d.dl) > 0.8) { d.dl *= -0.22; d.wy += side * Math.min(1, Math.abs(d.dl)) * 0.5 } else d.dl = 0 } this.lean = l
    const lying = smooth(0.9, 1.15, Math.abs(l)), v = Math.hypot(d.vx, d.vz), stop = (soft ? 6.4 : 1.2 + 3.1 * lying) * dt, k = v > stop ? (v - stop) / v : 0; d.vx *= k; d.vz *= k; d.rub = lying * smooth(0.5, 6, v)
    d.wy *= Math.exp(-dt * (0.25 + 1.6 * (1 - smooth(0, 14, v)))); this.yaw = turned(this.yaw + d.wy * dt * smooth(0, 3, v)); this.slope *= 1; this.shake = 0.5 * lying * smooth(2, 20, v); this.travel[0]! *= Math.exp(-dt * 5); this.travel[1]! *= Math.exp(-dt * 5); this.steer += (side * -0.32 * lying - this.steer) * (1 - Math.exp(-dt * 4)); this.slide = 0; this.slip = 0; this.h[0] = this.front.y - this.travel[0]!; this.h[1] = this.back.y - this.travel[1]!; this.hv[0] = this.hv[1] = 0
    const px = this.x, pz = this.z; this.x += d.vx * dt; this.z += d.vz * dt; this.spin[0]! += (v / WHEEL[0]) * (1 - lying) * dt + lying * 9 * Math.exp(-d.t * 0.8) * dt; this.spin[1]! += (v / WHEEL[1]) * (1 - lying) * dt + lying * 14 * Math.exp(-d.t) * dt; this.rpm += (0.09 * (d.t < 2 ? 1 : 0) - this.rpm) * (1 - Math.exp(-dt * 2.5)); this.ahead = 0; this.aside = 0; this.loads[0] = this.loads[1] = 0; this.use[0] = this.use[1] = 0
    const wall = (x0: number, z0: number, x1: number, z1: number, r: number) => { if (!this.road.touch) return false; const A = this.A, B = this.B; A.x = x0; A.y = B.y = this.y; A.z = z0; B.x = x1; B.z = z1; return this.road.touch(A, B, r, this.wall) }
    if (wall(px, pz, this.x, this.z, 0.6)) { const w = this.wall, i = -(d.vx * w.nx + d.vz * w.nz); this.x += w.nx * w.depth; this.z += w.nz * w.depth; if (i > 0) { d.vx = (d.vx + w.nx * i * 1.3) * 0.86; d.vz = (d.vz + w.nz * i * 1.3) * 0.86; d.wy += clamp(i * 0.15, 0, 1.5) * side; this.hit = i; this.hitX = w.nx; this.hitZ = w.nz } }
    // He slides on hip and shoulder, then rolls over a few times, slower and slower, and comes to lie on his back.
    const u = Math.hypot(d.ux, d.uz), low = d.air <= 0.001; d.uy -= G * dt; d.air += d.uy * dt; if (d.air <= 0) { d.air = 0; if (d.uy < -1.4) { d.uy *= -0.24; d.wr += Math.sign(d.wr || side) * 1.2 } else d.uy = 0 }
    if (low) { const q = 6.6 * dt, m = u > q ? (u - q) / u : 0; d.ux *= m; d.uz *= m }
    const rolls = smooth(0.35, 0.9, d.t) * smooth(3, 8, u), dir = Math.sign(d.wr || side), pose = 2.7, near = Math.round((d.roll - pose * dir) / TAU) * TAU + pose * dir
    d.wr += ((dir * Math.min(7.5, 1.2 + u * 0.42) - d.wr) * 3.4 * rolls + ((near - d.roll) * 9 - d.wr * 5) * (1 - smooth(1.5, 5.5, u)) * (low ? 1 : 0) - (low ? d.wr * 0.7 * (1 - rolls) : 0)) * dt; d.roll += d.wr * dt
    // Long things slide lengthwise and roll crosswise: his head comes round to the side of the way.
    const across = Math.atan2(d.ux, d.uz) + dir * (Math.PI / 2) * smooth(0.3, 1.3, d.t); d.wh += (clamp(turned(across - d.yaw) * 5, -2.6, 2.6) * smooth(1, 6, u) - d.wh) * (1 - Math.exp(-dt * 2.2)); d.yaw = turned(d.yaw + d.wh * dt)
    d.curl += ((u > 5 ? 0.45 : 0.1) - d.curl) * (1 - Math.exp(-dt * 3)); const qx = d.x, qz = d.z; d.x += d.ux * dt; d.z += d.uz * dt; if (wall(qx, qz, d.x, d.z, 0.45)) { const w = this.wall, i = -(d.ux * w.nx + d.uz * w.nz); d.x += w.nx * w.depth; d.z += w.nz * w.depth; if (i > 0) { d.ux = (d.ux + w.nx * i * 1.2) * 0.9; d.uz = (d.uz + w.nz * i * 1.2) * 0.9; d.wr *= 0.6 } }
    this.road.at(d.x, d.z, RIDER); d.y = RIDER.y
  }
  /** Both lie still, or the time is up: put it back now. */
  get done() { const d = this.down; return d.on && (d.t > 6 || (d.t > 2.2 && Math.hypot(d.vx, d.vz) < 0.4 && Math.hypot(d.ux, d.uz) < 0.2)) }

  // ---- Where the model stands.
  /** Round tyres on the road, springs, lean and lifted wheels, worked into one place and one turn. Nothing sinks in and nothing floats: both tyres touch at the point where their round section meets the slope of the road. */
  private seat() {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), lean = this.lean + this.weave * 0.9, a = Math.sin(lean), c = Math.cos(lean), f = this.front, b = this.back
    // Between the places where the tyres touch; left is level.
    let fx = sy * BASE, fy = f.y - b.y, fz = cy * BASE, l = 1 / Math.hypot(fx, fy, fz); fx *= l; fy *= l; fz *= l; const lx = cy, lz = -sy; let ux = fy * lz, uy = fz * lx - fx * lz, uz = -fy * lx; ux = ux * c - lx * a; uy *= c; uz = uz * c - lz * a
    const P = (o: RoadSpot, k: number, r: number, t: number) => { const q = r + t; return [this.x + sy * k + r * o.nx - q * ux, o.y + r * o.ny - q * uy, this.z + cy * k + r * o.nz - q * uz] as const }, A = P(f, HALF, CROWN[0], this.travel[0]!), B = P(b, -HALF, CROWN[1], this.travel[1]!)
    fx = A[0] - B[0]; fy = A[1] - B[1]; fz = A[2] - B[2]; l = 1 / Math.hypot(fx, fy, fz); fx *= l; fy *= l; fz *= l
    let Lx = uy * fz - uz * fy, Ly = uz * fx - ux * fz, Lz = ux * fy - uy * fx; l = 1 / Math.hypot(Lx, Ly, Lz); Lx *= l; Ly *= l; Lz *= l; ux = fy * Lz - fz * Ly; uy = fz * Lx - fx * Lz; uz = fx * Ly - fy * Lx
    let x = (A[0] + B[0]) / 2, y = (A[1] + B[1]) / 2, z = (A[2] + B[2]) / 2
    const t = this.wheelie - this.stoppie; if (Math.abs(t) > 1e-5) { // About the axle of the wheel that stays down.
      const k = t > 0 ? -HALF : HALF, h = t > 0 ? WHEEL[1] + this.travel[1]! : WHEEL[0] + this.travel[0]!, ax = x + ux * h + fx * k, ay = y + uy * h + fy * k, az = z + uz * h + fz * k, s1 = Math.sin(t), c1 = Math.cos(t), Fx = fx * c1 + ux * s1, Fy = fy * c1 + uy * s1, Fz = fz * c1 + uz * s1; ux = ux * c1 - fx * s1; uy = uy * c1 - fy * s1; uz = uz * c1 - fz * s1; fx = Fx; fy = Fy; fz = Fz; x = ax - ux * h - fx * k; y = ay - uy * h - fy * k; z = az - uz * h - fz * k
    }
    if (this.down.on) { const deg = Math.abs(lean) * 57.2958, q = clamp((deg - 50) / 5, 0, 7.999), i = Math.floor(q), T = LIE[lean > 0 ? 1 : 0]; y += Math.max(0, T[i]! + (T[i + 1]! - T[i]!) * (q - i) - ROUND * (1 - c)) * smooth(48, 56, deg) }
    // Quaternion out of left, up, forward.
    const o = this.now, m00 = Lx, m11 = uy, m22 = fz, tr = m00 + m11 + m22; let qx: number, qy: number, qz: number, qw: number
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; qw = s / 4; qx = (uz - fy) / s; qy = (fx - Lz) / s; qz = (Ly - ux) / s }
    else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; qw = (uz - fy) / s; qx = s / 4; qy = (ux + Ly) / s; qz = (fx + Lz) / s }
    else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; qw = (fx - Lz) / s; qx = (ux + Ly) / s; qy = s / 4; qz = (fy + uz) / s }
    else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; qw = (Ly - ux) / s; qx = (fx + Lz) / s; qy = (fy + uz) / s; qz = s / 4 }
    // The same half of the ball as before, so that the two steps can be blended.
    const w = this.was, k = qx * w[3]! + qy * w[4]! + qz * w[5]! + qw * w[6]! < 0 ? -1 : 1; o[0] = x; o[1] = y; o[2] = z; o[3] = qx * k; o[4] = qy * k; o[5] = qz * k; o[6] = qw * k
  }
  private tell() {
    const V = this.voice, d = this.down, on = d.on; V.rpm = this.rpm; V.load = on ? 0 : this.gas > 0.03 ? this.gas : -smooth(0.3, 0.8, this.rpm); V.gear = this.gear; V.clutch = this.clutch; V.speed = on ? Math.hypot(d.vx, d.vz) : this.v; V.wind = V.speed * (1 - 0.35 * this.tuck)
    V.skid[0] = on ? 0 : clamp((this.use[0]! - 0.96) * 6) * smooth(3, 9, this.v); V.skid[1] = on ? 0 : clamp(Math.abs(this.slip) / 5 - 0.12); V.scrape = on ? d.rub : this.peg < 0.004 ? smooth(4, 14, this.v) * clamp(0.4 - this.peg * 30) : 0; V.ground = this.back.ground
  }
  /** What a microphone at a place that moves would hear of it: metres away, the factor for every pitch, and 1 if it is before the bike, -1 if it is behind (the exhaust is loud there). */
  hear(at: XYZ, move: XYZ | null, out: { distance: number; pitch: number; front: number }) {
    const dx = at.x - this.x, dy = at.y - this.y - 0.6, dz = at.z - this.z, l = Math.max(0.3, Math.hypot(dx, dy, dz)), on = this.down.on, vx = on ? this.down.vx : Math.sin(this.way) * this.v, vz = on ? this.down.vz : Math.cos(this.way) * this.v, to = (vx * dx + vz * dz) / l, from = move ? (move.x * dx + move.y * dy + move.z * dz) / l : 0
    out.distance = l; out.pitch = (343 - from) / Math.max(120, 343 - to); out.front = (Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dz) / l; return out
  }
  /** Everything that decides how it goes on, in one line: for tests that two screens agree. */
  mark() { return [this.x, this.y, this.z, this.v, this.way, this.lean, this.dl, this.slide, this.wheelie, this.rpm, ...this.now, ...this.travel].join() }
}
const RIDER = spot()

// ---- A way round for computers and films ---------------------------------------
/** Speeds for every sample of a course on a line, m/s. nerve 1 leans as far as the bike can. line: metres to the left of the middle for each sample. */
export function bikePlan(course: BikeRoad & { line?: ArrayLike<number>; ys?: ArrayLike<number> }, o: { nerve?: number; line?: ArrayLike<number>; tune?: BikeTune; top?: number } = {}) {
  const n = course.count, h = course.step, T = o.tune ?? BIKE, line = o.line ?? course.line ?? new Float32Array(n), m = (i: number) => ((i % n) + n) % n, nerve = o.nerve ?? 0.92, bent = new Float32Array(n), slope = new Float32Array(n), speed = new Float32Array(n), test = new BikeMove(course, T), at = (i: number) => line[m(i)]!
  const side = test.holds(T.most * 0.985, 1) * nerve, stop = 9.4 * nerve, S = spot(), P: XYZ = { x: 0, y: 0, z: 0 }
  for (let i = 0; i < n; i++) { let q = 0; for (let j = -8; j <= 8; j++) q += ((course.bends[m(i + j)]! + (at(i + j - 5) - 2 * at(i + j) + at(i + j + 5)) / (25 * h * h)) * (9 - Math.abs(j))) / 81; bent[i] = q; slope[i] = (at(i + 2) - at(i - 2)) / (4 * h); course.point(i * h, at(i), P); course.at(P.x, P.z, S); speed[i] = Math.min(o.top ?? 83.5, Math.sqrt((side * Math.min(1, S.grip + 0.04)) / Math.max(1e-5, Math.abs(q)))) }
  const left = (v: number, i: number) => Math.sqrt(Math.max(0.05, 1 - ((v * v * bent[i]!) / (side * 1.06)) ** 2))
  const run = () => {
  for (let i = 2 * n; i > 0; i--) { const v = speed[m(i + 1)]!; speed[m(i)] = Math.min(speed[m(i)]!, Math.sqrt(v * v + 2 * (stop * left(v, m(i)) + (T.drag * 1.4 * v * v) / T.mass) * h)) }
  for (let i = 0; i < 2 * n; i++) { const v = speed[m(i - 1)]!; speed[m(i)] = Math.min(speed[m(i)]!, Math.sqrt(v * v + 2 * Math.max(0.05, Math.min(10, (T.power * 0.9) / T.mass / Math.max(v, 10)) * left(v, m(i - 1)) - (T.drag * v * v) / T.mass) * h)) }
  }; run()
  // From one side to the other takes time: no bend after bend faster than he can lay it over.
  for (let k = 0; k < 6; k++) { const L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = Math.atan((speed[i]! ** 2 * bent[i]!) / G); let bad = 0
    for (let i = 0; i < n; i++) { const a = m(i - 5), c = m(i + 5), v = speed[i]!, r = (Math.abs(L[c]! - L[a]!) * v) / (10 * h), top = 0.95 / (1 + 0.45 * (v / 80) ** 2); if (r > top) { bad++; const f = Math.max(0.93, (top / r) ** 0.34); for (let j = -8; j <= 8; j++) { const q = m(i + j); speed[q] = Math.min(speed[q]!, v * f * (1 + 0.004 * Math.abs(j))) } } } if (!bad) break; run() }
  let time = 0; for (let i = 0; i < n; i++) time += h / speed[i]!; return { speed, bent, slope, line, time }
}
export type BikePlan = ReturnType<typeof bikePlan>
/** Rides along a plan: writes gas, brake and lean. It looks as far ahead as the bike needs to fall into a lean, like a rider. */
export function bikePilot(b: BikeMove, p: BikePlan, out: BikeHands, o: { skill?: number; aside?: number } = {}): BikeHands {
  const c = b.road, n = c.count, h = c.step, S = b.back, s = (b.front.s + (b.front.s < b.back.s - 100 ? c.length : 0) + b.back.s) / 2, m = (x: number) => ((Math.round(x / h) % n) + n) % n, V = Math.max(b.v, 3), i = m(s), skill = o.skill ?? 1, off = turned(b.way - S.yaw), aside = V * Math.sin(off), side = (b.front.side + b.back.side) / 2, err = side - p.line[i]! - (o.aside ?? 0), errV = aside - V * p.slope[i]!
  // Push to the left that the line will want when the lean is there, and what brings it back onto the line.
  let bend = 0, now = p.bent[i]!; for (let j = 0; j < 5; j++) bend += p.bent[m(s + V * (0.24 + j * 0.07))]! / 5; now *= V * V; const has = -b.holds(b.lean), push = V * V * bend - clamp(0.62 * clamp(err, -4, 4) + 1.5 * errV + 0.25 * (has - now), -4.5, 4.5)
  out.mode = 'aim'; const to = b.leans(clamp(-push, -16, 16)); out.lean = b.intent + (to - b.intent) * 0.16; out.turn = clamp(out.lean / b.tune.most, -1, 1)
  const goal = Math.min(p.speed[m(s + V * 0.18)]!, p.speed[m(s + V * 0.05)]! + 1) * skill, d = goal - b.v; out.gas = clamp(d * 0.55 + (d > -0.4 ? 0.42 * (goal / 84) ** 2 + 0.1 : 0)); out.brake = d < -0.7 ? clamp(-d * 0.3) : 0; if (out.brake > 0.05) out.gas = 0; return out
}
