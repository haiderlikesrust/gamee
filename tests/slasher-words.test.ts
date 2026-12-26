import { describe, expect, test } from 'vitest'
import { sandbox } from './builder-helpers'
import manifest from '../games/templates/slasher/manifest.json'

sandbox({ AI_MODE: 'demo' })
const { kindSaid } = await import('../src/lib/server/ai/plan')
const { saidTogether } = await import('../src/lib/server/ai/plan-together')

// What people write when they want the axe game with others: which game it becomes, and who plays with whom.

test.each([
  'a sword fighting game, last one standing wins', 'Eight gladiators with swords on a frozen lake, and the last one standing wins',
  'a viking game where the last one standing with an axe wins', 'Four friends with axes bring down a giant made of ice', 'a co-op souls like with my friends against giant bosses',
])('%s: this game', (prompt) => expect(kindSaid(prompt).template).toBe('slasher'))
test.each(['a battle royale with guns, last one standing', 'soldiers shoot each other until one is left'])('%s: not this game', (prompt) => expect(kindSaid(prompt).template).not.toBe('slasher'))

describe('what a creator writes', () => {
  const said = (prompt: string) => saidTogether(prompt, manifest.rooms as never, manifest.match as never)?.parts.map((p: any) => p.format?.known ?? p.together ?? p.take)
  test.each([
    ['a co-op souls like with my friends against giant bosses', { way: 'team' }],
    ['viking hack and slash where 4 friends fight a huge golem together', { way: 'team', most: 4 }],
    ['samurai duels 1v1 online, best of 3', 'duel'],
    ['boss raid with 4 people, axes and shields', 'boss-raid'],
    ['survive waves of skeletons with friends with a sword', 'survival'],
  ])('%s', (prompt, first) => expect(said(prompt)?.[0]).toEqual(first))
  test('a fight against the computer alone needs nobody else', () => { for (const p of ['a one on one duel with an ai', 'sword duels against bots', 'a co-op game with an ai partner']) expect(said(p), p).toBeUndefined() })
})
