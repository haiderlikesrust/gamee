import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import type { ManifestMatch } from '../src/lib/match'
import type { ManifestRoom, RoomKind } from '../src/lib/rooms'
import { saidTogether } from '../src/lib/server/ai/plan-together'

// What creators say about playing a game with a course together, and which of its three ways that is: first at the goal,
// the last one still on it, or the most points.

const has = (id: string) => JSON.parse(readFileSync(`games/templates/${id}/manifest.json`, 'utf8')) as { rooms: ManifestRoom[]; match: ManifestMatch }
const way = (id: string, prompt: string) => { const m = has(id); return saidTogether(prompt, m.rooms, m.match) }

const SAID: [string, string, RoomKind][] = [
  ['runner', 'A multiplayer parkour game over floating islands, first to the top wins', 'race'],
  ['runner', 'Race your friends over floating islands. Whoever reaches the goal first wins.', 'race'],
  ['runner', 'Multiplayer platformer. Lava rises and the last one alive wins.', 'last'],
  ['runner', 'Play against your friends, who gets the most points in 3 minutes wins', 'fight'],
  ['runner', 'Up to 8 players climb a tower together, who gets furthest wins', 'last'],
  ['runner', 'online parkour, whoever climbs highest wins', 'last'],
  ['runner', 'Climb together with up to 4 friends, most points wins', 'fight'],
  ['dash', 'An endless runner online: 8 players run over the roofs, who gets furthest wins', 'last'],
  ['dash', 'Endless runner with friends. The last one running wins the fee pot.', 'last'],
  ['dash', 'online runner, who is caught last wins', 'last'],
  ['dash', 'Race against other players through a train station', 'race'],
  ['dash', 'pvp runner, most points in two minutes wins', 'fight'],
  ['dash', 'Gegen Freunde rennen, wer am weitesten kommt gewinnt', 'last'],
  ['dash', 'Corre contra tus amigos, gana quien llegue mas lejos', 'last'],
  ['dash', 'Avec des amis en ligne, celui qui va le plus loin gagne', 'last'],
]
test.each(SAID)('%s: %s', (id, prompt, as) => {
  const said = way(id, prompt)!
  expect(said.parts[0]).toMatchObject({ take: 'together', together: { way: 'versus', as } })
  expect(said.not.filter((n) => n.why === 'kind')).toEqual([])
})
test('two against two is a race of two sides', () => {
  expect(way('dash', 'duos vs duos race on the rooftops')!.parts[0]).toMatchObject({ take: 'format', format: { goal: { is: 'finish', counts: 'all' }, sides: { as: 'equal', of: 2, count: 2 } } })
})
test('a story is no match, and a game that only has races stays with them', () => {
  expect(way('dash', 'You run from the police over the roofs. Collect coins, get as far as you can.')).toBeNull()
  expect(way('runner', 'Climb to the highest island and beat your best score.')).toBeNull()
  expect(way('racer', 'Race online with friends, who gets furthest wins')!.parts[0]).toMatchObject({ together: { as: 'race' } })
})
