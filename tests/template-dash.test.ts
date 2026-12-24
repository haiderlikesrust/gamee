import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { templateFromWords } from '@/lib/server/ai/plan'
import { manifestSchema } from '@/lib/types'
import { Rng } from '../games/engine/math'

const dir = path.join(import.meta.dirname, '../games/templates/dash')
const manifest = manifestSchema.parse(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')))
const code = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(path.join(dir, f), 'utf8')).join('\n')
const load = (file: string) => import(pathToFileURL(path.join(dir, file)).href)

const YES = [
  'endless runner on wet rooftops at night, a police drone is behind me', 'a courier who runs over the roofs and slides under pipes, how far can you get', 'subway surfers but with freight trains in the rain',
  'run along the train tracks, dodge the wagons, change lanes', 'temple run in a harbour full of containers', 'a robot cat running forever through a neon city with a jetpack and a coin magnet',
  'penguin sliding down an endless ice slope, avoid the rocks', 'minecart ride that never ends, lean left and right, duck under beams', 'runner game where a grandma escapes from the nursing home',
  'juego de correr sin parar por los tejados, salta y deslizate', 'un corredor infinito en una ciudad futurista', 'corre lo más lejos que puedas y esquiva los trenes',
  "jeu de course infinie sur les toits, on saute et on glisse", "un coureur qui fuit la police et ne s'arrête jamais, trois voies",
  'ein endloser läufer über die dächer der stadt', 'ein endlosspiel, man rennt, springt und rutscht und weicht zügen aus', 'um jogo de correr sem parar, desviar dos trens e pular', 'corsa infinita sui tetti, salta e scivola',
  'бесконечный раннер по крышам, прыгай и скользи под трубами', 'парень бежит от полиции по рельсам и уворачивается от поездов', 'sonsuz koşu oyunu, trenlerden kaç', 'niekończący się bieg po dachach, skacz i omijaj przeszkody',
  'lari tanpa henti di atas atap, hindari kereta', 'chạy không ngừng trên mái nhà, né tàu hỏa', '无尽跑酷，在屋顶上奔跑，躲避火车', '像地铁跑酷一样的游戏', '屋根の上を走り続けるエンドレスランナー', '지붕 위를 끝없이 달리는 러너 게임',
]
/** The right kind comes first, but a second one is close, so a model may have a look. */
const CLOSE = [
  'the longer you survive the faster it gets, swipe up to jump and down to slide', 'a thief runs from a guard dog over the roofs, one mistake and he is close, two and it is over',
  'delivery girl sprints across town and must not get caught, three lanes, power ups', 'corrida infinita pelos telhados fugindo da policia',
]
/** Roofs, trains, couriers and running that belong to another kind of game. */
const NO = [
  'jump and run with floating islands and a double jump', 'parkour tower, climb to the top without falling', 'a platformer where a fox jumps over spikes to reach the flag', 'wall running and double jumps between towers',
  'street racing at night with drift and nitro', 'kart racing with my friends on a rooftop track', 'a train driver delivers freight across the mountains', 'jeu de course de voitures', 'juego de carreras de coches por la ciudad', 'гонки на машинах ночью',
  'rooftop sniper in a rainy city, headshots only', 'thief sneaks through a museum at night, avoid the guards', 'drive a delivery van through the city and escape the police', 'defend the freight yard against waves of robots with turrets',
  'run a pizza shop and hire couriers', 'zombies chase me through a dark hospital, hide in lockers', 'swap gems and make chains before the time runs out', 'tap to the beat, notes come down in three lanes', 'flying a jet plane through canyons, dodge missiles',
  'fight bosses on a rooftop with a sword', 'ein jump and run mit schwebenden inseln', 'battle royale on a train', 'collect cards and duel on a rooftop',
]

test('running without an end leads to the rooftop runner in many languages', () => {
  expect(YES.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template !== 'dash' || !r.clear)).toEqual([])
  expect(CLOSE.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template !== 'dash')).toEqual([])
})
test('other games with roofs, trains and running in them do not', () => {
  expect(NO.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template === 'dash')).toEqual([])
})

test('every dial is read by the game and every moment is told by it', () => {
  expect(manifest.look).toBe('soft')
  expect(manifest.without).toEqual(['damage'])
  for (const d of manifest.dials!) expect(code, d.key).toMatch(new RegExp(`num\\('${d.key}'\\)|\\? '\\w+' : '${d.key}'|'${d.key}' :|n\\('${d.key}'\\)`))
  const told = new Set([...code.matchAll(/ctx\.moment\('([a-z-]+)'/g)].map((m) => m[1]!))
  expect([...told].toSorted()).toEqual(manifest.moments!.map((m) => m.key).toSorted())
})

/** What lies on the first roof, up to the first gap. */
async function firstRoof(seed: number) {
  const { createCourse } = await load('course.js')
  const course = createCourse({ rng: new Rng(seed), num: (k: string) => manifest.params[k] as number })
  course.step(0)
  const until = course.ease as number
  const row = (p: { z?: number; z0?: number; kind?: string; lane?: number; x?: number }) => [p.kind, p.lane ?? p.x, (p.z ?? p.z0)!.toFixed(3)].join(' ')
  return { until, bars: course.bars.filter((b: { z1: number }) => b.z1 < until).map(row), fuses: course.fuses.filter((f: { z: number }) => f.z < until - 4).map(row), powers: course.powers.filter((p: { z: number }) => p.z < until).length }
}
test('every run begins with the same roof, whatever comes after it', async () => {
  const first = await firstRoof(1)
  expect(first.bars.length).toBeGreaterThan(5)
  expect(first.powers).toBe(0)
  for (const seed of [2, 99, 123456]) expect(await firstRoof(seed)).toEqual(first)
})

/** What a course holds on its first 3000 metres, about two minutes of a good run. */
async function holds(seed: number) {
  const { createCourse } = await load('course.js'), n: Record<string, number> = { powers: 0, fuses: 0, decks: 0 }
  const course = createCourse({ rng: new Rng(seed), num: (k: string) => manifest.params[k] as number, onAdd: (list: string, p: { z?: number; z0?: number }) => { if ((p.z ?? p.z0)! < 3000) n[list] = (n[list] ?? 0) + 1 } })
  for (let z = 0; z < 3000; z += 20) course.step(z)
  return n
}
test('no course holds much more than another, so luck does not decide who wins', async () => {
  const all = await Promise.all(Array.from({ length: 40 }, (_, i) => holds(1 + i * 7919)))
  // With dice instead of bags one course had 15 wagons to run on and another 43.
  for (const [k, most] of [['decks', 1.3], ['fuses', 1.1], ['powers', 1.6]] as const) { const n = all.map((a) => a[k]!); expect(Math.max(...n) / Math.min(...n), k).toBeLessThan(most) }
})

test('every run begins with the same goals and nothing done', async () => {
  const { createMissions } = await load('missions.js')
  const stats: Record<string, number> = { fuses: 0, metres: 0, slides: 0 }
  const goals: string[] = []
  const first = createMissions(stats, { goal: (g: { id: string }) => goals.push(g.id), set() {} })
  const start = first.list()
  Object.assign(stats, { fuses: 40, metres: 500, slides: 4 })
  first.update()
  expect(goals).toEqual(['fuses', 'slides', 'metres'])
  expect(first.sets).toBe(1)
  expect(first.list()).not.toEqual(start)
  // The next run knows nothing of it.
  const second = createMissions({ fuses: 0, metres: 0, slides: 0 }, { goal() {}, set() {} })
  expect(second.sets).toBe(0)
  expect(second.list()).toEqual(start)
})
