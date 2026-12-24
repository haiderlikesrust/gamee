import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { LATELY, READY_LINES, REPORT_DAYS } from '../src/lib/chat-wire'
import { settingsSchema, type Settings } from '../src/lib/types'
import { matchWorld, pot } from './match-prize-cases'
import { ROOMS_URL } from './match-real'
import { pretendStage } from './match-stage'
import { whole } from './together-whole'

// The chat from end to end without a browser: the real link of the page, the real site and the real rooms. What a line that
// was reported leaves behind, who can switch the chat off, and that nothing of it is ever written down otherwise.

const k = await matchWorld('lobby-report', pretendStage, { ROOMS_URL }), W = await whole(k, k.M)
const C = await import('../src/lib/server/chat-reports'), H = await import('../src/lib/server/here'), { diffSettings } = await import('../src/lib/rules')
const { updateSettings } = await import('../src/lib/server/creator'), { settingsOf } = await import('../src/lib/server/lookup')
const folder = path.join(k.DATA, 'chat'), files = () => (existsSync(folder) ? readdirSync(folder) : [])
const DAY = 86_400_000
/** Two people in one public lobby of a game. */
async function two(settings: Partial<Settings> = {}) {
  const g = await k.world(3, pot()); W.open(g.id, 'race')
  k.run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ ...(JSON.parse(k.row(g.id).settings) as Settings), ...settings }), g.id)
  const [ada, bob] = [W.page(g.id, { w: g.ws[0]!, kind: 'race' }), W.page(g.id, { w: null, kind: 'race' })]
  ada.link.enter({ want: 'open' }); await W.pass(5000, () => ada.link.view.step === 'in'); bob.link.enter({ want: 'any' }); await W.pass(5000, () => bob.link.view.step === 'in'); await W.pass(500)
  expect(bob.link.view.code).toBe(ada.link.view.code)
  return { g, ada, bob }
}

describe('the chat between two pages', () => {
  test('a line arrives on both, with the drawn name and no wallet, and the game hears nothing', async () => {
    const { g, ada, bob } = await two(); expect(ada.link.view.talk).toMatchObject({ on: true, lines: [] })
    ada.link.chat('all', READY_LINES[0]); await W.pass(400)
    const [a] = ada.link.view.talk.lines, [b] = bob.link.view.talk.lines, me = ada.link.view.room!.people.find((p) => p.seat === ada.link.view.room!.seat)!
    expect(a).toMatchObject({ text: 'Good game', name: me.name, mine: true, to: 'all' }); expect(b).toMatchObject({ text: 'Good game', name: me.name, mine: false, who: a!.who })
    expect(JSON.stringify([a, b])).not.toContain(g.ws[0]); expect(JSON.stringify([ada.frame, bob.frame])).not.toContain('Good game')
    // The game only hears whether Enter opens the chat, and who has the keyboard.
    ada.link.keys(true, true); await W.pass(100); expect(ada.frame.filter((m) => m.t === 'talk').at(-1)).toEqual({ t: 'talk', can: true, on: true })
    ada.link.chat('all', 'look at my-site.com'); await W.pass(400); expect(ada.link.view.talk.says).toMatchObject({ bad: true }); expect(ada.link.view.talk.says!.text).toMatch(/Links/); expect(bob.link.view.talk.lines).toHaveLength(1)
    expect(files()).toEqual([])
  })
  test('nothing is seen of somebody who was muted, only here, and it holds when he comes back', async () => {
    const { ada, bob } = await two(); bob.link.chat('all', 'one'); await W.pass(400); const { who } = ada.link.view.talk.lines[0]!
    const { saidLately, shown } = await import('../src/components/together/talk'); ada.link.mute(who, true); expect(shown(ada.link.view.talk)).toEqual([]); expect(shown(bob.link.view.talk)).toHaveLength(1)
    bob.link.chat('all', 'two'); await W.pass(3000); expect(shown(ada.link.view.talk)).toEqual([]); ada.link.mute(who, false); expect(shown(ada.link.view.talk).map((l) => l.text)).toEqual(['one', 'two'])
    // What the page reads his next line together with, before the program does the same.
    const { talk } = bob.link.view, { at } = talk.lines[1]!; expect(saidLately(talk, at)).toEqual(['one', 'two']); expect(saidLately(talk, talk.lines[0]!.at + LATELY)).toEqual(['two']); expect(saidLately(ada.link.view.talk, at)).toEqual([])
  })
  test('Enter in the game opens the chat of the page only when it can be opened', async () => {
    const { ada } = await two(); const press = () => ada.link.fromFrame({ t: 'chat', open: true, key: 'T' }); press(); expect(ada.link.view.talk).toMatchObject({ asked: 0, key: 'Enter' })
    ada.link.keys(true, false); ada.link.fromFrame({ t: 'chat', open: false, key: 'T' }); expect(ada.link.view.talk).toMatchObject({ asked: 0, key: 'T' }); press(); expect(ada.link.view.talk.asked).toBe(1); ada.link.keys(true, true); press(); expect(ada.link.view.talk.asked).toBe(1)
  })
})

describe('a report', () => {
  test('leaves the last lines and the wallet for the owner, once, and nothing without one', async () => {
    const { g, ada, bob } = await two(); ada.link.chat('all', 'hello there'); await W.pass(2500); ada.link.chat('all', 'you play badly'); await W.pass(400); expect(files()).toEqual([])
    const line = bob.link.view.talk.lines.at(-1)!; bob.link.report(line.n); await W.pass(1000); expect(bob.link.view.talk.says).toMatchObject({ bad: false }); expect(files()).toHaveLength(1)
    const { reports, more } = C.reportsView(); expect(more).toBe(0); expect(reports[0]).toMatchObject({ mint: k.row(g.id).mint, open: true, wallet: g.ws[0], times: 1, n: line.n, lines: [{ text: 'hello there' }, { text: 'you play badly' }] })
    // Somebody who was not signed in has no wallet, and the same report handed in again is still one.
    bob.link.chat('all', 'so do you'); await W.pass(400); ada.link.report(ada.link.view.talk.lines.at(-1)!.n); await W.pass(1000); expect(C.reportsView().reports.find((r) => r.id === ada.reports[0])).toMatchObject({ wallet: null })
    await W.R.reportFrom(k.row(g.id), bob.reports[0]!, bob.link.view.session!.sessionId); expect(files()).toHaveLength(2)
  })
  test('is only taken from somebody who plays this game together, and only with a number of the program', async () => {
    const { g, bob } = await two(), other = await k.world(1, pot()), before = files().length
    const code = (p: Promise<unknown>) => p.then(() => 'taken', (e: { code?: string }) => e.code)
    expect(await code(W.R.reportFrom(k.row(g.id), 'x'.repeat(24), bob.link.view.session!.sessionId))).toBe('no_report')
    expect(await code(W.R.reportFrom(k.row(other.id), 'x'.repeat(24), bob.link.view.session!.sessionId))).not.toBe('taken')
    expect(await code(W.R.reportFrom(k.row(g.id), 'x'.repeat(24), 'nobody'))).not.toBe('taken'); expect(files()).toHaveLength(before)
  })
  test(`is gone after ${REPORT_DAYS} days, at once when the owner throws it away, and a strange file does no harm`, () => {
    const first = C.reportsView().reports.at(-1)!, n = files().length, late = first.at + REPORT_DAYS * DAY + 1
    writeFileSync(path.join(folder, 'notes.txt'), 'mine'); writeFileSync(path.join(folder, `${first.at}-${'z'.repeat(24)}.json`), '{broken'); mkdirSync(path.join(folder, 'a'), { recursive: true })
    expect(C.reportsView().reports).toHaveLength(n)
    expect(C.tidyReports(late - 2)).toBe(0); expect(C.reportsView(late).reports).toHaveLength(n - 1); expect(C.tidyReports(late)).toBe(2); expect(files().some((f) => f.includes(first.id))).toBe(false); expect(files()).toContain('notes.txt')
    const [next] = C.reportsView().reports; C.dropReport(next!.id); expect(C.reportsView().reports).toHaveLength(n - 2)
    C.dropReport('../../plain'); C.dropReport('..')
  })
  test('nobody can fill the disk with them', () => {
    const r = { id: '', game: 'g', open: true, ago: 0, run: 'r', by: 'b', n: 1, lines: [{ n: 1, seat: 0, who: 1, name: 'Red Fox', to: 'all' as const, text: 'x', ago: 0 }] }
    for (let i = 0; i < 520; i++) C.putReport({ ...r, id: `report-number-${String(i).padStart(5, '0')}` }, null)
    expect(files().filter((f) => f.includes('report-number')).length).toBeLessThanOrEqual(500); expect(C.reportsView().reports.length).toBe(100); expect(C.reportsView().more).toBeGreaterThan(300)
    // What it says about the game when that is not there any more.
    expect(C.reportsView().reports[0]).toMatchObject({ game: 'A game that is gone', mint: null })
  })
})

describe('who can switch it off', () => {
  test('the creator, for his game, and players read about it', async () => {
    const { ada, bob } = await two({ chat: false }); expect(ada.link.view.talk.on).toBe(false); ada.link.chat('all', 'hello'); await W.pass(400); expect(bob.link.view.talk.lines).toEqual([]); expect(ada.link.view.talk.says!.text).toBe('The chat is off here.')
    const on = settingsSchema.parse({ together: { way: 'versus' } }), off = { ...on, chat: false as const }
    expect(diffSettings(on, off, [])).toEqual(['People in a lobby cannot write to each other any more.']); expect(diffSettings(off, on, [])).toEqual(['People in a lobby can write to each other now.'])
    expect(settingsSchema.parse(JSON.parse(JSON.stringify({ ...off, chat: undefined }))).chat).toBeUndefined()
  })
  test('a page that is saved can switch it off and on again, and whoever saves something else changes nothing about it', async () => {
    const { g } = await two(), save = (input: object) => updateSettings(k.row(g.id), k.row(g.id).creator, JSON.parse(JSON.stringify(input))), shown = settingsOf(k.row(g.id))
    expect(shown.together).toBeDefined()
    expect(save({ ...shown, chat: false }).chat).toBe(false); expect(save({ news: 'A new map' }).chat).toBe(false); expect(settingsOf(k.row(g.id)).chat).toBe(false)
    // On is left out by the page, because on is what nobody has to say.
    expect(save({ ...shown, chat: undefined }).chat).toBeUndefined(); expect(settingsOf(k.row(g.id)).chat).toBeUndefined()
  })
  test('the owner, for all of them, also while people are in it', async () => {
    const { ada, bob } = await two(); expect(ada.link.view.talk.on).toBe(true)
    k.stops.stop('chat', 'the test'); await H.tellChat(); await W.pass(200); expect(ada.link.view.talk.on).toBe(false); ada.link.chat('all', 'hello'); await W.pass(400); expect(bob.link.view.talk.lines).toEqual([])
    k.stops.go('chat'); await H.tellChat(); await W.pass(200); expect(ada.link.view.talk.on).toBe(true); await W.pass(3000); ada.link.chat('all', 'hello again'); await W.pass(400); expect(bob.link.view.talk.lines).toHaveLength(1)
    // Whoever comes in while it is stopped finds none, whatever the program thinks.
    k.stops.stop('chat', 'the test'); const cat = W.page(k.row(k.all<{ id: string }>('SELECT id FROM games ORDER BY rowid DESC LIMIT 1')[0]!.id).id, { w: null, kind: 'race' }); cat.link.enter({ want: 'any' }); await W.pass(5000, () => cat.link.view.step === 'in'); expect(cat.link.view.talk.on).toBe(false)
  })
})
