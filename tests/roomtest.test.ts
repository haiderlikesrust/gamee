import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { ROOM_TEST_SAYS as SAYS, type RoomProof } from '../src/lib/rooms'
import { blankEconomy } from '../src/lib/rules'
import { bundle, readManifest, writeBundle } from '../src/lib/server/ai/policy'
import { caughtUp, judge, roomsTested, testRooms, type Seen } from '../src/lib/server/ai/roomtest'
import { YARD } from './room-games'

// The room test of a build. First what it makes of what it has seen, then real pages with the real engine: every template
// that lists a way to play together, because those go live without a test of their own. Needs npm run engine.

const proof = (o: Partial<RoomProof> = {}): RoomProof => ({ match: 1, begun: 7, alive: 3, moved: [40, 38, 0, 0, 0, 0, 0, 0], heard: 5, refused: 0, ...o })
const says = [1, 2, 0, 0, 0, 0, 0, 0]
const good: Seen = {
  started: true, first: [proof(), proof()], second: [proof({ match: 2 }), proof({ match: 2 })], played: [proof(), proof()], seats: [0, 1],
  without: { before: [proof()], after: [proof({ moved: [40, 60, 0, 0, 0, 0, 0, 0] })], led: true }, late: true, beaten: null, ended: true, results: [{ says }, { says }], errors: [],
}
const race = { way: 'versus', as: 'race' } as const

describe('what the test makes of what it has seen', () => {
  test('nothing to say about a game that works', () => {
    expect(judge(race, good)).toEqual([])
    expect(judge({ way: 'team' }, { ...good, results: [{ says: null }, { says: null }] })).toEqual([])
    // A table with cards: nobody moves, but what one does reaches the other.
    const still = proof({ moved: Array(8).fill(0), heard: 2 })
    expect(judge({ way: 'versus', as: 'turns' }, { ...good, first: [still, still], played: [still, still], second: [still, still], without: null, late: null })).toEqual([])
  })
  const nobody = Array(8).fill(0) as number[]
  test.each<[keyof typeof SAYS, Partial<Seen>]>([
    ['start', { started: false }],
    ['begun', { first: [proof(), proof({ begun: 8 })] }],
    ['begun', { second: [proof(), proof({ begun: 8 })] }],
    ['moved', { played: [proof({ moved: [40, 0, 0, 0, 0, 0, 0, 0] }), proof({ moved: [40, 38, 0, 0, 0, 0, 0, 0] })] }],
    ['heard', { played: [proof({ moved: nobody, heard: 0 }), proof({ moved: nobody, heard: 0 })] }],
    ['host', { without: { ...good.without!, led: false } }],
    ['host', { without: { ...good.without!, after: [] } }],
    ['host', { without: { ...good.without!, after: good.without!.before } }],
    ['late', { late: false }],
    ['last', { beaten: 12 }],
    ['result', { ended: false }],
    ['result', { results: [{ says }, null] }],
    ['result', { results: [{ says }, { says: null }] }],
    ['again', { second: null }],
    ['again', { second: [proof({ moved: nobody, heard: 0 }), proof({ moved: nobody, heard: 0 })] }],
    ['refused', { played: [proof(), proof({ refused: 1 })] }],
  ])('%s', (key, what) => expect(judge(race, { ...good, ...what })).toEqual([SAYS[key]]))
  test('a slow screen gets time to show what the other one had done by then, and nothing that he did later counts for him', () => {
    const at = (a: number, b: number) => proof({ moved: [a, b, 0, 0, 0, 0, 0, 0] })
    const first = [at(5.3, 0), at(0.8, 6)]
    expect(judge(race, { ...good, played: first })).toEqual([SAYS.moved])
    const later = caughtUp(first, [at(60, 5), at(5.1, 50)], [0, 1])
    expect(later.map((p) => p.moved.slice(0, 2))).toEqual([[5.3, 5], [5.1, 6]])
    expect(judge(race, { ...good, played: later })).toEqual([])
    // Somebody who is never shown stays a fault, and a page that gave no answer changes nothing.
    expect(judge(race, { ...good, played: caughtUp(first, [at(60, 0), at(0.8, 50)], [0, 1]) })).toEqual([SAYS.moved])
    expect(caughtUp(first, [at(60, 60)], [0, 1])).toBe(first)
  })
  test('an error in the game counts, and is said once', () => {
    expect(judge(race, { ...good, errors: ['x is not defined', 'x is not defined'] })).toEqual(['Error while playing together: x is not defined'])
  })
  test('one way that does not work is enough', () => {
    const way = (ok: boolean) => ({ way: 'team', as: null, ok, reasons: [] }) as const
    expect([roomsTested(null), roomsTested([]), roomsTested([way(true)].map((x) => ({ ...x, reasons: [] }))), roomsTested([way(true), way(false)].map((x) => ({ ...x, reasons: [] })))]).toEqual([null, null, 'works', 'broken'])
  })
})

const root = path.resolve(import.meta.dirname, '..'), work = mkdtempSync(path.join(tmpdir(), 'ploot-rooms-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))
async function run(name: string, src: string) {
  const m = readManifest(src), b = await bundle(src), out = path.join(work, `${name}-out`)
  if ('error' in m) throw new Error(m.error)
  if ('errors' in b) throw new Error(b.errors.map((e) => e.message).join('\n'))
  mkdirSync(out)
  writeBundle(out, b); writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(m.manifest))
  if (existsSync(path.join(src, 'assets'))) cpSync(path.join(src, 'assets'), path.join(out, 'assets'), { recursive: true })
  return testRooms(name, out, m.manifest.rooms, { economy: blankEconomy(), symbol: 'TEST' })
}
describe.runIf(existsSync(path.join(root, 'public/engine/v1/engine.js')))('in real pages', () => {
  const templates = readdirSync(path.join(root, 'games/templates')).filter((t) => {
    const file = path.join(root, 'games/templates', t, 'manifest.json')
    return existsSync(file) && (JSON.parse(readFileSync(file, 'utf8')) as { rooms?: unknown[] }).rooms?.length
  })
  test('there is a template to test', () => expect(templates).toContain('racer'))
  test.concurrent.each(templates)('the template %s can be played together in every way it lists', async (t) => {
    const tests = await run(t, path.join(root, 'games/templates', t))
    expect(tests.flatMap((x) => x.reasons)).toEqual([])
    expect(tests.length).toBeGreaterThan(0)
  }, 600_000)
  test.concurrent('a game that only one screen changes is found out, and the reason says what to do', async () => {
    const { manifest, main } = YARD as { manifest: object; main: string }, src = path.join(work, 'yard')
    mkdirSync(src)
    writeFileSync(path.join(src, 'manifest.json'), JSON.stringify(manifest))
    writeFileSync(path.join(src, 'main.js'), main.replace('update(dt, ctx) {', `update(dt, ctx) { seen = (seen ?? 0) + 1; if (seen === 300) ctx.pickups.add({ kind: 'heart', at: [30, 0, 0] });`))
    const [t] = await run('yard', src)
    expect(t).toMatchObject({ way: 'team', as: null, ok: false })
    expect(t!.reasons).toEqual(expect.arrayContaining([expect.stringContaining('ctx.pickups.add() runs on one screen only')]))
  }, 600_000)
})
