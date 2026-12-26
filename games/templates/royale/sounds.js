import { soundLoop, THREE } from '@ploot/engine'

// What only this island sounds like: a hand siren when the ring starts to close, heard
// from where the next ring lies, and the smoke itself, which hisses louder the closer it is.
// Steps, shots and the aircraft come from the engine, each from its own direction.

const AT = new THREE.Vector3()
export function createSounds(ctx) {
  ctx.audio.define('ring-siren', 4.6, (sr) => {
    let a = 0, b = 0, y = 0, z = 0
    return (t) => {
      // Somebody winds it up, holds it and lets it run down.
      const k = t < 1.3 ? t / 1.3 : t < 2.1 ? 1 : Math.max(0, 1 - (t - 2.1) / 2.4), f = 118 + 300 * k * (2 - k)
      a = (a + f / sr) % 1; b = (b + (f * 1.334) / sr) % 1; y += ((a < 0.5 ? 1 : -1) * 0.6 + (b < 0.5 ? 1 : -1) * 0.4 - y) * 0.13; z += (y - z) * 0.2
      return z * Math.min(1, t * 5) * Math.min(1, Math.max(0, (4.5 - t) * 1.4))
    }
  }, 0.3)
  const smoke = soundLoop(ctx, 'air-wind', 0); let loud = 0, pitch = 1
  ctx.run.own({ dispose: () => smoke.stop() })
  return {
    siren(next) { const c = ctx.camera.position, d = Math.hypot(next.x - c.x, next.z - c.z) || 1, k = Math.min(1, 14 / d); ctx.audio.play('ring-siren', { at: AT.set(c.x + (next.x - c.x) * k, c.y + 3, c.z + (next.z - c.z) * k), volume: 1 }) },
    /** Every update: how far the edge of the ring is, smaller than nothing outside. */
    update(dt) {
      const z = ctx.room.zone, c = ctx.camera.position, on = z && z.hurt > 0, far = on ? z.r - Math.hypot(c.x - z.x, c.z - z.z) : 99
      const want = far < 0 ? 1.5 : Math.max(0, 1 - far / 34) * 1.3, low = far < 0 ? 0.55 : 0.8
      loud += (want - loud) * Math.min(1, dt * 3); pitch += (low - pitch) * Math.min(1, dt * 3); smoke.volume(loud); smoke.pitch(pitch)
    },
  }
}
