import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { DeskProvider, type Desk } from '../src/components/rules/context'
import { Formats } from '../src/components/together/formats'
import { MatchPrizePart } from '../src/components/together/match-prize'
import { FIT, KNOWN, settle, type ManifestMatch, type MatchDraft, type MatchFormat } from '../src/lib/match'
import { withFormats } from '../src/lib/together'
import type { ManifestRoom } from '../src/lib/rooms'
import { blankEconomy } from '../src/lib/rules'
import { settingsSchema, type Economy, type Settings } from '../src/lib/types'

// The pieces of the page in which a creator shapes his matches, drawn without a browser: nothing is chosen for him, only what his game can do
// stands there, and what he has chosen is said in the same sentences as everywhere.

vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: null, connecting: false }) }))
vi.mock('../src/components/ui', async (real) => ({ ...await real<object>(), useToast: () => () => undefined }))

const manifest = (kind: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, `../games/templates/${kind}/manifest.json`), 'utf8')) as { match: ManifestMatch; rooms: ManifestRoom[] }
const FPS = manifest('fps'), RACER = manifest('racer')
const text = (e: ReactElement) => renderToStaticMarkup(e).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, "'").replace(/\s+/g, ' ')
const make = (d: MatchDraft): MatchFormat => settle({ id: 'own', name: 'Own', ...d }).format
const some = (...f: MatchFormat[]) => withFormats(settingsSchema.parse({}), f)
const editor = (value: Pick<Settings, 'together' | 'match'>, has = FPS.match) => text(h(Formats, { has, value, onChange: () => undefined }))

describe('the ways to play', () => {
  test('nothing is in the game until he takes one, and it says so', () => {
    const page = editor({})
    expect(page).toContain('None of this is in your game yet.')
    expect(page).toContain('Shape your own')
    for (const name of ['Battle royale', 'Duos', 'Squads', 'Team deathmatch', 'Free for all']) expect(page).toContain(name)
    expect(page).not.toMatch(/undefined|NaN|null/)
  })
  test('a racing game is offered races and nothing that needs a gun', () => {
    const page = editor({}, RACER.match)
    expect(page).toContain('Race')
    for (const name of ['Battle royale', 'Squads', 'Team deathmatch', 'Juggernaut']) expect(page).not.toContain(name)
  })
  test('what he has taken stands there with its sentences, and is not offered twice', () => {
    const duo = make({ ...KNOWN.duos, known: 'duos', id: 'duos', name: 'Duos' }), page = editor(some(duo))
    expect(page).toContain('Duos'); expect(page).toContain('Add another way to play')
    expect(page).not.toContain('None of this is in your game yet.')
  })
  test('five are the most, and one that the game can no longer play says so', () => {
    const five = Array.from({ length: FIT.formats }, (_, i) => make({ ...KNOWN.duos, id: `way-${i}`, name: `Way ${i}` }))
    expect(editor(some(...five))).toContain(`${FIT.formats} ways to play are the most`)
    expect(editor(some(five[0]!), RACER.match)).toContain('Your game cannot be played like that now. Nobody sees it until it can.')
  })
})

describe('the prize of a match', () => {
  const show = (settings: Settings, prize: Economy['treasury']['matchPrize'], game: { rooms: ManifestRoom[]; match: ManifestMatch } = FPS) => {
    const blank = blankEconomy(), economy: Economy = { ...blank, treasury: { ...blank.treasury, ...(prize && { matchPrize: prize }) } }
    const desk = { book: { economy, settings }, game: { symbol: 'RAIN', prompt: '', price: 0.001, dials: [], moments: [], without: [], said: [], template: 'fps', live: null, rooms: game.rooms, match: game.match }, terms: { symbol: 'RAIN', economy, moments: [] }, plugins: {}, row: null, added: null, checked: false, problem: () => undefined, problems: () => [] } as unknown as Desk
    return text(h(DeskProvider, { value: desk, children: h(MatchPrizePart) }))
  }
  const settings = (...f: MatchFormat[]) => ({ ...settingsSchema.parse({}), ...some(...f) }) as Settings
  test('who gets a part is asked only where matches are shaped, and sides read how they share', () => {
    const duos = settings(make(KNOWN.duos)), page = show(duos, { share: 5, minHold: 10_000 })
    expect(page).toContain('Who gets a part of it'); expect(page).toContain('Only the first')
    expect(page).toContain('People on one side share what their side wins. A larger side wins no more than a small one.')
    expect(show(settings(make(KNOWN.solo)), { share: 5, minHold: 10_000 })).not.toContain('People on one side')
    expect(show({ ...settingsSchema.parse({}), together: { way: 'versus', as: 'last' } }, { share: 5, minHold: 10_000 })).not.toContain('Who gets a part of it')
  })
  test('a split says from how many sides each place pays', () => {
    expect(show(settings(make(KNOWN.solo)), { share: 5, minHold: 10_000, places: [60, 30, 10] })).toMatch(/60% for the first, 30% for the second, 10% for the third\. The second place pays from 4 sides on, the third from 6/)
  })
  test('without a match against others there is nothing to pay', () => { expect(show(settingsSchema.parse({}), undefined)).toBe('') })
})
