import { clamp, THREE } from '@coinop/engine'
import { LAMP } from './colors.js'
import { POWERS } from './gear.js'
import { laneX } from './lanes.js'
import { paintUniforms } from './paint.js'

// Sound, sparks and shaking for everything that happens to the runner. Change how
// a move feels here, change what it does in dasher.js.

const at = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), back = new THREE.Vector3(0, 0.6, -1).normalize(), down = new THREE.Vector3(0, -1, -0.35).normalize()
/** Half steps above the first note, for fuses in a row. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]

/** Own sounds: steps, water under a slide, cloth in the wind, a fuse that clicks in. The long ones of the engine are worked out early, or a phone would stop for a moment in the middle of a run. */
export function addSounds(audio) {
  const noise = () => { let a = 0; return (k) => (a += (Math.random() * 2 - 1 - a) * k) }
  audio.define('wetstep', 0.16, () => { const n = noise(), m = noise(); return (t) => (n(0.32) * Math.exp(-t * 46) * 1.5 + m(0.75) * Math.exp(-Math.abs(t - 0.026) * 60) * 0.55 + Math.sin(t * 480 * Math.exp(-t * 20)) * Math.exp(-t * 60) * 0.6) }, 0.5)
  audio.define('drystep', 0.12, () => { const n = noise(), m = noise(); return (t) => (n(0.2) * Math.exp(-t * 60) * 1.8 + m(0.6) * Math.exp(-t * 120) * 0.5 + Math.sin(t * 420 * Math.exp(-t * 24)) * Math.exp(-t * 70) * 0.7) }, 0.5)
  audio.define('wetslide', 0.7, () => { const n = noise(), m = noise(); return (t) => (n(0.5) * 0.8 + m(0.12) * 1.6) * Math.min(1, t * 30) * Math.exp(-t * 4.4) }, 0.55)
  audio.define('cloth', 0.22, () => { const n = noise(); return (t) => n(0.2 + t) * Math.sin(Math.min(1, t / 0.22) * Math.PI) ** 2 * 1.3 }, 0.4)
  audio.define('fuse', 0.16, () => (t) => (Math.sin(t * 6.283 * 1320) * 0.5 + Math.sin(t * 6.283 * 1980) * 0.3) * Math.exp(-t * 34) + (Math.random() * 2 - 1) * Math.exp(-t * 420) * 0.4, 0.3)
  audio.define('cell', 0.34, () => (t) => (Math.sin(t * 6.283 * 660) + Math.sin(t * 6.283 * 990) * 0.6 + Math.sin(t * 6.283 * 1324) * 0.3) * Math.exp(-t * 13) * 0.6, 0.34)
  audio.define('metal', 0.5, () => { const n = noise(); return (t) => (Math.sin(t * 1130) + Math.sin(t * 1787) * 0.7 + Math.sin(t * 2903) * 0.5) * Math.exp(-t * 15) * 0.5 + n(0.4) * Math.exp(-t * 30) * 1.6 }, 0.6)
  audio.prepare(['powerup', 'levelup', 'win', 'boost', 'shield', 'swing', 'land', 'hurt'])
}

/** Draws every kind of spark once below the floor at the title, so the first real one does not make the picture stop. */
export function warmUp(fx) {
  at.set(0, -22, 26)
  for (const shape of ['dot', 'spark', 'soft', 'smoke']) fx.burst({ at, count: 2, color: '#334455', speed: 1, size: 0.1, life: 0.4, shape })
  fx.debris(at, { count: 2, size: 0.1, speed: 1, color: '#444444' }); fx.sparks(at, LAMP, 2); fx.flashLight(at, '#334455', 1, 0.1)
}

export function createFeel(ctx, runner) {
  const { audio, fx, time } = ctx, p = runner.position
  let chain = 0, quiet = 0, side = 1

  /** Drops of water from under the shoes. */
  const water = (count, speed, z = 0, spread = 0.6) => fx.burst({
    at: at.set(p.x, p.y + 0.06, p.z + z), count, speed, spread, dir: back,
    color: '#6f8294', color2: '#3c4a57', size: 0.026, life: 0.3, gravity: 13, glow: 0.12, shape: 'dot',
  })
  /** Only wet floors splash, and never up on a wall. */
  const wet = () => p.y < 0.2 && paintUniforms.uWet.value > 0.3

  /** One entry for every event of dasher.js. info is what the runner sends along. */
  const events = {
    step(effort) {
      side = -side
      const metal = runner.wall || p.y > 1
      audio.play(wet() ? 'wetstep' : 'drystep', { volume: runner.wall ? 0.5 : 0.42 + effort * 0.2, pitch: (metal ? 1.35 : 1) + side * 0.05, vary: 0.08 })
      if (wet()) water(5, 2.2 + effort * 2.4)
    },
    shift() { audio.play('cloth', { volume: 0.5, pitch: 1.1 }) },
    edge() { audio.play('cloth', { volume: 0.35, pitch: 0.8 }) },
    /** Changed lanes right in front of something big. */
    close() {
      audio.play('swing', { volume: 0.6, pitch: 1.3 })
      fx.number(at.set(p.x, p.y + 2.1, p.z), 'Last moment', { color: '#dff1ff', big: true }); fx.shake(0.1)
    },
    jump() { audio.play('cloth', { volume: 0.7, pitch: 0.85 }); audio.play('jump', { volume: 0.28, pitch: 0.8 }); if (wet()) water(9, 3) },
    /** speed: how fast the feet came down. */
    land(speed) {
      audio.play('land', { volume: clamp(speed / 18, 0.25, 0.8), pitch: 1.1 }); audio.play(wet() ? 'wetstep' : 'drystep', { volume: 0.8, pitch: 0.8 })
      if (wet()) water(14, 3.4, 0.1, 1.2)
      fx.shake(clamp((speed - 8) / 60, 0, 0.16))
    },
    slide() { audio.play('wetslide', { volume: wet() ? 0.7 : 0.4, pitch: wet() ? 1 : 0.8 }); if (wet()) water(12, 4) },
    wall() { audio.play('metal', { volume: 0.35, pitch: 0.7 }); audio.play('cloth', { volume: 0.7 }) },
    jet() { audio.play('boost', { volume: 0.8 }); fx.shake(0.25); fx.flashLight(at.copy(p), POWERS.jet.color, 60, 0.35) },
    /** The shield took a hit. */
    shield() { audio.play('shield', { volume: 0.8 }); audio.play('metal', { volume: 0.7 }); fx.tint(POWERS.shield.color, 0.28, 0.35); fx.shake(0.3) },
    /** Something big broke. */
    smash(bar) {
      fx.debris(at.set(laneX(bar.lane), 1, bar.z0 + 0.4), { count: 14, size: 0.24, speed: 8, color: '#5a5f63' }); fx.smoke(at)
      audio.play('metal', { volume: 1, pitch: 0.7 }); fx.shake(0.4)
    },
    /** kind is trip, bump, crash or fall. */
    mistake({ kind, where }) {
      chain = 0
      time.hitStop(kind === 'bump' ? 0.03 : 0.07); fx.shake(kind === 'crash' ? 0.5 : 0.3); fx.tint('#0b141d', 0.4, 0.5)
      audio.play(kind === 'fall' ? 'swing' : 'metal', { volume: 0.9, pitch: kind === 'crash' ? 0.75 : 1 }); audio.play('hurt', { volume: 0.5 })
      if (where?.z0 !== undefined) fx.sparks(at.set(p.x, p.y + 0.9, p.z + 0.4), LAMP, 12)
    },
  }

  return {
    /** Called by the runner. */
    tell(what, info) { events[what]?.(info) },
    /** Fuses in a row climb a scale. Gives back how many it are now. */
    fuse(f) {
      chain++; quiet = 0.7
      const note = SCALE[Math.min(SCALE.length - 1, Math.floor(chain / 2))]
      audio.play(f.cell ? 'cell' : 'fuse', { pitch: 2 ** (note / 12) * (f.cell ? 1 : 0.8), vary: 0, volume: 0.8 })
      fx.burst({ at: at.set(f.x, f.y, f.z + 0.3), count: f.cell ? 10 : 5, color: f.cell ? '#8ce9ff' : LAMP, speed: 2.6, dir: up, spread: 2, size: 0.05, life: 0.25, glow: 3, shape: 'spark' })
      return chain
    },
    /** A power-up was taken. */
    power(kind) {
      const { color } = POWERS[kind]
      audio.play('powerup', { volume: 0.7 }); at.set(p.x, p.y + 1.3, p.z + 0.6)
      fx.flashLight(at, color, 45, 0.4)
      fx.burst({ at, count: 26, color, color2: '#ffffff', speed: 4.5, size: 0.05, life: 0.45, glow: 3, shape: 'spark', drag: 2 })
    },
    /** Some of the lead is back. */
    gain() { audio.play('heal', { volume: 0.6 }); fx.heal(p) },
    update(dt) {
      if ((quiet -= dt) < 0) chain = 0
      if (runner.sliding && wet() && Math.random() < 0.6) water(3, 5, 0.2)
      if (runner.jetting && runner.jetT > 0) fx.burst({ at: at.set(p.x, p.y + 0.2, p.z - 0.5), count: 1, color: '#9fb6c6', color2: '#5a6b7a', speed: 5, dir: down, spread: 0.3, size: 0.3, grow: 2.5, alpha: 0.12, life: 0.5, shape: 'smoke' })
    },
  }
}
