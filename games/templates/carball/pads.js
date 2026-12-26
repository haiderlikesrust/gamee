// Fuel for the boost: big fields in the corners and at the sides fill the tank, small ones on the lines give a sip.
// Whoever drives over one says so, and then it is dark for a while on every screen.

export const PAD = { big: { gives: 100, wait: 10, reach: 3.4 }, small: { gives: 12, wait: 4, reach: 2.6 } }

export function createPads(arena) {
  const x = arena.HW, z = arena.HL, all = []
  const add = (kind, px, pz) => { for (const a of px ? [1, -1] : [1]) for (const b of pz ? [1, -1] : [1]) all.push({ kind, x: px * a, z: pz * b, free: 0 }) }
  add('big', x * 0.8, 0); add('big', x * 0.72, z * 0.8)
  add('small', 0, z * 0.24); add('small', 0, z * 0.5); add('small', 0, z * 0.82); add('small', x * 0.25, z * 0.12); add('small', x * 0.42, z * 0.38); add('small', x * 0.42, z * 0.64); add('small', x * 0.78, z * 0.26); add('small', x * 0.78, z * 0.5); add('small', x * 0.22, z * 0.66)
  all.forEach((p, i) => { p.i = i; p.y = 0 })
  return {
    all,
    reset() { for (const p of all) p.free = 0 },
    /** The field this car stands on, when there is something in it. */
    under(car, now) {
      if (car.position.y > 2.2 || car.fuel >= car.most) return null
      for (const p of all) { if (p.free > now) continue; const r = PAD[p.kind].reach, dx = car.position.x - p.x, dz = car.position.z - p.z; if (dx * dx + dz * dz < r * r) return p }
      return null
    },
    take(i, now) { const p = all[i]; if (p) p.free = now + PAD[p.kind].wait; return p },
  }
}
