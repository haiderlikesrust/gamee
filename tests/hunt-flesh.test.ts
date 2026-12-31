import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { stage } from './hunt-kit'
import { beastFile, openBeast } from '../games/engine-real/wild/coat'
import { Flesh } from '../games/engine-real/wild/flesh'

// The skin over the joints is the dearest sum of a hunt: the lighter body works out fewer points, and a still animal none.
test('the lighter body gets the same skin, and an animal that keeps still costs nothing', async () => {
  const S: any = await stage()
  for (const [kind, name] of [['red', 'stag'], ['boar', 'boar'], ['fox', 'fox']] as const) {
    const raw = openBeast(new Uint8Array(readFileSync(`public/game-assets/real/wild/${name}.beast`))), file = beastFile(raw), light = [file.levels[1]!.index!.array, file.shell.index!.array, file.strips.attributes.aNear!.array], flesh = new Flesh(raw, light), all = flesh.own(), few = flesh.own(), used = [...new Set(light.flatMap((l) => [...l]))]
    expect(flesh.some).toBeLessThan(flesh.many * 0.75)
    const c = S.creature(kind, 3), at: any = { x: 0, z: 0, yaw: 0, speed: 1, way: 0, act: 'walk', since: 3, fear: 0, look: NaN, side: 0 }; let pose: any
    for (let i = 0; i < 60; i++) { at.z += 1 / 60; at.way += 1 / 60; at.since += 1 / 60; pose = c.step(1 / 60, at, () => 0) ?? c.gait.pose; expect(all.run(pose, 0.006)).toBe(true); few.run(pose, 0.006, 0, false) }
    let off = 0; for (const v of used) for (const k of [0, 1, 2, 4, 5, 6]) off = Math.max(off, Math.abs(all.data[v * 8 + k]! - few.data[v * 8 + k]!)); expect(off).toBe(0); expect(all.data.some((v) => v !== 0)).toBe(true)
    expect(all.run(pose, 0.006)).toBe(false); expect(few.run(pose, 0.006, 0, false)).toBe(false); expect(few.run(pose, 0.006), 'nearer now: the rest is worked out too').toBe(true)
  }
}, 60_000)
