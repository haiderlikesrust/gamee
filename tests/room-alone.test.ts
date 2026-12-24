import { describe, expect, test } from 'vitest'
import { ownLine, playButtons, wantOf } from '../games/engine/room-ui'
import { WAY_NAMES, type TogetherMenu } from '../src/lib/rooms'
import { alone, build, trace } from './room-kit'

// A game that can be played with others is still the same game alone. The same seed gives the same run, picture for
// picture, whether its manifest speaks of rooms or not. What was before is one room with one seat.

const GAMES = ['blocks', 'cards', 'dash', 'fps', 'puzzle', 'racer', 'runner', 'slasher', 'towers']
const WAYS = [{ way: 'team', most: 4, line: 'Up to {n} play it together.', bots: true }, { way: 'versus', as: 'race', most: 8, line: 'Up to {n} in one race.', bots: true }]

/** What the world looks like at every second of the run. */
async function run(name: string, rooms: typeof WAYS | null, seed: number, seconds: number) {
  const game = await alone(await build(name, { manifest: ({ rooms: _, ...m }) => (rooms ? { ...m, rooms } : m) }), { seed }), out: string[] = []
  await game.run(1000)
  for (let i = 0; i < seconds; i++) { await game.run(1000); out.push(trace(game.ctx)) }
  expect(game.errors).toEqual([])
  expect(game.ctx.room.solo && game.ctx.room.host && !game.ctx.room.together).toBe(true)
  expect(game.said.some((m) => m.t === 'net' || m.t === 'done' || m.t === 'over')).toBe(false)
  game.page.close()
  return out
}

describe.each(GAMES)('%s alone', (name) => {
  test('the same run with and without rooms, and another one with another seed', async () => {
    const without = await run(name, null, 5, 40), withRooms = await run(name, WAYS, 5, 40)
    expect(withRooms).toEqual(without)
    expect(new Set(without).size).toBeGreaterThan(10)
    expect(await run(name, null, 6, 40)).not.toEqual(without)
  }, 120_000)
})

// ---- The menu before a run alone --------------------------------------------------------------------

const RACE = { way: 'versus', as: 'race', most: 8, line: null } as const, TEAM = { way: 'team', as: null, most: 4, line: null } as const
const lines = { play: 'Play line', other: 'Other line', friends: 'Friends line' }
const offer = (o: Partial<TogetherMenu> = {}): TogetherMenu => ({ ways: [RACE], here: 0, play: 'alone', lines, own: null, ...o })
const words = (m: TogetherMenu | null) => [...playButtons(m).matchAll(/<button type="button"[^>]*data-a="(\w+)"(?: data-id="([^"]*)")?>([^<]*)/g)].map((b) => `${b[3]}: ${b[1]}${b[2] ? ` ${b[2]}` : ''}`)

describe('the menu of a game that can be played together', () => {
  test('which buttons stand there, and what each one asks for', () => {
    expect(words(null)).toEqual(['Play: play'])
    expect(words(offer({ ways: [] }))).toEqual(['Play: play'])
    expect(words(offer())).toEqual(['Play: play', 'Private lobby: with friends'])
    expect(words(offer({ here: 3 }))).toEqual(['Play: play', 'With others: with any', 'Private lobby: with friends'])
    expect(words(offer({ here: 3, play: 'together' }))).toEqual(['Play: with any', 'Alone: play', 'Private lobby: with friends'])
    expect(words(offer({ ways: [TEAM, RACE] })).slice(1, 3)).toEqual([`${WAY_NAMES.team}: with any team`, `${WAY_NAMES.versus}: with any versus`])
    // The page says that there is a list of public lobbies.
    expect(words(offer({ here: 3, play: 'together', lines: { ...lines, lobbies: 'See what is open' } }))).toEqual(['Play: with any', 'Alone: play', 'Public lobbies: with list', 'Private lobby: with friends'])
    expect(wantOf('list')).toEqual({ want: 'list', way: null })
    expect([wantOf('any'), wantOf('any team'), wantOf('friends'), wantOf('any nonsense'), wantOf(undefined)]).toEqual([
      { want: 'any', way: null }, { want: 'any', way: 'team' }, { want: 'friends', way: null }, { want: 'any', way: null }, { want: 'any', way: null }])
  })
  test('after a run: "Play again" as before, and the way to the others when somebody waits for him', () => {
    const after = (m: TogetherMenu | null) => [...playButtons(m, true).matchAll(/data-a="(\w+)"(?: data-id="([^"]*)")?>([^<]*)/g)].map((b) => `${b[3]}: ${b[1]}${b[2] ? ` ${b[2]}` : ''}`)
    for (const m of [null, offer(), offer({ ways: [], here: 3 })]) expect(playButtons(m, true)).toBe('<button type="button" class="go" data-a="play">Play again</button>')
    expect(after(offer({ here: 1, play: 'together' }))).toEqual(['Play: with any', 'Alone: play', 'Private lobby: with friends'])
    expect(after(offer({ here: 1 }))).toEqual(['Play: play', 'With others: with any', 'Private lobby: with friends'])
  })
  test('lines of the page are text, never markup', () => {
    const html = playButtons(offer({ here: 2, lines: { play: '<img src=x onerror=1>', other: '"&', friends: null } }))
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x onerror=1&gt;')
    expect(ownLine(offer({ own: '<b>x</b>' }))).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(ownLine(offer())).toBe('')
  })
  test('the press reaches the page, the page says nobody is here, and the run alone starts with a word about it', async () => {
    const game = await alone(await build('racer'), { bot: false })
    game.page.post({ t: 'together', menu: offer({ here: 1, play: 'together', own: 'Free to play. Sign in to earn TEST.' }) })
    await game.run(500)
    expect(game.page.text()).toContain('Free to play. Sign in to earn TEST.')
    const press = (id: string) => (game.page.doc as unknown as { querySelector(s: string): { click(): void } | null }).querySelector(id)!.click()
    press('button.go')
    await game.run(300)
    expect(game.said.filter((m) => m.t === 'together')).toEqual([{ t: 'together', want: 'any', way: null }])
    expect(game.started()).toBe(false)
    game.page.post({ t: 'alone', why: 'nobody' })
    await game.run(1500)
    expect(game.started()).toBe(true)
    expect(game.page.text()).toContain('Nobody else is here right now. You play alone.')
    expect(game.errors).toEqual([])
    game.page.close()
  }, 60_000)
})
