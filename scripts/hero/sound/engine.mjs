// A ten cylinder engine in the middle of the car, idle 1000, red line 8500. Computed from its firings, at twice the rate.
// Order 1-6-5-10-2-7-3-8-4-9, the banks 90 degrees apart on shared crank pins: the pauses go 54, 90, 54, 90 degrees. Five firings a turn scream (order 5),
// the limping pairs growl below them (order 2.5). Each bank has its own pipe.
import { SR, TAU, Biquad, Pink, rng, gauss, wander, buf, clamp, lerp, smooth, db } from './dsp.mjs'
export const IDLE = 1000, RED = 8500, GEARS = [21, 31, 42, 54, 67, 80, 95]
const X = 2, FS = SR * X
class Pipe { // a tube that throws the wave back at its end, a little duller each time
  constructor(sec, back, damp) { this.b = new Float32Array(Math.ceil(sec * FS)); this.i = 0; this.r = back; this.k = Math.exp(-TAU * damp / FS); this.z = 0 }
  run(x) { const d = this.b[this.i]; this.z = d * (1 - this.k) + this.z * this.k; const y = x + this.z * this.r; this.b[this.i] = y; this.i = (this.i + 1) % this.b.length; return y } }
const bq = (t, f, q, g) => new Biquad(t, f, q, g, FS)
/**
 * bangs: single bangs in the exhaust, a strength at one sample.
 * alive: 0 the engine is off or only turned by the starter, 1 it runs; between it fires now and then (the cough).
 * rpm and load: arrays with one value per sample (48 kHz). load: 1 full throttle, 0 closed. cut: 0..1 ignition cut of a shift.
 * Gives three mono sounds seen from 1 m: exhaust (behind), intake (above the engine), metal (gears, valves).
 */
export function engine(rpm, load, { cut = null, pops = null, alive = null, bangs = null, seed = 1 } = {}) {
  const n = rpm.length, out = { exhaust: new Float32Array(n), intake: new Float32Array(n), metal: new Float32Array(n) }, R = rng(seed), g = gauss(R)
  const cyl = Array.from({ length: 10 }, (_, c) => ({ bank: c & 1, at: (c - (c & 1)) / 10 + (c & 1 ? 0.075 : 0) + (R() - 0.5) * 0.0022, ex: 1 + (R() - 0.5) * 0.26, inn: 1 + (R() - 0.5) * 0.42, u: 0, a: 1, j: 0, pop: 0, pl: 0 }))
  let th = R(), slow = 0; const w1 = wander(R, 7), w2 = wander(R, 1.3)
  const head = [new Pipe(2 * 0.74 / 560, -0.50, 3600), new Pipe(2 * 0.80 / 560, -0.50, 3400)], tail = [new Pipe(2 * 1.15 / 470, 0.34, 2200), new Pipe(2 * 1.24 / 470, 0.34, 2100)]
  const body = [0, 1].map(k => [bq('peak', 225 + 12 * k, 0.9, 4), bq('peak', 640 + 25 * k, 0.9, 6.5), bq('peak', 1150 + 60 * k, 1.2, 3.5), bq('peak', 2650, 1.1, 2.5), bq('hp', 48, 0.7)]), edge = [bq('high', 1700, 0.6, 3.5), bq('high', 1700, 0.6, 3.5)], soft = [bq('lp', 7200, 0.6), bq('lp', 6900, 0.6)], dull = [bq('lp', 3000, 0.6), bq('lp', 3000, 0.6)]
  const down = Array.from({ length: 3 }, () => [bq('lp', 19000, 0.52), bq('lp', 19000, 0.71), bq('lp', 19000, 1.9)]), hiss = [bq('bp', 1900, 0.5), bq('bp', 2100, 0.5)], popn = bq('bp', 1300, 0.45), popl = bq('lp', 5200, 0.6)
  const air = [bq('peak', 410, 2.2, 9), bq('peak', 830, 2.4, 7), bq('peak', 1480, 2, 5), bq('hp', 150, 0.7), bq('lp', 4200, 0.6)], breath = bq('bp', 1100, 0.6), chain = bq('bp', 4300, 0.8), tick = bq('bp', 5600, 1.2), pk = new Pink(R)
  let gear1 = 0, gear2 = 0, prev = 0, popE = 0, popF = 0, loadS = load[0]
  for (let i = 0; i < n; i++) {
    const L0 = clamp(load[i]) * (cut ? 1 - cut[i] : 1); loadS += (L0 - loadS) * (1 - Math.exp(-1 / (0.012 * SR))); const L = loadS, r = rpm[i] * (1 + 0.0022 * w1() + 0.0015 * w2()), k = clamp(r / RED, 0, 1.15), d = r / 60 / 2 / FS // turns of the 720 degree circle
    const ur = lerp(0.011, 0.0042, L) , ud = lerp(0.055, 0.034, L), power = (0.13 + 0.87 * L ** 0.85) * (0.42 + 0.58 * k ** 0.75), rough = lerp(0.16, 0.05, clamp(k * 2)) * lerp(1.5, 1, L), P = pops ? pops[i] : 0, life = alive ? alive[i] : 1
    if (bangs && bangs[i] > 0) popE = Math.max(popE, bangs[i])
    let e = 0, a = 0, m = 0
    for (let x = 0; x < X; x++) {
      th += d; if (th >= 1) th -= 1; const src = [0, 0]; let suck = 0, flow = 0, tk = 0
      for (const c of cyl) {
        let u = th - c.at - c.j; u -= Math.floor(u)
        if (u < 0.5 && c.u > 0.5) { c.a = Math.max(0.2, 1 + g() * rough); if (life < 1) c.a = R() < life ? 1 + 0.7 * R() : 0.16; c.j = clamp(g() * 0.0007 * (1 + 2.5 * (1 - k)), -0.003, 0.003); // a new firing of this cylinder
          if (P > 0 && R() < P) { popE = Math.max(popE, (0.35 + 1.25 * R() ** 2.2)); popF = 1 } }
        c.u = u
        const blow = u < 0.36 ? (1 - Math.exp(-u / ur)) * Math.exp(-u / ud) : 0, hump = u < 0.27 ? Math.sin(Math.PI * u / 0.27) ** 2 * 0.17 : 0
        src[c.bank] += (blow - 0.012 + hump * (0.4 + 0.6 * L)) * c.ex * c.a * power; flow += blow
        let v = u + 0.46; v -= Math.floor(v); if (v < 0.27) suck += Math.sin(Math.PI * v / 0.27) ** 1.6 * c.inn * (1 + (c.a - 1) * 0.5); if (v < 0.01) tk += 1 - v / 0.01
      }
      if (popE > 0.001) popE *= Math.exp(-1 / (0.0042 * FS)); const pn = R() * 2 - 1, bang = popE > 0.001 ? popE * (0.62 + popn.run(pn) * 2.3) : popn.run(0)
      let mixb = 0
      for (let b = 0; b < 2; b++) {
        const turb = hiss[b].run(R() * 2 - 1) * (0.07 + 0.17 * L) * (0.2 + src[b] * 1.6) * (0.25 + 0.75 * k)
        let y = head[b].run(src[b] + turb + bang * (b ? 0.8 : 1) * 0.75); y = tail[b].run(y * 0.8); y = Math.tanh(y * 0.95 + 0.22 * y * y * (y > 0 ? 1 : 0.2)) // the wave gets steeper on its way: the rasp
        y = body[b][4].run(y); for (let q = 0; q < 4; q++) y = body[b][q].run(y)
        y = edge[b].run(y); const br = clamp(0.25 + 0.55 * L + 0.35 * k + popE); y = soft[b].run(y) * br + dull[b].run(y) * (1 - br); mixb += y * (b ? 0.80 : 1.1)
      }
      const ex = mixb * 0.5
      let s = (suck - 1.35) * (0.10 + 0.90 * L ** 1.1) * (0.25 + 0.75 * k) + breath.run(R() * 2 - 1) * suck * 0.15 * L * (0.3 + 0.7 * k); for (const f of air) s = f.run(s); s = Math.tanh(s * 0.8)
      gear1 = (gear1 + r / 60 * 23 / FS) % 1; gear2 = (gear2 + r / 60 * 37 * 0.71 / FS) % 1
      const mt = (Math.sin(TAU * gear1) * 0.10 + Math.sin(TAU * gear2 + 0.5 * Math.sin(TAU * gear1)) * 0.05) * k * k * (0.4 + 0.6 * L) + chain.run(R() * 2 - 1) * (0.04 + 0.10 * k) * (0.6 + 0.4 * suck) + tick.run(tk * (R() * 0.6 + 0.4)) * 0.5
      let ye = ex, yi = s, ym = mt; for (const f of down[0]) ye = f.run(ye); for (const f of down[1]) yi = f.run(yi); for (const f of down[2]) ym = f.run(ym); e = ye; a = yi; m = ym
    }
    out.exhaust[i] = e; out.intake[i] = a; out.metal[i] = m
  }
  return out
}
/**
 * From speed and pedal to revs: gears, ignition cut on the way up, blip on the way down, overrun with crackle, limiter.
 * speed m/s, gas, brake: arrays per sample. gear optional (array). Gives rpm, load, cut, pops and a list of shifts.
 */
export function drivetrain(speed, gas, brake, { gear = null, rpm = null, slip = null, starts = null, seed = 5 } = {}) {
  const n = speed.length, o = { rpm: new Float32Array(n), load: new Float32Array(n), cut: new Float32Array(n), pops: new Float32Array(n), gear: new Uint8Array(n), shifts: [], alive: new Float32Array(n).fill(1), crank: new Float32Array(n) }, R = rng(seed)
  let G = 1; if (gear) G = Math.max(1, gear[0]); else while (G < 7 && speed[0] > GEARS[G - 1] * 0.9) G++
  const born = starts?.length ? starts[0] : -1 // the moment the first cylinder fires
  const ratio = (v, G) => Math.max(v / GEARS[G - 1] * RED, 0); let r = rpm ? rpm[0] : Math.max(IDLE, ratio(speed[0], G)), v = 0, was = gas[0], over = 0, last = -1, ph = 0, amp = 0, dir = 0, shiftT = 9, hot = 0, free = 0
  for (let i = 0; i < n; i++) {
    const dt = 1 / SR; let g2 = G; if (gear) g2 = Math.max(1, Math.round(gear[i])); else if (shiftT > 0.25) { if (speed[i] > GEARS[G - 1] * 0.975 && gas[i] > 0.1 && G < 7) g2 = G + 1; else if (G > 1 && speed[i] < GEARS[G - 2] * (brake[i] > 0.1 ? 0.84 : gas[i] > 0.9 ? 0.74 : 0.62)) g2 = G - 1 }
    if (g2 !== G) { dir = g2 > G ? 1 : -1; G = g2; shiftT = 0; o.shifts.push({ i, up: dir > 0, gear: G }) } shiftT += dt
    const slipV = slip ? 1 + clamp(slip[i]) * 0.10 : 1, clutch = G === 1 ? Math.max(ratio(speed[i], 1), speed[i] < 16 ? IDLE + 4600 * gas[i] : 0) : ratio(speed[i], G), want = Math.min(Math.max(IDLE, clutch * slipV), RED * 1.01)
    // revs follow the wheels like a weight on a spring: quick, with a little swing after each shift
    const wn = dir > 0 && shiftT < 0.12 ? 62 : dir < 0 && shiftT < 0.2 ? 48 : 85, zeta = 0.62; const stand = speed[i] < 0.6 && !rpm; if (rpm) { r = rpm[i] } else if (stand) { // out of gear: up like a needle, down like a stone
      const up = IDLE + (RED * 0.93 - IDLE) * gas[i] ** 0.8, idle = IDLE * (1 + 0.018 * Math.sin(i / SR * 7.1) + 0.012 * Math.sin(i / SR * 17.3)); v = 0; r += (up > r ? Math.min((up - r) * 9, 38000 * gas[i] ** 0.7) : -Math.min((r - Math.max(up, idle)) * 5.5, 9500)) * dt } else { v += ((want - r) * wn * wn - 2 * zeta * wn * v) * dt; r = clamp(r + v * dt, IDLE * 0.92, RED * 1.03) }
    let L = stand ? (gas[i] > 0.05 ? clamp(0.25 + gas[i] * 0.9 * (r < IDLE + (RED * 0.93 - IDLE) * gas[i] ** 0.8 - 250 ? 1 : 0.35)) : r < IDLE * 1.25 ? 0.10 : 0) : gas[i], c = 0
    if (born >= 0 && i < born + SR * 0.9) { const q = (i - born) / SR; if (q < 0) { r = q > -0.62 ? 215 * smooth(-0.62, -0.5, q) * (1 + 0.16 * Math.sin(q * 80)) : 0; o.alive[i] = q > -0.17 ? 0.16 : 0; o.crank[i] = q > -0.62 ? 1 : 0; L = q > -0.62 ? 0.25 : 0 } else { const top = 2900; r = q < 0.2 ? 215 + (top - 215) * smooth(0, 0.2, q) : IDLE + (top - IDLE) * Math.exp(-(q - 0.2) / 0.26); o.alive[i] = q < 0.16 ? 0.55 + 2.8 * q : 1; L = q < 0.22 ? 0.8 : 0.12 } v = 0; r = Math.max(r, 1) }
    if (dir > 0 && shiftT < 0.055) c = smooth(0, 0.006, shiftT); else if (dir > 0 && shiftT < 0.075) c = 1 - smooth(0.055, 0.075, shiftT) // a cut of about 60 ms
    if (dir < 0 && shiftT < 0.17) L = Math.max(L, 0.85 * smooth(0, 0.03, shiftT) * (1 - smooth(0.09, 0.17, shiftT))) // blip
    if (r > RED * 0.995 && gas[i] > 0.5 && G === 7) c = Math.max(c, Math.sin(TAU * 17 * i / SR) > 0.35 ? 0.8 : 0)
    hot += ((gas[i] > 0.5 ? r / RED : 0) - hot) * dt / (gas[i] > 0.5 ? 0.16 : 1.1); const lift = gas[i] < 0.12 && r > (stand ? 2200 : 3200) ? 1 : 0; over = lift ? over + dt : 0
    // crackle: it comes in bunches, not evenly
    ph -= dt; if (ph < 0) { ph = 0.03 + 0.16 * R() ** 1.5; amp = R() < 0.55 ? 0.25 + 0.6 * R() : 0.02 } let p = lift && over > (stand ? 0.02 : 0.05) ? amp * hot * clamp((r - (stand ? 1800 : 3000)) / 3500) * Math.exp(-over / 1.1) * 0.27 : 0
    if (dir > 0 && shiftT > 0.012 && shiftT < 0.062 && hot > 0.35) p = Math.max(p, 0.5 * r / RED) // the bark between two gears
    o.rpm[i] = r; o.load[i] = L; o.cut[i] = c; o.pops[i] = p; o.gear[i] = G; was = gas[i]
  }
  return o
}
