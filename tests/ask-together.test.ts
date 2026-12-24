import { expect, test } from 'vitest'
import type { Ask, Brief } from '../src/lib/brief'
import { ROOM_MOST, type ManifestRoom } from '../src/lib/rooms'
import type { Moment } from '../src/lib/types'

process.env.AI_MODE ??= 'demo'
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { canHere, CAN_IDS, cannotSay, missing } = await import('../src/lib/server/ai/ask/can')
const { settleBrief } = await import('../src/lib/server/brief')

// The questions before a launch, in a game that several people can play and in one that they cannot. The manifest decides.

const OWNER = 'make me a multiplayer cod like pvp game and last one to survive wins fee pot'
const MOMENTS: Moment[] = [{ key: 'enemy-beaten', label: 'an enemy is beaten' }, { key: 'boss-beaten', label: 'a boss is beaten' }]
const room = (way: 'team' | 'versus', as?: ManifestRoom['as'], most = ROOM_MOST) => ({ way, most, ...(as ? { as } : {}), line: 'Up to {n} people.', bots: true }) as ManifestRoom
const ROOMS = [room('team', undefined, 4), room('versus', 'fight'), room('versus', 'last')]
const ask = (prompt: string, rooms: ManifestRoom[]) => askFromWords(prompt, { template: 'fps', close: true }, MOMENTS, { look: 'soft', without: [], rooms })
const told = (a: Ask) => [...a.questions.flatMap((q) => q.cannot ?? []), ...a.notes.map((n) => n.id)]
const topics = (a: Ask) => a.questions.filter((q) => !q.after).map((q) => q.topic)

test('the list says no, and the manifest of a game says yes', () => {
  expect(missing()).toEqual(CAN_IDS)
  expect(missing({ rooms: [] })).toEqual(CAN_IDS)
  expect(missing({ rooms: ROOMS })).toEqual(CAN_IDS.filter((id) => id !== 'together'))
  expect(canHere('chat', { rooms: ROOMS })).toBe(false)
})

test('a game that can do it: nothing says it is impossible, and nothing is asked twice', () => {
  const a = ask(OWNER, ROOMS)
  expect(told(a)).toEqual(['brands'])
  // The page asks these two itself, with the words of the creator beside them.
  expect(topics(a)).not.toContain('together')
  expect(topics(a)).not.toContain('coins')
  expect(JSON.stringify(a)).not.toContain('computer opponents')
  // The idea without the words about other people: whether it is so is decided by a switch, not by a line.
  expect(JSON.stringify([a.game, a.must])).not.toMatch(/multiplayer|pvp|fee pot/i)
})
test('a game that cannot: as before', () => {
  const a = ask(OWNER, [])
  expect(told(a)).toEqual(expect.arrayContaining(['together', 'pot', 'brands']))
  expect(topics(a)).toEqual(expect.arrayContaining(['together', 'coins']))
  expect(a).toEqual(askFromWords(OWNER, { template: 'fps', close: true }, MOMENTS, { look: 'soft', without: [] }))
})
test('what the page does not say itself is still said', () => {
  // No word about a prize for the winner, so who earns coins is asked. A voice is still no part of a game.
  const a = ask('a shooter against other players with voice chat', ROOMS)
  expect(told(a)).toEqual(['chat'])
  expect(topics(a)).toContain('coins')
  // Money to enter is refused in both, once.
  const said = 'multiplayer shooter, entry fee 100 coins, the winner takes the pot'
  expect(told(ask(said, ROOMS))).toEqual([])
  expect(told(ask(said, []))).toEqual(expect.arrayContaining(['entry']))
})

test('a line in the brief', () => {
  const line = 'Players join over the internet with their friends.'
  const input: Brief = { game: 'A shooter in a mall.', must: [{ id: 'a', text: line, step: 'core' }], never: [], not: [], coins: [] }
  expect(settleBrief(input).not).toEqual([{ wish: line, id: 'together' }])
  expect(settleBrief(input, undefined, undefined, ROOMS)).toMatchObject({ must: [{ text: line }], not: [] })
  expect(cannotSay(line)?.id).toBe('together')
  expect(cannotSay(line, undefined, ROOMS)).toBeNull()
  // Something else in the same line is still found.
  expect(cannotSay('Players talk with their friends in a voice chat online.', undefined, ROOMS)?.id).toBe('chat')
})
