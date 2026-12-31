import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { beforeAll, expect, test } from 'vitest'

// The engine plays nothing from further than 90 metres away. Howls carry further than that: they have to come from nearer, out of the same
// direction, and quieter by the same law.

const root = fileURLToPath(new URL('..', import.meta.url)), LIMIT = 90, law = (d: number) => Math.min(1, 7 / (7 + Math.max(0, d - 3) * 0.75))
let createSound: any
beforeAll(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hunt-sound-')), file = path.join(dir, 'sound.mjs'), engine = `export { clamp, Rng, THREE } from './tests/hunt-engine.ts'; const none = () => {}; export { none as air, none as footstep, none as gunSound, none as sound }`
  try {
    await build({ entryPoints: [path.join(root, 'games/templates/hunt/sound.js')], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'error', define: { TESTER: 'false' }, plugins: [{ name: 'engine', setup(b) { b.onResolve({ filter: /^@ploot\/engine$/ }, () => ({ path: 'engine', namespace: 'engine' })); b.onLoad({ filter: /.*/, namespace: 'engine' }, () => ({ resolveDir: root, contents: engine })) } }] })
    createSound = (await import(/* @vite-ignore */ pathToFileURL(file).href)).createSound
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a howl is heard from 100 and 200 metres away too, from its own direction and quieter with the distance', () => {
  const ear = { x: 3, y: 1.6, z: -4 }, position = { ...ear, distanceTo: () => 0 }, played: { d: number; loud: number; x: number; z: number }[] = []
  const audio = { define() {}, tone() {}, play(name: string, o: any) { if (name !== 'hunt:howl') return; const x = o.at.x - ear.x, z = o.at.z - ear.z, d = Math.hypot(x, o.at.y - ear.y, z); if (d <= LIMIT) played.push({ d, loud: o.volume * law(d), x: x / d, z: z / d }) } }
  const sound = createSound({ audio, camera: { position }, time: { after: (_s: number, f: () => void) => f() } }, { land: { height: () => 0, floor: () => 'leaves' } }), way = [0.6, 0.8]
  for (const d of [20, 45, 79, 81, 100, 200]) sound.howl([{ kind: 'wolf', at: { x: ear.x + way[0]! * d, z: ear.z + way[1]! * d } }])
  expect(played.length).toBe(6)
  for (const [i, p] of played.entries()) { expect(p.x).toBeCloseTo(0.6, 2); expect(p.z).toBeCloseTo(0.8, 2); if (i) expect(p.loud).toBeLessThan(played[i - 1]!.loud) }
  // By the same law as near him, and still louder than nothing.
  expect(played[4]!.loud / played[0]!.loud).toBeCloseTo(law(100) / law(20), 2); expect(played[5]!.loud / played[0]!.loud).toBeCloseTo(law(200) / law(20), 2)
})
