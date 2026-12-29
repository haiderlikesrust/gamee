import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest'
import { openTicket } from '../src/lib/rooms'
import { ENGINE_FILES } from '../src/lib/types'
import { matchWorld } from './match-prize-cases'
import { ROOMS_URL } from './match-real'
import { freshAddress, pretendStage } from './match-stage'
import { createPage } from './together-kit'
import { whole } from './together-whole'

// The race that is still being made, on its free page: real site, real rooms. It is there only for a server that names it.

const k = await matchWorld('try-motorsport', pretendStage, { ROOMS_URL }), W = await whole(k, k.M), T = await import('../src/lib/server/try-rooms'), { baseGame, serveTry, tryGame } = await import('../src/lib/server/try')
const repo = process.cwd(), root = mkdtempSync(path.join(tmpdir(), 'ploot-motorsport-'))
cpSync(path.join(repo, 'games'), path.join(root, 'games'), { recursive: true }); mkdirSync(path.join(root, 'public/engine/v1'), { recursive: true }); for (const f of Object.values(ENGINE_FILES)) writeFileSync(path.join(root, 'public/engine/v1', f), '')
process.chdir(root); afterAll(() => { process.chdir(repo); rmSync(root, { recursive: true, force: true }) })
const page = () => { const at = freshAddress(); return createPage(W.b, { kind: 'race', thinks: 120, ours: { enter: (body) => T.enterTry('motorsport', body, at), worth: async () => ({ counts: 'none', prize: 0, why: null }), got: async () => ({ waits: false, place: null, won: false, prize: 0, lines: [], why: null }), report: (id) => T.reportTry('motorsport', id) } }) }
beforeEach(async () => { process.env.PLOOT_TEST_GAMES = 'motorsport'; W.restart(); W.down(false); await W.pass(2500) })
afterEach(() => { delete process.env.PLOOT_TEST_GAMES })

test('everybody has it, without any setting', async () => {
  delete process.env.PLOOT_TEST_GAMES
  expect(await tryGame('motorsport')).toMatchObject({ id: 'motorsport' }); const { hash } = await baseGame('motorsport'); expect(await serveTry('http://localhost:3101', 'motorsport', hash, ['index.html'])).toBeTruthy()
  expect(await T.enterTry('motorsport', { want: 'open', way: 'versus', format: 'race' }, freshAddress())).toBeTruthy()
})
test('with it: one race for up to eight, nobody is asked for a kind, and it has longer to load', async () => {
  const g = (await tryGame('motorsport'))!; expect(g.together).toHaveLength(1); expect(g.together![0]).toMatchObject({ way: 'versus', format: 'race', most: 8, bots: true }); expect(JSON.stringify(g.together)).not.toMatch(/prize|coin|\bcar\b/i)
  const e = await T.enterTry('motorsport', { want: 'open', way: 'versus', format: 'race' }, freshAddress()), t = openTicket(e.ticket, W.b.mac, Date.now())!
  expect(t.facts.load).toBe((JSON.parse(readFileSync('games/templates/motorsport/manifest.json', 'utf8')) as { match: { load: number } }).match.load); expect(t.facts.formats?.[0]?.variant).toBe('car')
})
test('alone with computers, and friends by link', async () => {
  const ada = page(); ada.link.enter({ want: 'open', way: 'versus', format: 'race' }); expect(await W.pass(5000, () => ada.link.view.step === 'in')).toBe(true); await W.pass(2000); ada.link.start()
  expect(await W.pass(4000, () => ada.phase() === 'match')).toBe(true); expect(ada.link.view.room!.bots).toBe(true); ada.link.leave()
  const bob = page(); bob.link.enter({ want: 'friends', way: 'versus', format: 'race' }); expect(await W.pass(5000, () => bob.link.view.step === 'in')).toBe(true); const code = bob.link.view.code!, cid = page(); cid.link.enter({ want: 'friends', code, way: 'versus', format: 'race' })
  expect(await W.pass(5000, () => cid.link.view.room?.people.length === 2)).toBe(true); bob.link.start(); expect(await W.pass(8000, () => bob.phase() === 'match' && cid.phase() === 'match')).toBe(true)
}, 60_000)
