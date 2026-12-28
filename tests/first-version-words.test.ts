import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import type { GameDetail, Rule } from '../src/lib/types'
import { kit, wallet } from './kit'

// Sentences about money that somebody who launches or owns a coin found untrue or unclear when they looked at everything.

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {}, prefetch: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))
vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: null, connecting: false, signMessage: async () => '' }), WalletCancelled: class extends Error {} }))
vi.mock('../src/components/chart/coin-chart', () => ({ CoinChart: () => null }))

const k = await kit('first-words')
const { adminGames, gameDetail } = await import('../src/lib/server/games')
const registeredCoin = async () => {
  const g = await k.game({}, { open: false, buyers: [], earned: 0n })
  k.run(`UPDATE games SET origin = 'registered' WHERE id = ?`, g.id)
  return g.id
}
const words = (e: ReactElement) => renderToStaticMarkup(e).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1')
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [] })

test('what can be played after a launch is the starting game, and only the AI makes a first version', () => {
  const wrong = files('src').flatMap((f) => readFileSync(f, 'utf8').split('\n').filter((l) => /first version[^.'`]{0,30} is (?:still )?being published|(?:Play the|and the) first version of|First version, ready to play|from its first version/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 90)}`))
  expect(wrong).toEqual([])
  const launch = readFileSync('src/app/create/launch.tsx', 'utf8')
  expect(launch).toContain('The AI builds the first version next, and prizes start with it.')
})

test('the picture of the money starts at what a new game really does', async () => {
  const { MoneyFlow } = await import('../src/components/money-flow'), { blankEconomy, runsByItself } = await import('../src/lib/rules')
  const { tradeFees } = await import('../src/lib/server/fees')
  const real = runsByItself(blankEconomy()).treasury.fees
  expect(real).toEqual({ prizes: 50, events: 0, build: 0, burn: 50 })
  const html = renderToStaticMarkup(h(MoneyFlow, { fees: await tradeFees() }))
  expect(html).not.toContain('saves everything')
  expect(html).toContain('Until its creator changes it, half goes to prizes and half to buybacks.')
  expect(/role="slider"[^>]*aria-valuetext="([^"]*)"/.exec(html)![1]).toBe('Prizes 50%, Buybacks 50%')
})

test('a registered coin does not say that its trading fees build its game', async () => {
  const { BuildDigest } = await import('../src/components/game/build-section')
  const digest = (id: string) => words(h(BuildDigest, { game: gameDetail(k.row(id)), events: [], onGo: () => {}, large: true }))
  const ours = await k.game({}, { open: false, buyers: [], earned: 0n })
  expect(digest(ours.id)).toContain('Trading fees pay the AI for one part after the other.')
  const other = digest(await registeredCoin())
  expect(other).not.toMatch(/trading fees/i)
  expect(other).toContain('The AI builds one part after the other, from money set aside for it.')
})

test('the owner of the site reads what his own coin does and does not do', async () => {
  const { OwnCoinSection } = await import('../src/app/admin/own-coin'), { platformState, pinCoin } = await import('../src/lib/server/platform')
  const id = await registeredCoin()
  pinCoin(k.row(id), wallet())
  const at = () => words(h(OwnCoinSection, { state: platformState(), starts: [] }))
  expect(at()).toContain('It comes first in every list')
  expect(at()).toContain('At the start nothing of it is set aside for building. Choose a share for building in the studio')
  k.run('UPDATE games SET version_n = NULL WHERE id = ?', id)
  expect(at()).not.toContain('comes first in every list')
  expect(at()).toContain('It comes first on Explore and under Just launched. Under Live now it comes first as soon as it has a game.')
})

test('starter money is a line of its own and not called earned by trading', async () => {
  const { CoinSection } = await import('../src/components/game/coin-section'), { BuildSection } = await import('../src/components/game/build-section')
  const id = (await k.game({}, { open: false, buyers: [], earned: 0n })).id
  k.run(`DELETE FROM ledger WHERE game_id = ? AND account = 'ops'`, id)
  k.L.post({ gameId: id, account: 'ops', kind: 'starter', usd: 500_000, ref: id })
  const game = { ...gameDetail(k.row(id)), volumeUsd: 73 } as GameDetail
  expect(game.budget).toMatchObject({ earnedUsd: 0.5, starterUsd: 0.5 })
  const coin = words(h(CoinSection, { game, onRules: () => {}, onBuy: () => {}, noChart: true }))
  expect(coin).toMatch(/For the AI(?: [^$]*)? \$0(?:\.00)? /)
  expect(coin).toContain('Starter money from Ploot $0.50')
  const build = words(h(BuildSection, { game, events: [], onReport: () => {}, onSent: () => {} }))
  expect(build).toMatch(/Earned for the AI \$0(?:\.00)? /)
  expect(build).toContain('Starter money from Ploot $0.50')
})

test('a rule that pays coins works from the first version on', async () => {
  const { worksWhen } = await import('../src/components/rule-options')
  const rule = (then: unknown[]) => ({ id: 'r', on: true, when: { on: 'score', points: 100 }, who: { is: 'all' }, then, limit: { times: 1, per: 'day' } }) as unknown as Rule
  expect(worksWhen(rule([{ do: 'coins', coins: 500 }]))).toBe('Works without the AI, as soon as the first version is built.')
  expect(worksWhen(rule([{ do: 'life', lives: 1 }]))).toBe('Works the moment you save it.')
})

test('the same numbers and the same reasons on How it works and in the docs', async () => {
  const [{ default: How }, { default: Money }] = await Promise.all([import('../src/app/how/page'), import('../src/app/docs/money/page')])
  const [how, money] = [words(await How()), words(await Money())]
  const reason = 'is kept back for card and top-up fees'
  expect([how.includes(reason), money.includes(reason)]).toEqual([true, true])
  const traded = [...money.matchAll(/Traded until then (?:about (\$[\d,]+)|nothing yet)/g)].map((m) => m[1]).filter(Boolean)
  expect(traded.length).toBeGreaterThan(3)
  for (const t of traded) expect(how).toContain(`at ${t} traded`)
  const bonds = /At 411 SOL, about (\$[\d,]+) today, the curve is full/.exec(money)![1]!
  expect(how).toContain(`a market cap of about ${bonds}`)
  expect(money).toContain('A launch costs about 0.007 SOL')
})

test('a registered coin without a game is no failure and no loss on the admin page', async () => {
  const id = await registeredCoin()
  k.run(`DELETE FROM ledger WHERE game_id = ? AND account = 'ops'`, id)
  k.run(`UPDATE games SET version_n = NULL, template = 'none' WHERE id = ?`, id)
  const ours = await k.game({}, { buyers: [], earned: 0n }), of = (x: string) => adminGames().find((g) => g.id === x)!
  expect(of(id)).toMatchObject({ hasGame: false, starterUsd: 0, earnedUsd: 0 })
  expect(of(ours.id).hasGame).toBe(true)
  expect(of(ours.id).starterUsd).toBe((k.get<{ n: number | null }>(`SELECT SUM(usd) n FROM ledger WHERE game_id = ? AND kind = 'starter'`, ours.id)!.n ?? 0) / 1e6)
})
