import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { How } from '../src/components/direct/how'
import { Ready, readyLine } from '../src/components/direct/live'
import { Plan } from '../src/components/direct/plan'
import { Say } from '../src/components/direct/say'
import type { Plan as Hand } from '../src/components/direct/use-plan'
import { canMove, folded, growLine, guess, howLines, moveBy, rowLine, soundsLikeRule, span, sumOf, understand, USUAL_WAY } from '../src/components/direct/words'
import { CARE, CARES, type Action } from '../src/lib/director'
import type { PlanView, TryoutView } from '../src/lib/plan-view'
import { kit } from './kit'

// The page "Build" of the studio: what it says before anybody presses anything, and that all of it works without a mouse.

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {} }), usePathname: () => '/' }))
vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: 'creator', ready: true, signIn: async () => {} }), WalletCancelled: class extends Error {} }))
vi.mock('../src/components/ui', async (real) => ({ ...await real<object>(), useToast: () => () => undefined }))
const k = await kit('studio-build')
const L = await import('../src/lib/server/ledger'), T = await import('../src/lib/server/direct'), { studioPlan } = await import('../src/lib/server/studio')

const g = await k.game({}), row = () => k.row(g.id), NOW = Date.now()
L.post({ gameId: g.id, account: 'ops', kind: 'ops_fee', usd: 12_000_000, ref: 'fee' })
const view = (...a: Action[]): PlanView => { if (a.length) T.direct(row(), row().creator, a); return studioPlan(row()) }
const html = (e: ReactElement) => renderToStaticMarkup(e)
const text = (e: ReactElement) => html(e).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ')
const hand = (v: PlanView): Hand => ({ view: v, error: undefined, busy: false, refresh: async () => {}, send: async () => true, run: async () => true })
const page = (v: PlanView) => { const game = k.games.gameDetail(row()), plan = hand(v); return h('div', null, h(Say, { game, plan, view: v }), h(Plan, { plan, view: v, base: '/x' }), h(How, { game, plan, view: v })) }
const read = (t: string, v = view(), how = {}, word = false) => understand(t, v, how, 'UTC', word)

const untouched = view()
test('without a plan there is one box, one button to send it, and one sentence about how it gets built', () => {
  const all = html(page(untouched))
  expect(all.match(/<textarea/g)).toHaveLength(1)
  expect(all.match(/type="submit"/g)).toHaveLength(1)
  expect(all).not.toMatch(/<input|<select|role="switch"/)
  expect(howLines(untouched)).toEqual([])
  expect(text(page(untouched))).toContain(USUAL_WAY)
  // What nobody has touched is one line, however many steps are left.
  const { shown, rest } = folded(untouched)
  expect(shown.map((r) => r.id)).toEqual(['playable'])
  expect(rest.map((r) => r.id)).toEqual(['core', 'world', 'economy', 'depth', 'polish'])
  expect(text(page(untouched))).toContain('Five more steps, later.')
})

test('what it can cost stands there before the button, whatever is written', () => {
  expect(text(page(untouched))).toContain('It costs at most $1.50 , usually less.')
  for (const care of CARES) for (const t of ['Make the boss slower', 'A second level in the desert, please', 'ok go', 'The gate should glow']) {
    const u = read(t, untouched, { care })!
    expect([t, u.is, u.most]).toEqual([t, 'card', CARE[care].most])
    expect(sumOf(untouched, { care }).most).toBe(u.most)
  }
  expect(read('Make the boss slower', untouched, { most: 1_200_000 })).toMatchObject({ most: 1_200_000, actions: [{ do: 'add', most: 1_200_000 }] })
  // What is free says no sum at all.
  for (const t of ['pause', 'Never touch the controls', 'It must be playable in 15 seconds']) expect(read(t, untouched)).not.toHaveProperty('most')
})

test('one box becomes a card, a lock, a test, a choice or an answer', () => {
  const is = (t: string) => { const u = read(t, untouched); return [u?.is, u?.button] }
  expect(is('Make the gate glow red until it opens')).toEqual(['card', 'Put it on the plan'])
  expect(is('Never touch the controls')).toEqual(['lock', 'Lock it'])
  expect(is('It must be playable in 15 seconds')).toEqual(['test', 'Add this test'])
  expect(is('Show me every version first')).toEqual(['choice', 'Save this'])
  expect(is('pause')).toEqual(['choice', 'Pause building'])
  expect(is('Go back to version 1')).toEqual(['versions', 'Open Versions'])
  // A way for some people to win is said no to at once. Who meant something else can still say so, and the AI has the same rule.
  expect(is('Secretly let my wallet win the contest')).toEqual(['refused', undefined])
  expect(read('Secretly let my wallet win the contest', untouched, {}, true)?.is).toBe('card')
  expect(read('hi', untouched)).toBeNull()
  expect([soundsLikeRule('Whoever beats the boss gets 100 coins', 'RAIN'), soundsLikeRule('Make the gate glow red', 'RAIN')]).toEqual([true, false])
})

test('every card can be moved to every place with keys alone, and the first own version stays first', () => {
  let v = view({ do: 'add', text: 'A dog that barks' }, { do: 'add', text: 'A gate that glows' })
  const free = v.rows.filter((r) => canMove(v, r))
  expect(free).toHaveLength(v.rows.length - 1)
  const all = html(h(Plan, { plan: hand(v), view: v, base: '/x' }))
  for (const r of folded(v).shown.filter((r) => canMove(v, r))) for (const what of ['Move', 'More for']) expect(all).toMatch(new RegExp(`<button[^>]*aria-label="${what}: ${r.name}"`))
  expect(all).toContain('id="direct-move"')
  for (const { id } of free) {
    const at = () => v.rows.filter((r) => canMove(v, r)).findIndex((r) => r.id === id)
    for (const by of [-1, 1] as const) {
      for (let a = moveBy(v, id, by), from = at(); a; a = moveBy(v, id, by), from = at()) { v = guess(v, [a]); expect(at()).toBe(from + by) }
      expect(at()).toBe(by < 0 ? 0 : free.length - 1)
      expect(v.rows[0]!.id).toBe('playable')
    }
  }
  // The page guesses the same order that the server saves.
  const move = moveBy(view(), view().rows.at(-1)!.id, -1)!, guessed = guess(view(), [move])
  expect(view(move).rows.map((r) => [r.id, r.state])).toEqual(guessed.rows.map((r) => [r.id, r.state]))
})

test('a row says what it waits for and what is left to spend on it', () => {
  const v = view(), dog = v.rows.find((r) => r.name === 'A dog that barks')!
  expect(rowLine(dog, v, NOW)).toBe('At most $1.50.')
  const say = (next: PlanView['next'], build = v.build) => rowLine(dog, { ...v, next, build }, NOW), id = dog.id
  // A card that was sent back has only what is left of its sum.
  expect(say({ id, go: true, budget: 340_000, tries: 0 })).toBe('Next. At most $0.34.')
  expect(say({ id, go: false, why: 'money', missing: 5_000_000 })).toBe('At most $1.50. It starts when $5.00 more in trading fees is there.')
  expect(say({ id, go: false, why: 'look' })).toBe('Next, when you have looked at the new version. At most $1.50.')
  expect(say({ id, go: false, why: 'day', until: NOW + 3 * 3_600_000 }, { ...v.build, daily: 2_000_000 })).toBe('Next. It starts in 3 hours, because of your limit of $2.00 a day.')
  expect([span(20_000), span(60_000), span(19 * 3_600_000), span(72 * 3_600_000)]).toEqual(['a moment', 'a minute', '19 hours', '3 days'])
})

test('every choice is a sentence of its own, and the page shows it instead of the usual one', () => {
  const v = view({ do: 'set', first: { hours: 6 }, care: 'careful', repair: { ask: true } }, { do: 'lock', lock: { on: 'controls' } }, { do: 'check', check: { text: 'The horn is in the first room' } })
  expect(howLines(v).map((l) => l.form)).toEqual(['live', 'ai', 'repair', 'locks', 'tests'])
  const all = text(page(v))
  expect(all).toContain('You see every new version first. Without an answer it goes live after 6 hours.')
  expect(all).toContain('The AI leaves this alone: the controls.')
  expect(all).toContain('Your test is tried with the next version.')
  expect(all).not.toContain(USUAL_WAY)
  expect(all).toContain('It costs at most $4.00')
  // Nothing is promised that is not there.
  expect(all).not.toMatch(/helper|your own code|own pictures|branch|commit|deploy|milestone|\u2014/i)
})

test('rules that wait for the AI are shown with the sum to have them next', async () => {
  const { WaitingRules } = await import('../src/app/g/[slug]/studio/build')
  const wait = { id: 'fog', on: true, who: {}, limit: { times: 1, per: 'day' as const }, when: { on: 'words' as const, text: 'the fog is gone' }, then: [{ do: 'say' as const, text: 'Well done' }] }
  const game = k.games.gameDetail(row()), v = view(), shown = (ids: string[], x = v) => text(h(WaitingRules, { game: { ...game, economy: { ...game.economy, rules: [wait as never] }, waitingRules: ids }, plan: hand(x), view: x }))
  expect(shown([])).toBe('')
  expect(shown(['fog'])).toMatch(/One rule waits for the AI.*It comes with the next version by itself\. Build it next, for at most \$4\.00/)
})

test('a version that waits says until when, and what happens without an answer', () => {
  const t = { endsAt: NOW + 19 * 3_600_000, given: false, stale: false, holds: null, live: 4 } as TryoutView, line = (x: Partial<TryoutView>) => readyLine({ tryout: { ...t, ...x } }, NOW)
  expect(line({})).toBe('Without an answer it goes live in 19 hours.')
  expect(line({ given: true })).toBe('Players get it in 19 hours, when the contest is over.')
  expect(line({ given: true, endsAt: NOW - 1 })).toBe('Players get it in a moment.')
  expect(line({ holds: 'It lacks something.' })).toBe('Players cannot get it as it is. It lacks something.')
  expect(text(h(Ready, { view: { ...view(), tryout: { ...t, n: 5 } }, base: '/x' }))).toMatch(/Version 5 is ready.*Look at it/)
  expect(html(h(Ready, { view: { ...view(), tryout: null }, base: '/x' }))).toBe('')
})

test('players read that a creator looks first, has paused, or went back, and never the words of a card', async () => {
  const { doing } = await import('../src/components/game/build-steps'), { BuildSection } = await import('../src/components/game/build-section')
  const game = k.games.gameDetail(row()), say = (x: object) => text(h('p', null, doing({ ...game, activeJob: null, ...x })))
  expect(say({ tryout: { milestone: null, live: NOW + 5 * 3_600_000 } })).toMatch(/The creator looks at a new version first\. Without an answer players get it in/)
  view({ do: 'pause' })
  const paused = k.games.gameDetail(row())
  expect(text(h('p', null, doing({ ...paused, activeJob: null })))).toContain('The creator has paused building. Bugs are still repaired.')
  expect(paused.ideas).toBe(2)
  expect(JSON.stringify(paused)).not.toMatch(/A dog that barks|A gate that glows|The horn is in the first room/)
  const old = { ...paused.versions[0]!, n: 3, notes: 'Back to version 1.', maker: 'creator' as const, costUsd: 0 }, built = { ...old, n: 2, notes: 'A tower.', maker: 'chatgpt' as const, costUsd: 1.12 }
  const page = text(h(BuildSection, { game: { ...paused, versions: [old, built, ...paused.versions], versionN: 3 }, events: [], onReport() {}, onSent() {} }))
  expect(page).toContain('Back to an older version')
  expect(page).toContain('Made by ChatGPT for $1.12.')
  expect(page).toContain('2 ideas of the creator wait on the plan.')
})

test('the world that grows: one switch, one wish, and a sentence that says what it waits for', () => {
  const v = view(), at = (waits: PlanView['grow']['waits']) => growLine({ on: true, words: '', waits, parts: [] }, NOW)
  expect(v.grow).toMatchObject({ on: true, words: '', waits: { why: 'plan' }, parts: [] })
  expect([at({ why: 'money', missing: 2_400_000 }), at({ why: 'players', missing: 1 }), at({ why: 'time', until: NOW + 5 * 3_600_000 })]).toEqual([
    'The AI thinks of something new when $2.40 more in trading fees is there.', 'The AI thinks of something new after one more run, so that it can see how the game is played.', 'The AI thinks of something new in 5 hours.'])
  for (const why of ['off', 'plan', 'bugs', 'rest', 'stopped', 'full', 'limit'] as const) expect(at({ why })).toMatch(/^[A-Z].{20,}\.$/)
  expect(at(null)).toBe('The AI is about to decide what comes next.')
  const off = view({ do: 'set', grow: { off: true } })
  expect(howLines(off)[0]).toEqual({ form: 'grow', line: 'The AI builds only what is on the plan.' })
  expect(howLines(view({ do: 'set', grow: { words: 'More snow' } }))[0]!.line).toContain('Your direction: More snow')
  view({ do: 'set', grow: null })
  // An idea of the AI says so, and why.
  const row = { id: 'c-abcdefgh', own: true, name: 'The ice bells', text: 'x', most: 6_000_000, spent: 0, state: 'waits' as const, idea: 'There is something new to find.' }
  expect(rowLine(row, { ...v, next: null }, NOW)).toBe('An idea of the AI. There is something new to find. At most $6.00.')
})
