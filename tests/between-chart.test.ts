import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { CandlesAnswer } from '../src/lib/candles'
import { mount } from './hooks'

// The head of a coin page and its chart ask the server at different times. They stand next to each other, so they say one number.

vi.mock('react', async (o) => ({ ...(await o<object>()), ...(await import('./hooks')).react }))
const { lookAgain, useCandles, useMarketCap } = await import('../src/components/chart/use-candles')

let cap = 0
const answer = (): CandlesAnswer => ({ step: '1m', candles: [], more: false, launchedAt: 0, start: 20, bond: 400, now: Date.now(), live: [Math.floor(Date.now() / 60_000) * 60_000, 20, cap, 20, cap, 150, 1], steps: ['1m'] })
beforeEach(() => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => undefined, removeEventListener: () => undefined })
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(answer())))
})
afterEach(() => { vi.unstubAllGlobals() })

test('while a chart is open the head says its number, and afterwards what was heard last', async () => {
  // Two answers in the same millisecond could not be told apart.
  const later = () => new Promise((r) => setTimeout(r, 5))
  let game = { mint: 'm', marketCapUsd: 3000 }
  const head = mount(() => useMarketCap(game))
  expect(head.current).toBe(3000)
  cap = 30
  await later()
  const chart = mount(() => useCandles('m', '1m'))
  await chart.settle(20)
  expect([chart.current.series?.live[4], head.current]).toEqual([30, 4500])
  // The chart asks more often, and what the page hears in between does not take its place.
  cap = 40
  await later()
  lookAgain('m')
  await chart.settle(20)
  expect(head.current).toBe(6000)
  await later()
  game = { mint: 'm', marketCapUsd: 6100 }
  const other = mount(() => useMarketCap(game))
  expect(other.current).toBe(6000)
  // Closed, and the page has heard something newer than the chart did.
  chart.unmount()
  await head.settle()
  expect([mount(() => useMarketCap(game)).current, mount(() => useMarketCap({ mint: 'another', marketCapUsd: 5 })).current]).toEqual([6100, 5])
})
