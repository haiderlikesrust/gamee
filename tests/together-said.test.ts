import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import type { ManifestRoom, SaidPart } from '../src/lib/rooms'
import { togetherSchema } from '../src/lib/rooms'

// What a prompt says about playing together. LEARNED was used to write the words. FRESH was written before the first try,
// and what it missed at first was added later, so it says that nothing was lost, and not how good the words are.

const program = vi.hoisted(() => ({ there: true }))
vi.mock('../src/lib/server/env', async (load) => {
  const env = await load<typeof import('../src/lib/server/env')>()
  return { ...env, roomsAt: () => (program.there ? { url: 'ws://localhost:3342', key: new Uint8Array(32) } : null) }
})
const { saidTogether, wantsTogether } = await import('../src/lib/server/ai/plan-together')

const way = (way: 'team' | 'versus', most: number, as?: ManifestRoom['as']): ManifestRoom => ({ way, most, ...(as ? { as } : {}), line: 'Play with up to {n} people.', bots: true }) as ManifestRoom
const shooter = [way('team', 4), way('versus', 8, 'fight'), way('versus', 8, 'last')], racer = [way('versus', 8, 'race')], cards = [way('versus', 2, 'turns')], towers = [way('team', 4)], alone: ManifestRoom[] = []

const LISTS = JSON.parse(readFileSync(new URL('./together-said.json', import.meta.url), 'utf8')) as {
  how: [string, string | null, number | null][]; yes: string[]; no: string[]; sentence: [string, 'shooter' | 'racer' | 'cards' | 'towers' | 'alone', string][]
}
const GAMES = { shooter, racer, cards, towers, alone }

test.each(LISTS.how)('%s', (prompt, how, most) => {
  const t = wantsTogether(prompt)
  expect(t && [t.way, t.most]).toEqual([how, most])
})
test('people are found', () => expect(LISTS.yes.filter((p) => !wantsTogether(p))).toEqual([]))
test('friends, teams and rivals of a story are no players', () => expect(LISTS.no.filter((p) => wantsTogether(p))).toEqual([]))

/** What is found, short: way, kind, most, then prize, fees, big, then what is refused. */
const short = (parts: SaidPart[], not: { why: string }[]) => [
  ...parts.map((x) => (x.take === 'together' ? [x.together.way, x.together.as, x.together.most].filter(Boolean).join(' ') : x.take === 'prize' ? `prize ${x.share}` : x.take === 'fees' && x.to === 'events' ? 'savings' : x.take)),
  ...not.map((n) => `no:${n.why}`)].join(', ')
test.each(LISTS.sentence)('%s', (prompt, game, want) => {
  const s = saidTogether(prompt, GAMES[game])
  expect(s ? short(s.parts, s.not) : '-').toBe(want)
  for (const p of s?.parts ?? []) {
    // Every part stands next to words the creator really wrote.
    expect(prompt).toContain(p.said.split(/(?<=[.!?])\s/)[0])
    if (p.take === 'together') expect(togetherSchema.safeParse(p.together).success).toBe(true)
  }
})

test('the sentence of the owner', () => {
  const said = 'make me a multiplayer cod like pvp game and last one to survive wins fee pot'
  expect(saidTogether(said, shooter)).toEqual({
    parts: [{ take: 'together', said, together: { way: 'versus', as: 'last' } }, { take: 'prize', said, share: 5 }, { take: 'fees', said, to: 'prizes' }], not: [{ said, why: 'whole' }],
  })
})
