import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { DOCS } from '../src/lib/docs-pages'
import SHOTS from '../src/lib/docs-shots.json'
import { runsByItself, blankEconomy } from '../src/lib/rules'
import { economySchema } from '../src/lib/types'
import { templateFromWords, templateManifest } from '../src/lib/server/ai/plan'
import { saidTogether } from '../src/lib/server/ai/plan-together'
import { templatesOnDisk } from '../src/lib/server/ai/templates'
import { BETTER, BUYBACKS, buybackSaid, CONTESTS, contestSaid, EXAMPLE, PROMPTS, recipes, RULES, ruleSaid, STUDIO, studioSaid } from '../src/lib/server/docs-examples'
import { SAID_TOGETHER } from '../src/lib/server/docs-facts'

// The whole library, also the games that a server only shows when it is told to.
process.env.PLOOT_TEST_GAMES = 'hunt'

// Somebody copies an example from /docs into the site. Then it has to do what the page says.

const pageOf = (slug: string) => readFileSync(`src/app/docs/${slug && `${slug}/`}page.tsx`, 'utf8')

describe('the examples', () => {
  test('every starting game has a description that leads to it', () => {
    expect(PROMPTS.map((p) => p.id).sort()).toEqual([...templatesOnDisk()].sort())
    for (const { id, prompt } of PROMPTS) { expect([prompt, templateFromWords(prompt)]).toEqual([prompt, { template: id, clear: true }]); expect(prompt.length).toBeLessThan(400) }
  })
  test('a strong description names its game', () => { for (const b of BETTER) expect([b.strong, templateFromWords(b.strong).clear]).toEqual([b.strong, true]) })
  test.each(RULES.flatMap((g) => g.rules.map((r) => [r.said, r.game] as const)))('%s', (said, game) => {
    const r = ruleSaid(said, game)
    expect(r.into).toMatch(/^[A-Z].+\.$/)
    if (/coins/.test(said)) expect(r.into).toMatch(/up to [\d,]+ GLOW/)
    // Only this one is meant to show that the AI has to build something.
    expect([said, r.words]).toEqual([said, said.includes('hidden door')])
  })
  test('contests and buybacks', () => {
    for (const c of CONTESTS) expect(contestSaid(c).into).toMatch(/of the prize pot/)
    expect(BUYBACKS.map((b) => buybackSaid(b).into)).toEqual([
      '30% of the treasury’s fees are set aside for buybacks. Every hour, all of the buyback money buys GLOW, which is then burned.',
      'Every $500 traded, all of the buyback money buys GLOW, which is then burned.',
      'No money is set aside for buybacks.',
    ])
  })
  test('the studio hears what the table says', () => { for (const s of STUDIO) expect([s.said, studioSaid(s.said)]).toEqual([s.said, s.is]) })
  test('the setups are allowed', () => {
    expect(economySchema.safeParse(EXAMPLE).success).toBe(true)
    for (const r of recipes()) expect([r.name, economySchema.safeParse({ ...blankEconomy(), treasury: r.economy.treasury }).success]).toEqual([r.name, true])
  })
  test('ways to play together', () => {
    const m = templateManifest('fps')
    for (const s of SAID_TOGETHER) expect([s, saidTogether(s, m.rooms ?? [], m.match)]).not.toEqual([s, null])
  })
})

describe('the pages', () => {
  test('a game that nobody sets up does what the docs say', () => {
    const t = runsByItself(blankEconomy()).treasury
    expect([t.fees, t.contests.map((c) => c.every)]).toEqual([{ prizes: 50, events: 0, build: 0, burn: 50 }, ['day']])
  })
  test('the table of contents and the pages are the same', () => {
    expect(readdirSync('src/app/docs', { withFileTypes: true }).filter((f) => f.isDirectory()).map((f) => f.name).sort()).toEqual(DOCS.map((p) => p.slug).filter(Boolean).sort())
    for (const p of DOCS) expect([p.slug, [...pageOf(p.slug).matchAll(/<Section page="([^"]*)" id="([^"]+)"/g)].map((m) => `${m[1]}#${m[2]}`)]).toEqual([p.slug, p.sections.map((s) => `${p.slug}#${s.id}`)])
  })
  test('links lead somewhere', () => {
    for (const p of DOCS) for (const [, page, section] of pageOf(p.slug).matchAll(/<To page="([^"]+)"(?: section="([^"]+)")?/g)) {
      const to = DOCS.find((x) => x.slug === page)
      expect([p.slug, page, !!to]).toEqual([p.slug, page, true])
      if (section) expect([p.slug, page, section, to!.sections.some((s) => s.id === section)]).toEqual([p.slug, page, section, true])
    }
    const how = readFileSync('src/app/how/page.tsx', 'utf8')
    expect(how).toContain('id="risks"')
  })
  test('every picture is there in both themes, has its words, and is used', () => {
    const all = DOCS.map((p) => pageOf(p.slug)).join('\n'), used = [...all.matchAll(/<Shot name="([^"]+)" alt="([^"]{20,})"/g)].map((m) => m[1]!)
    expect([...used].sort()).toEqual(Object.keys(SHOTS).sort())
    expect(all.match(/<Shot /g)!.length).toBe(used.length)
    for (const n of used) for (const t of ['light', 'dark']) expect([n, t, existsSync(`public/docs/${n}-${t}.webp`)]).toEqual([n, t, true])
  })
  test('nothing is promised that may not be', () => {
    const all = DOCS.map((p) => pageOf(p.slug)).join('\n')
    expect(all).not.toMatch(/guarantee|passive income|risk[- ]free|price (?:will|goes up)|to the moon|profit/i)
    expect(all).not.toMatch(/—|–/)
  })
})
