import { air, clamp, footstep, gunSound, Rng, sound, THREE } from '@ploot/engine'

// Quiet, so that one hears what matters: the own steps, wind, birds, hoofs in the leaves, a snort when a stag has noticed something, and
// from time to time a stag that roars far away and so tells where the herd is.

const V = new THREE.Vector3()

export function createSound(ctx, scene) {
  // Its own dice: nobody hears a run that our server plays again, so what is heard must not use up the chance of the run.
  const { audio } = ctx, chance = new Rng(97); let bed = null, roar = 6
  /** The engine is silent beyond 90 m. A howl and a roar carry much further: from there they come out of the same direction, quieter by the same law. */
  const fades = (d) => Math.min(1, 7 / (7 + Math.max(0, d - 3) * 0.75)), afar = (name, m, up, o) => { const c = ctx.camera.position; V.set(m.at.x, scene.land.height(m.at.x, m.at.z) + up, m.at.z).sub(c); const d = V.length(); if (d > 80) V.multiplyScalar(80 / d); audio.play(name, { ...o, at: V.add(c), volume: o.volume * (d > 80 ? fades(d) / fades(80) : 1) }) }
  const noise = (seed) => { const r = new Rng(seed); return () => r.next() * 2 - 1 }
  audio.define('hunt:leaf', 0.34, () => { const n = noise(3), q = noise(8); let a = 0, b = 0, e = 0; return (t) => { a += (n() - a) * 0.6; b += (a - b) * 0.12; e *= 0.985; if (q() > 0.985 - 0.02 * Math.exp(-t * 6)) e = 0.4 + 0.6 * Math.abs(q()); return clamp((a - b) * e * 1.6 * Math.exp(-t * 8) * Math.min(1, t * 90), -1, 1) } }, 0.5)
  audio.define('hunt:hoof', 0.3, () => { const n = noise(11); let a = 0, b = 0; return (t) => { a += (n() - a) * 0.35; b += (a - b) * 0.08; return clamp(Math.sin(6.283 * (62 - 60 * t) * t) * Math.exp(-t * 26) * 0.9 + (a - b) * 0.9 * Math.exp(-t * 17), -1, 1) * Math.min(1, t * 200) } }, 0.7)
  audio.define('hunt:snort', 0.42, () => { const n = noise(21); let a = 0, b = 0; return (t) => { const k = 0.18 + 0.2 * Math.exp(-t * 9); a += (n() - a) * k; b += (a - b) * 0.05; return clamp((a - b) * 2.4 * Math.min(1, t * 55) * Math.exp(-t * 9) * (0.8 + 0.2 * Math.sin(6.283 * 46 * t)), -1, 1) } }, 0.6)
  // Deep in the chest, in short pushes, each one falling.
  audio.define('hunt:grunt', 0.62, (rate) => { const n = noise(41); let ph = 0, a = 0, b = 0, y1 = 0, y2 = 0; return (t) => { const u = (t % 0.2) / 0.2, push = t < 0.6 ? Math.sin(Math.PI * Math.min(1, u * 1.25)) ** 0.8 * (u < 0.8 ? 1 : 0) : 0, f = 74 - 20 * u + 7 * n(); ph += f / rate; const src = (2 * (ph % 1) - 1) * 0.75 + n() * 0.5, w = (6.283 * (300 + 160 * push)) / rate, r = Math.exp(-w / 5), y = src * (1 - r) + 2 * r * Math.cos(w) * y1 - r * r * y2; y2 = y1; y1 = y; a += (y - a) * 0.4; b += (a - b) * 0.01; return clamp((a - b) * 3.2 * push * Math.min(1, t * 60), -1, 1) } }, 0.8)
  audio.define('hunt:roar', 2.3, (rate) => {
    // A rough voice: a buzzing throat through two resonances that open and close again.
    const n = noise(31); let ph = 0, a1 = 0, a2 = 0, b1 = 0, b2 = 0; const band = (x, f, q, s) => { const w = (6.283 * f) / rate, r = Math.exp(-w / (2 * q)), y = x * (1 - r) + 2 * r * Math.cos(w) * s[0] - r * r * s[1]; s[1] = s[0]; s[0] = y; return y }, A = [0, 0], B = [0, 0]; void a1; void a2; void b1; void b2
    return (t) => { const u = t / 2.3, open = Math.sin(Math.PI * Math.min(1, u * 1.12)) ** 0.7, f = 92 + 38 * Math.sin(Math.PI * u) + 5 * Math.sin(t * 41) + 6 * n(); ph += f / rate; const saw = 2 * (ph % 1) - 1, src = saw * 0.7 + n() * 0.35; return clamp((band(src, 360 + 260 * open, 3.4, A) * 2.4 + band(src, 930 + 300 * open, 5, B) * 1.3) * open * Math.min(1, t * 8) * Math.min(1, (2.3 - t) * 4), -1, 1) }
  }, 0.8)
  // A growl: a rattle low in the throat, thirty pushes a second that swell twice, breath between the teeth over it.
  audio.define('hunt:growl', 2.6, (rate) => { const n = noise(61); let ph = 0, pu = 0, a = 0, b = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0; return (t) => { const e = Math.min(1, t * 7) * Math.min(1, (2.6 - t) * 3) * (0.72 + 0.28 * Math.sin(6.283 * (0.62 * t - 0.12))), h = n(); a += (h - a) * 0.02; const f = 88 + 14 * Math.sin(6.283 * 0.55 * t) + 60 * a; ph += f / rate; pu += (29 + 40 * a) / rate; const gate = Math.max(0, 1 - 1.7 * (pu % 1)) ** 1.5, src = (2 * (ph % 1) - 1) * (0.25 + 0.75 * gate) * 0.8 + h * (0.12 + 0.35 * gate), w = (6.283 * (430 + 120 * e)) / rate, r = Math.exp(-w / 7), y = src * (1 - r) + 2 * r * Math.cos(w) * y1 - r * r * y2; y2 = y1; y1 = y; const v = (6.283 * 1250) / rate, q = Math.exp(-v / 9), z = src * (1 - q) + 2 * q * Math.cos(v) * z1 - q * q * z2; z2 = z1; z1 = z; const x = y * 1.5 + z * 0.8 + src * 0.12; b += (x - b) * 0.006; return clamp((x - b) * 1.5 * e, -1, 1) } }, 0.8)
  // A howl: a clear voice that climbs quickly, stands, wavers a little and sinks at the end. Each wolf has its own pitch.
  audio.define('hunt:howl', 4.4, (rate) => { const n = noise(51); let ph = 0, a = 0, b = 0; return (t) => { const u = t / 4.4, up = 1 - Math.exp(-t * 3.4), f = 208 + 212 * up + 26 * Math.sin(Math.PI * Math.min(1, u * 1.5)) - 150 * Math.max(0, u - 0.72) ** 1.4 * 3 + 5 * Math.sin(t * 27) * up, e = Math.min(1, t * 3.2) * Math.min(1, (4.4 - t) * 1.6) * (0.75 + 0.25 * Math.sin(Math.PI * u)); ph += f / rate; a += (n() - a) * 0.12; b += (a - b) * 0.02; const w = 6.283185 * ph; return clamp((Math.sin(w) * 0.62 + Math.sin(2 * w + 0.6) * 0.2 + Math.sin(3 * w + 1.1) * 0.09 + Math.sin(4 * w) * 0.035 + (a - b) * 0.22) * e, -1, 1) } }, 0.8)
  return {
    begin() { bed ??= air(ctx, { wind: 0.22, birds: 0.3, place: 'open' }); roar = 5 }, stop() { bed?.stop(); bed = null },
    /** wind 0 to 1. A quiet stag calls from its herd now and then. */
    frame(dt, wind, herds) { bed?.set({ wind: 0.12 + 0.3 * wind }); if ((roar -= dt) > 0) return; roar = 24 + chance.next() * 16; const h = herds.list.filter((q) => q.alarm < 0.3 && !(q.runs > 0) && q.members.some((m) => !m.hit && m.kind === 'red')); if (!h.length) return; const m = h[Math.floor(chance.next() * h.length)].members.find((q) => !q.hit && q.kind === 'red'); afar('hunt:roar', m, 1.5, { volume: 1.5, pitch: 0.92 + chance.next() * 0.16 }) },
    step(x, z, speed, low) { const f = scene.land.floor(x, z), run = speed > 2.4, v = low ? 0.34 : run ? 1 : 0.62; footstep(ctx, f === 'grass' ? 'grass' : 'dirt', undefined, { run, gear: run }); if (f !== 'grass') audio.play('hunt:leaf', { volume: v, vary: 0.25 }) },
    hoof(x, z, speed) { audio.play(speed > 2.5 ? 'hunt:hoof' : 'hunt:leaf', { at: V.set(x, scene.land.height(x, z) + 0.1, z), volume: speed > 2.5 ? 1 : 0.28, vary: 0.16 }) },
    snort(m) { audio.play('hunt:snort', { at: V.set(m.at.x, scene.land.height(m.at.x, m.at.z) + 1.5, m.at.z), volume: 1.3 }) },
    /** The pack: the first one, then the others over it, as they lift their heads. */ howl(pack) { for (const [i, m] of pack.slice(0, 4).entries()) ctx.time.after(0.9 + i * 0.9 + (i ? 0.7 : 0), () => afar('hunt:howl', m, 0.8, { volume: i ? 2.4 : 3.2, pitch: [1, 0.86, 1.12, 0.94][i], vary: 0.02 })) },
    /** Wild boar. how: 0 startled, 1 angry, 2 it comes. */ grunt(m, how) { const at = V.set(m.at.x, scene.land.height(m.at.x, m.at.z) + 0.7, m.at.z); audio.play('hunt:grunt', { at, volume: [1.1, 1.7, 2][how], pitch: [1.12, 0.9, 1][how] }); if (how) audio.play('hunt:snort', { at, volume: 1.2, pitch: 0.7 }) },
    /** A wolf shows its teeth. how: 0 it growls and does not stop, 1 it comes. */ growl(m, how) { const at = V.set(m.at.x, scene.land.height(m.at.x, m.at.z) + 0.6, m.at.z); audio.play('hunt:growl', { at, volume: [2, 2.3][how], pitch: [1, 1.2][how] }) },
    /** Something heavy runs him over. */ knock(m) { audio.play('hunt:hoof', { at: V.set(m.at.x, scene.land.height(m.at.x, m.at.z) + 0.8, m.at.z), volume: 1.8, pitch: 0.5 }); sound(ctx, 'cloth', { volume: 1.2 }); ctx.time.after(0.42, () => { audio.play('hunt:leaf', { volume: 1.2, pitch: 0.6 }); audio.play('hunt:hoof', { volume: 1, pitch: 0.55 }) }) },
    shot() { gunSound(ctx, 'marksman') }, bolt() { sound(ctx, 'bolt', { volume: 0.9 }) }, empty() { sound(ctx, 'dry-fire') }, raise(up) { sound(ctx, 'cloth', { volume: up ? 0.8 : 0.5 }) },
    /** He bends down and pulls. */ lift() { sound(ctx, 'cloth', { volume: 0.9 }) },
    /** The body comes onto his shoulders, or onto the leaves. */ weight(m, up) { audio.play('hunt:hoof', { at: V.set(m.at.x, scene.land.height(m.at.x, m.at.z) + (up ? 1.4 : 0.2), m.at.z), volume: up ? 0.7 : 1.3, pitch: 0.62 }); sound(ctx, 'cloth', { volume: 1 }); if (!up) audio.play('hunt:leaf', { volume: 0.9, pitch: 0.7 }) },
    /** The bullet arrives. */ hit(what, at) { const d = at.distanceTo(ctx.camera.position), name = what === 'beast' ? 'hit-body' : what === 'wood' ? 'hit-wood' : 'hit-dirt'; ctx.time.after(Math.min(0.6, d / 343), () => sound(ctx, name, { at, volume: what === 'beast' ? 1.4 : 1 })) },
    good() { audio.tone({ note: 74, seconds: 0.5, volume: 0.32, type: 'sine' }); audio.tone({ note: 81, seconds: 0.8, volume: 0.24, type: 'sine' }) },
  }
}
