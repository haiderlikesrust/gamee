import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { beastFile, openBeast } from '../games/engine-real/wild/coat'
import { Walker } from '../games/engine-real/wild/gait'
import { barsFor, KINDS, lying } from '../games/engine-real/wild/wild'
import { young } from '../games/engine-real/wild/young'

// Bodies are drawn as tall as a deer and made small, the logs lie in metres of the wood. Whoever mixes the two jumps over nothing and runs through the log.
const land = (x: number, z: number) => ({ height: () => 0, plants: [{ kind: 'log', x, z, size: 1.25, turn: Math.PI / 2 }] }) as any
/** Runs 34 m to the south and tells where it was in a leap and how high its feet were over the log. */
function runs(kind: keyof typeof KINDS, wood: any, log: number, from: number, speed: number) {
  const s = KINDS[kind]!, b = readFileSync('public/game-assets/real/wild/' + s.file), own = openBeast(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), size = s.scale ?? 1, tempo = s.tempo ?? 1
  const w = new Walker(s.gait, beastFile(s.young ? young(own) : own).bones, 3), a = { x: 0, z: from / size, yaw: 0, speed: speed / size / tempo, way: 0, act: 'run' as const, since: 3, fear: 0.9, look: NaN }; w.bars = barsFor(lying(wood), size); w.start(a)
  const leaps: number[] = []; let low = 9; for (let i = 0; i < (34 / speed) * 60; i++) { a.z += speed / 60 / size; a.way += speed / 60 / size; a.since += tempo / 60; const h = w.step(tempo / 60, a, () => 0).hoofs; if ((w as any).over) leaps.push(a.z * size - log); for (let l = 0; l < 4; l++) if (Math.abs(h[l * 4 + 2]! * size - log) < 0.1) low = Math.min(low, h[l * 4 + 1]! * size) }
  return { leaps, low, size }
}
for (const [kind, speed] of [['red', 9], ['hind', 9], ['calf', 8], ['boar', 7.5], ['fox', 7], ['wolf', 9]] as const) test(`${kind}: jumps over the log that lies there, and over nothing where none lies`, () => {
  const over = runs(kind, land(0, 60), 60, 40, speed); expect(over.leaps.length, 'leaps').toBeGreaterThan(5); expect(Math.min(...over.leaps)).toBeGreaterThan(-speed * 1.7); expect(Math.max(...over.leaps)).toBeLessThan(speed * 0.6)
  expect(over.low, 'feet over the log').toBeGreaterThan(0.3)
  // Where its own metres would put a log: a clear meadow.
  if (Math.abs(over.size - 1) > 0.05) expect(runs(kind, land(0, 60), 60, 60 * over.size - 17, speed).leaps.filter((d) => Math.abs(d) > 14).length).toBe(0)
  expect(runs(kind, land(500, 60), 60, 40, speed).leaps.length).toBe(0)
})
