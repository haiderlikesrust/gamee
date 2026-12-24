import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

Object.assign(process.env, { DATA_DIR: mkdtempSync(path.join(tmpdir(), 'ploot-pot-words-')), CHAIN_MODE: 'demo', AI_MODE: 'demo' })
const { planFor } = await import('../src/lib/server/ai/plan')
const { askFor } = await import('../src/lib/server/ai/ask')

const read = async (t: string) => {
  const p = await planFor(t, { mayUseModel: false })
  return { rules: p.said, timed: p.timed!, ask: await askFor(t, { template: p.template, close: true }, { mayUseModel: false }) }
}

describe('money for the pot', () => {
  test.each(['A shooter. Every death pays 5 coins to the pot', 'A shooter. each death adds 5 tokens to the treasury', 'A shooter, 10 coins into the prize pot for every run'])('%s: is no reward for the player, and the creator is told', async (t) => {
    const { rules, ask } = await read(t)
    expect(rules).toEqual([])
    expect(JSON.stringify(ask)).toMatch(/Nobody can pay or bet to play, and no game takes coins from a player\./)
    expect(ask.understood).toBe('A shooter.')
  })
  test('a contest of every day does not make a reward rare', async () => {
    const { rules, timed } = await read('A shooter. every kill gives 3 tokens and the top 10 each day share 20%')
    expect(rules).toMatchObject([{ when: { key: 'enemy-beaten' }, then: [{ do: 'coins', coins: 3 }], limit: { times: 5, per: 'day' } }])
    expect(timed.contests).toMatchObject([{ every: 'day', winners: 10, share: 20 }])
    // Where it does belong to the reward it stays.
    expect((await read('A shooter. every kill gives 3 tokens, once a day')).rules).toMatchObject([{ limit: { times: 1, per: 'day' } }])
  })
  test('more than a contest can pay is said, and not that somebody wanted everything', async () => {
    const { ask, timed } = await read('A racing game. top 3 every hour split 10% of pot')
    expect(timed.contests).toMatchObject([{ every: 'hour', winners: 3, share: 5 }])
    expect(ask.notes).toMatchObject([{ id: 'pot', says: expect.stringMatching(/^A contest can pay the best players a part of the prize pot: up to 20% a day/) }])
  })
})
