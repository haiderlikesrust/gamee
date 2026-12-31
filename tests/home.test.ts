import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { YourTurn } from '../src/components/home/start-games'
import { borrowedNames } from '../src/components/rules/plugins'
import { blankForm, MIN_PROMPT, readSaved, withIdea } from '../src/app/create/form'
import type { Activity } from '../src/lib/server/activity'
import { TEMPLATE_IDS, type GameCard } from '../src/lib/types'
import { DAY, kit } from './kit'

// What the home page shows with no coins, with a few and with many.

await kit('home')
// The whole library, also the games that a server only shows when it is told to.
process.env.PLOOT_TEST_GAMES = 'gunrace,hunt'
const { ideasToday, PLACES, stage, worthTelling } = await import('../src/lib/server/home')
const { ideas } = await import('../src/lib/server/ideas')
const { starters } = await import('../src/lib/server/starters')
const { templateFromWords } = await import('../src/lib/server/ai/plan')
const { templatesOnDisk } = await import('../src/lib/server/ai/templates')

const coins = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, slug: `c${i}` }) as GameCard)
const ready = starters()
const NOW = Date.UTC(2027, 0, 13, 11, 30)
const all = (n: number, now = NOW) => { const s = stage(coins(n), ready, now); return [...s.places, ...s.rest] }

describe('the stage', () => {
  test('is as full as it can be, however many coins there are', () => {
    for (const n of [0, 1, 3, 6, 60]) expect(stage(coins(n), ready, NOW).places).toHaveLength(Math.min(PLACES, n + ready.length))
  })
  test('shows real coins first, in their order, and every new one takes the place of a game to start from', () => {
    for (const n of [0, 1, 3, 6, 60]) {
      const { places } = stage(coins(n), ready, NOW), real = places.filter((p) => p.coin)
      expect(real.map((p) => p.id)).toEqual(coins(Math.min(n, PLACES)).map((c) => c.id))
      expect(places.slice(0, real.length)).toEqual(real)
    }
  })
  test('never loses a game to start from, because an idea can lead to any of them', () => {
    for (const n of [0, 3, 60]) expect(all(n).flatMap((p) => p.start?.id ?? []).sort()).toEqual(ready.map((s) => s.id).sort())
    const ids = all(3).map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
  test('opens with the same game all day, and with another one the next day', () => {
    expect(all(0, NOW + 60_000)).toEqual(all(0))
    const first = Array.from({ length: ready.length }, (_, d) => all(0, NOW + d * DAY)[0]!.id)
    expect(new Set(first).size).toBe(ready.length)
  })
  test('copes with a site that has nothing to show', () => expect(stage([], [], NOW)).toEqual({ places: [], rest: [] }))
})

test('the tile behind the last coin fills its row, in two columns and in three, and is gone when the row is full', () => {
  for (let coins = 1; coins <= 6; coins++) {
    const has = /class="([^"]*)"/.exec(renderToStaticMarkup(createElement(YourTurn, { coins })))![1]!.split(' ')
    const three = has.includes('lg:hidden') ? 0 : has.includes('lg:col-span-2') ? 2 : 1, two = has.includes('sm:max-lg:hidden') ? 0 : 1
    expect([(coins + three) % 3, (coins + two) % 2], `${coins} coins`).toEqual([0, 0])
    expect(has.includes('max-sm:hidden')).toBe(coins > 2)
  }
})

describe('news', () => {
  const news = (...slugs: string[]) => slugs.map((slug) => ({ game: { slug } }) as Activity)
  test('is told from four things of two coins on', () => {
    expect(worthTelling(news())).toBe(false)
    expect(worthTelling(news('a', 'b', 'c'))).toBe(false)
    expect(worthTelling(news('a', 'a', 'a', 'a', 'a'))).toBe(false)
    expect(worthTelling(news('a', 'a', 'a', 'b'))).toBe(true)
  })
})

describe('ideas', () => {
  const every = ideas(TEMPLATE_IDS)
  test.each(every)('“$text” leads to $kind', ({ kind, text }) => expect(templateFromWords(text)).toEqual({ template: kind, clear: true }))
  test('say something of their own, in one sentence that the create page takes', () => {
    expect(new Set(every.map((i) => i.text.toLowerCase())).size).toBe(every.length)
    for (const { text } of every) {
      expect(borrowedNames(text)).toEqual([])
      expect(text.length).toBeGreaterThanOrEqual(MIN_PROMPT)
      expect(text.length).toBeLessThanOrEqual(80)
    }
  })
  test('there are enough of them, only for games that are there, with every kind in turn', () => {
    const now = ideas(templatesOnDisk())
    expect(now.length).toBeGreaterThanOrEqual(24)
    expect(now.slice(0, templatesOnDisk().length).map((i) => i.kind)).toEqual(templatesOnDisk())
    expect(ideas([])).toEqual([])
    expect(ideas(['racer']).every((i) => i.kind === 'racer')).toBe(true)
  })
  test('others are in front the next day, and none is lost', () => {
    const today = ideasToday(ready, NOW), next = ideasToday(ready, NOW + DAY)
    expect(today.slice(0, 6).filter((i) => next.slice(0, 6).includes(i))).toEqual([])
    expect(new Set(next)).toEqual(new Set(today))
  })
})

describe('an idea on the create page', () => {
  test('becomes the description, and keeps what was there', () => {
    const empty = withIdea(blankForm(), 'A frog duel')
    expect([empty.prompt, empty.before]).toEqual(['A frog duel', undefined])
    const long = withIdea({ ...blankForm(), prompt: 'A long text about a lighthouse and its keeper.' }, 'A frog duel')
    expect([long.prompt, long.before]).toEqual(['A frog duel', 'A long text about a lighthouse and its keeper.'])
    // A second idea does not push the long text out.
    expect(withIdea(long, 'A toad race').before).toBe('A long text about a lighthouse and its keeper.')
    expect(withIdea(long, 'A frog duel')).toBe(long)
  })
  test('is still there after a reload, with the text from before', () => {
    const form = withIdea({ ...blankForm('Moss', 'MOSS'), prompt: 'A fort in a marsh, held for ten nights.' }, 'A frog duel')
    const back = readSaved(JSON.parse(JSON.stringify({ form, suggested: {}, packsSet: false })))!.form
    expect([back.prompt, back.before]).toEqual(['A frog duel', 'A fort in a marsh, held for ten nights.'])
    expect(readSaved({ form: { ...form, before: 7 } })!.form.before).toBeUndefined()
  })
})
