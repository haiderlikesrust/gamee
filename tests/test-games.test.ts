import { afterEach, describe, expect, test, vi } from 'vitest'
import { kit } from './kit'

// A game that is still being made lies in the library like all others, and nobody sees it unless a server is told to show it.

// No game is hidden today. So one is hidden here, to hold the way it works for the next one.
vi.mock('../src/lib/types', async (real) => ({ ...(await real<typeof import('../src/lib/types')>()), TEST_GAMES: ['motorsport'] }))
await kit('test-games')
const { isHidden, templatesOnDisk } = await import('../src/lib/server/ai/templates')
const { kindInWords, templateFromWords } = await import('../src/lib/server/ai/plan')
const { starterOf, starters } = await import('../src/lib/server/starters')
const { ideas } = await import('../src/lib/server/ideas')
const { TEMPLATE_IDS, TEST_GAMES } = await import('../src/lib/types')
afterEach(() => { delete process.env.PLOOT_TEST_GAMES })
const WISH = 'a super realistic racing game with supercars'

describe('a game that is not finished', () => {
  test.each([undefined, '', 'nothing', 'motorsports', '*'])('is nowhere when the setting is %s', (said) => {
    if (said !== undefined) process.env.PLOOT_TEST_GAMES = said
    for (const id of TEST_GAMES) { expect(isHidden(id)).toBe(true); expect(templatesOnDisk()).not.toContain(id); expect(starters().map((s) => s.id)).not.toContain(id); expect(starterOf(id)).toBeNull(); expect(ideas(templatesOnDisk()).some((i) => i.kind === id)).toBe(false) }
    // Its words lead to the game that had them before.
    expect(templateFromWords(WISH).template).toBe('racer'); expect(kindInWords(WISH)).toBe('racer')
  })
  test('is in the words when it is named, also with others', () => {
    for (const said of ['motorsport', ' hunt , motorsport ']) { process.env.PLOOT_TEST_GAMES = said; expect(isHidden('motorsport')).toBe(false); expect(templateFromWords(WISH)).toEqual({ template: 'motorsport', clear: true }) }
  })
  test('hides no other game', () => { for (const id of TEMPLATE_IDS) expect(isHidden(id)).toBe(TEST_GAMES.includes(id)) })
})
