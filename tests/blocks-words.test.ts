import { describe, expect, test } from 'vitest'
import { sandbox } from './builder-helpers'
import manifest from '../games/templates/blocks/manifest.json'

sandbox({ AI_MODE: 'demo' })
const { kindSaid } = await import('../src/lib/server/ai/plan')
const { saidTogether } = await import('../src/lib/server/ai/plan-together')

// What people write when they want the block world with others: which game it becomes, and who plays with whom.

test.each([
  'Six friends on one island of blocks, and every night the monsters come back', 'Two teams build walls of blocks around their hearts, then the wall between them falls',
  'survival with crafting for 4 friends in one world', 'bed wars with my friends', '1v1 build battle with blocks', 'a voxel game, last one standing wins', 'two teams protect their bed and bridge to the others',
])('%s: this game', (prompt) => expect(kindSaid(prompt).template).toBe('blocks'))
test.each(['a battle royale with guns, last one standing', 'soldiers shoot each other until one is left', 'a tower defence where I protect my core from waves', 'an obby with falling blocks'])('%s: not this game', (prompt) => expect(kindSaid(prompt).template).not.toBe('blocks'))

describe('what a creator writes', () => {
  const said = (prompt: string) => saidTogether(prompt, manifest.rooms as never, manifest.match as never), parts = (prompt: string) => said(prompt)?.parts.map((p: any) => p.format ?? p.together ?? p.take)
  test.each([
    ['mine and craft together with my friends and survive the nights', { way: 'team' }],
    ['Six friends on one island of blocks, and every night the monsters come back', { most: 6 }],
    ['bed wars with blocks', { way: 'versus' }],
    ['minecraft pvp with 8 players', { way: 'versus', as: 'last' }],
    ['four teams of two protect their hearts in a voxel world', { goal: { is: 'last' }, sides: { as: 'equal', of: 2, count: 4 } }],
    ['Two teams build walls of blocks around their hearts, then the wall between them falls', { goal: { is: 'last' }, sides: { as: 'equal', of: 4, count: 2 } }],
    ['a voxel game, last one standing wins', { known: 'battle-royale' }],
  ])('%s', (prompt, first) => { expect(parts(prompt)?.[0]).toMatchObject(first); expect(said(prompt)?.not).toEqual([]) })
  test('alone it stays alone', () => { for (const p of ['dig, craft and survive the night', 'build a castle of blocks in peace', 'my base has a heart that monsters attack']) expect(said(p), p).toBeNull() })
})
