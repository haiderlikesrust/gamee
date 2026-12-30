import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { ROOM_TEST_SAYS as SAYS, type RoomProof } from '../src/lib/rooms'
import { blankEconomy } from '../src/lib/rules'
import { bundle, readManifest, writeBundle } from '../src/lib/server/ai/policy'
import { caughtUp, judge, loadTime, noWordYet, roomsTested, shapesOf, testRooms, unsureOf, type Seen } from '../src/lib/server/ai/roomtest'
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
    ['result', { results: [{ says }, { says: [] }] }],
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
  test('a round that has just begun counts from zero, and is looked at again before anybody calls the game broken', () => {
    const fresh = proof({ moved: [1.2, 0, 0, 0, 0, 0, 0, 0], heard: 0 }), still = proof({ moved: Array(8).fill(0), heard: 2 })
    expect(judge({ way: 'versus', as: 'last' }, { ...good, played: [fresh, fresh] })).toEqual([SAYS.heard])
    expect(noWordYet([fresh, fresh], [0, 1])).toBe(true)
    // A page that has not answered is no answer either.
    expect(noWordYet([], [0, 1])).toBe(true); expect(noWordYet([proof()], [0, 1])).toBe(true)
    // Somebody has gone somewhere, or one has heard the other at a table where nobody moves.
    expect(noWordYet([proof(), fresh], [0, 1])).toBe(false); expect(noWordYet([still, still], [0, 1])).toBe(false)
  })
  test('on a server that could not keep up, a match that failed says nothing about the game, but an error in it still does', () => {
    const late = { ...good, started: false, slow: true }
    expect(unsureOf(judge(race, late), late)).toBe(true)
    expect(unsureOf(judge(race, good), { ...good, slow: true })).toBe(false)
    const broken = { ...late, errors: ['x is not defined'] }
    expect(unsureOf(judge(race, broken), broken)).toBe(false)
    expect(unsureOf(judge(race, { ...late, slow: false }), { ...late, slow: false })).toBe(false)
    const t = (o: object) => ({ ...race, ok: false, reasons: ['x'], ...o })
    expect([roomsTested([t({ unsure: true })]), roomsTested([t({ ok: true, reasons: [] }), t({ unsure: true })]), roomsTested([t({}), t({ unsure: true })]), roomsTested([t({ ok: true, reasons: [] })])]).toEqual([null, null, 'broken', 'works'])
  })
  test('a large game gets the time to load that its manifest speaks of, and nobody gets less than before', () => { expect([loadTime(), loadTime(20), loadTime(45), loadTime(60)]).toEqual([40_000, 40_000, 90_000, 120_000]) })
  test('an error in the game counts, and is said once', () => {
    expect(judge(race, { ...good, errors: ['x is not defined', 'x is not defined'] })).toEqual(['Error while playing together: x is not defined'])
  })
  test('of a shaped match it looks only at what the ways do not show: that a round begins again, and that sides end', () => {
    const rounds = { ...good, round: true, without: null, late: null, ended: false, results: [] }
    expect(judge({ way: 'versus', as: 'last' }, rounds, 'rounds')).toEqual([])
    expect(judge({ way: 'versus', as: 'last' }, { ...rounds, round: false, second: null }, 'rounds')).toEqual([SAYS.round])
    expect(judge({ way: 'versus', as: 'last' }, { ...rounds, second: [proof(), proof({ begun: 8 })] }, 'rounds')).toEqual([SAYS.begun])
    const sides = { ...good, second: null, without: null, late: null }
    const nobody = [{ says: [0, 0, 0, 0, 0, 0, 0, 0] }, { says: [0, 0, 0, 0, 0, 0, 0, 0] }]; expect(judge({ way: 'versus', as: 'race' }, { ...sides, results: nobody }, 'sides')).toEqual([]); expect(judge({ way: 'versus', as: 'fight' }, { ...sides, results: nobody }, 'sides')).toEqual([SAYS.result])
    expect(judge({ way: 'versus', as: 'fight' }, sides, 'sides')).toEqual([]); expect(judge({ way: 'versus', as: 'fight' }, { ...sides, ended: false }, 'sides')).toEqual([SAYS.result])
  })
  test('and never at more than two of them, however much a game can do', () => {
    const last = { way: 'versus', as: 'last', most: 8, line: 'x', bots: true } as const, all = { most: 24, side: 8, goals: [{ is: 'last' }, { is: 'most' }, { is: 'first' }], beaten: ['out', 'back'], has: ['help', 'rounds', 'ring', 'uneven', 'roles', 'bots', 'climb', 'find'] } as Parameters<typeof shapesOf>[1]
    expect(shapesOf([last], all).map((x) => [x.shape!.of, x.as, x.most, x.shape!.format.rounds.of, x.shape!.format.sides])).toEqual([['rounds', 'last', 4, 3, { as: 'equal', of: 2, count: 2 }], ['sides', 'fight', 4, 1, { as: 'equal', of: 2, count: 2 }]])
    expect(shapesOf([last], undefined)).toEqual([]); expect(shapesOf([], all)).toEqual([])
    // Nobody stands beside anybody in it, so a fight is what the ways show already.
    expect(shapesOf([last], { ...all!, side: 1, has: ['bots'] })).toEqual([])
    expect(shapesOf([{ ...last, as: 'race' }], { most: 8, side: 4, goals: [{ is: 'finish' }], beaten: [], has: ['bots', 'all'] })).toMatchObject([{ as: 'race', shape: { of: 'sides', format: { goal: { is: 'finish', counts: 'all' } } } }])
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
  const from = Date.now(), sees = (r: { way: string; as?: string; shape?: { of: string } }, s: { played: { moved: number[]; heard: number }[]; seats: number[] }) => console.log(`${name} ${r.shape?.of ?? r.as ?? r.way}: ${Math.round((Date.now() - from) / 1000)} s, moved ${s.played.map((p) => s.seats.map((n) => p.moved[n]).join('/')).join(' and ')}`)
  return testRooms(name, out, [...m.manifest.rooms, ...shapesOf(m.manifest.rooms, m.manifest.match)], { economy: blankEconomy(), symbol: 'TEST', load: m.manifest.match?.load, sees })
}
describe.runIf(existsSync(path.join(root, 'public/engine/v1/engine.js')))('in real pages', () => {
  const templates = readdirSync(path.join(root, 'games/templates')).filter((t) => {
    const file = path.join(root, 'games/templates', t, 'manifest.json')
    return existsSync(file) && (JSON.parse(readFileSync(file, 'utf8')) as { rooms?: unknown[] }).rooms?.length
  })
  test('there is a template to test', () => expect(templates).toContain('racer'))
  // One after another they need up to six minutes each, and several share this computer, so most of the time here is waiting.
  test.concurrent.each(templates)('the template %s can be played together in every way it lists', async (t) => {
    const tests = await run(t, path.join(root, 'games/templates', t))
    expect(tests.flatMap((x) => x.reasons.map((why) => `${x.like ?? x.as ?? x.way}: ${why}`))).toEqual([])
    expect(tests.length).toBeGreaterThan(0)
  }, 1_200_000)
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
