import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import type * as Missions from '../games/templates/fps/missions.js'
import { EFFECTS, manifestSchema } from '../src/lib/types'

// The modern shooter by its files, without a browser: what the creator is offered does something,
// and the best run anybody can play stays inside the limits of the server.

const DIR = 'games/templates/fps/', read = (f: string) => readFileSync(DIR + f, 'utf8')
const m = manifestSchema.parse(JSON.parse(read('manifest.json'))), P = m.params as Record<string, number>
const code = readdirSync(DIR).filter((f) => f.endsWith('.js')).map(read).join('\n')

test('every dial and every number is read, and every moment happens somewhere', () => {
  expect(Object.keys(m.params).filter((k) => !code.includes(`num('${k}')`) && !(typeof m.params[k] === 'string' && code.includes(`params.${k}`)))).toEqual([])
  expect(m.moments.filter((x) => !code.includes(`ctx.moment('${x.key}'`)).map((x) => x.key)).toEqual([])
  expect([...code.matchAll(/ctx\.moment\('([\w-]+)'/g)].map((x) => x[1]!).filter((k) => !m.moments.some((x) => x.key === k))).toEqual([])
  for (const k of ['damage', 'speed', 'health', 'skin']) expect(code, k).toMatch(new RegExp(`coin\\.(?:effect|bonus)\\('${k}'\\)`))
})

test('the widest honest run fits into the limits: most missions, most men, only head shots, the best holder and the best item', async () => {
  // The files of a game import only each other and the engine, and the data needs one number of place.js.
  const text = read('missions.js').replace(/^import .*$/m, 'const EXIT = { at: [0, 0] }')
  const { MISSIONS } = (await import(`data:text/javascript,${encodeURIComponent(text)}`)) as typeof Missions
  const points = Object.fromEntries([...read('enemies.js').matchAll(/^ {2}(\w+): \{.*?points: (\d+)/gm)].map((x) => [x[1]!, Number(x[2])]))
  const most = (key: string) => m.dials.find((d) => d.key === key)!.max
  let sum = 0, planned = 0
  for (let n = 0; n < most('rounds'); n++) {
    for (const s of MISSIONS[n % MISSIONS.length]!.stages) {
      for (const g of s.men) for (const who of g.who) sum += (who === 'heavy' ? 1 : most('enemyCount')) * ((P.killPoints! * points[who]!) / 100 + P.headPoints!) * P.comboMost!
      sum += P.stagePoints! + P.precisionPoints! + ((s as { par?: number }).par ?? 0) * P.speedPoints!; planned += (s as { par?: number }).par ?? most('holdSeconds')
    }
    sum += P.winPoints! * (n + 1)
  }
  const best = sum * 1.25 * EFFECTS.score.max
  expect(best).toBeGreaterThan(m.scoring.maxPerRun / 2)
  expect(best).toBeLessThan(m.scoring.maxPerRun)
  // Even three times as fast as planned.
  expect(best / (planned / 3)).toBeLessThan(m.scoring.maxPerSecond)
})
