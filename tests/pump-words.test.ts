import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { estimateBuy } from '../src/app/create/form'
import { cardEarning, waysOf } from '../src/components/game/earn'
import { EarnLine } from '../src/components/game-card'
import { readyFrom, ruleStatus } from '../src/components/rules/rule-parts'
import { feeShares, howFar, newCoinShares, percentOf, PRIZES_LATER } from '../src/lib/prizes'
import type { FeeRate, GameDetail, PublicConfig } from '../src/lib/types'

// What pages say about pump.fun's fee and about when prizes start.

const curve: FeeRate = { totalBps: 125, creatorBps: 30, protocolBps: 95, lpBps: 0 }
const config = {
  fees: { curve, steps: [], toBuilding: 50 }, solUsd: 100,
  launch: { startCapSol: 27.96, fullCapSol: 410.88, fees: curve, firstSlotTaxBps: 100, vToken: '1073000000000000', vQuote: '30000000000', realToken: '793100000000000', launchCost: '7000000' },
} as unknown as PublicConfig

describe('who gets what of a trade', () => {
  test('before the first version all of the game’s part pays the AI, after it half', () => {
    expect(newCoinShares(config, false)).toEqual({ total: 125, game: 30, treasury: 0, build: 30, others: 95 })
    expect(newCoinShares(config)).toEqual({ total: 125, game: 30, treasury: 15, build: 15, others: 95 })
    expect(newCoinShares(undefined)).toEqual(newCoinShares(config))
  })
  test('nothing is lost or made up, at every step of the open market', () => {
    for (const creatorBps of [95, 90, 50, 5]) for (const open of [true, false]) {
      const s = feeShares({ totalBps: creatorBps + 25, creatorBps, protocolBps: 5, lpBps: 20 }, config, open)
      expect(s.treasury + s.build + s.others).toBeCloseTo(s.total, 9)
    }
  })
  test('percent without needless zeros', () => { expect([30, 125, 15, 47.5, 100].map(percentOf)).toEqual(['0.3%', '1.25%', '0.15%', '0.475%', '1%']) })
})

test('the first buy gets what the real curve gives: 1 SOL buys 33,875,295 coins with the extra fee of the first second', () => {
  const e = estimateBuy(1_000_000_000n, config)
  expect(Math.floor(e.coins)).toBe(33_875_295)
})

describe('until the first version', () => {
  const at = (progress: number, state: 'building' | 'waiting' | 'stopped') => ({ open: false, progress, state }) as const
  test('it says how far it is', () => {
    expect(howFar({ open: true })).toBeNull()
    expect(howFar(at(0.499, 'waiting'))).toBe('49% of the money for it is there.')
    expect(howFar(at(3, 'waiting'))).toBe('It is paid for, and the AI starts soon.')
    expect(howFar(at(1, 'building'))).toBe('The AI is building it now.')
    expect(howFar(at(1, 'stopped'))).toBe('Building waits. The money is kept for the next try.')
  })
  test('no card and no page says that something can be won, whatever is set up', () => {
    const prize = { usd: 50, name: 'Best of the day', every: 'day', endsAt: Date.now() + 1e6 }, game = { symbol: 'KITE', prize, rulePay: { coins: 500 }, prizes: at(0.4, 'waiting') } as never
    expect(cardEarning(game)).toEqual({ is: 'later', how: '40% of the money for it is there.' })
    expect(renderToStaticMarkup(h(EarnLine, { game }))).toBe('Prizes start when the AI has built the first version. 40% of the money for it is there.')
    expect(renderToStaticMarkup(h(EarnLine, { game, brief: true }))).toBe('Prizes start with the first version')
    expect(waysOf({ prizes: at(0, 'waiting') } as unknown as GameDetail)).toEqual([])
    expect(PRIZES_LATER).toBe('Prizes start when the AI has built the first version of this game.')
  })
})

/** From before coins launched on pump.fun. chain/meteora.ts itself goes away last. */
const OLD = /meteora|\b3 ?% (?:trading )?fee|fee of 3 ?%|\$2,000 (?:start|market)|\$30,000 (?:bond|market)|START_CAP_USD|opsBps|meteoraBps|bondCapUsd|startCapUsd/i
test('no old number and no old name is left', () => {
  const files: string[] = ['README.md', '.env.example']
  const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = path.join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(tsx?|md|json)$/.test(f)) files.push(p) } }
  walk('src'); walk('docs')
  const found = files.filter((f) => !/chain[\\/]meteora\.ts$/.test(f)).flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((line, i) => (OLD.test(line) ? [`${f}:${i + 1}: ${line.trim().slice(0, 120)}`] : [])))
    // These two name the old settings, to say that they do nothing any more.
    .filter((l) => !/^src[\\/]lib[\\/]server[\\/]env\.ts:\d+: const GONE|^docs[\\/]SERVER\.md:\d+: `TRADE_FEE_BPS/.test(l))
  expect(found).toEqual([])
})

test('a rule that gives coins does not say that it pays before the first version is there', () => {
  const rule = (then: unknown[]) => ({ id: 'r', on: true, when: { on: 'score', points: 100 }, who: { is: 'all' }, then, limit: { times: 1, per: 'day' } }) as never
  const live = (open: boolean) => ({ createdAt: Date.now(), prizes: open ? { open } : { open, progress: 0.4, state: 'waiting' }, economy: { rules: [rule([{ do: 'coins', coins: 5 }])] }, waitingRules: [] }) as never
  const why = (l: never, then: unknown[] = [{ do: 'coins', coins: 5 }]) => ruleStatus(rule(then), { moments: [], without: [], live: l }, true, true).why
  expect(why(null as never)).toBe('Begins when the AI has built the first version. The coins are paid when the day is over.')
  expect(why(live(false))).toBe('Begins when the AI has built the first version. The coins are paid when the day is over.')
  expect(why(live(true))).toBe('Works now. The coins are paid when the day is over.')
  expect(why(null as never, [{ do: 'coins', coins: 5 }, { do: 'life', lives: 1 }])).toBe('Works from the first run. The coins begin when the AI has built the first version. The coins are paid when the day is over.')
  expect(why(null as never, [{ do: 'life', lives: 1 }])).toBe('Works from the first run.')
  expect([readyFrom(rule([{ do: 'coins', coins: 5 }])), readyFrom(rule([{ do: 'coins', coins: 5 }]), true)]).toEqual(['Begins when the AI has built the first version.', 'Works from the first run.'])
})
