import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import bs58 from 'bs58'
import sharp from 'sharp'
import nacl from 'tweetnacl'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

const DATA = mkdtempSync(path.join(tmpdir(), 'coinop-rewards-'))
Object.assign(process.env, { DATA_DIR: DATA, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3101' })

const { all, db, run } = await import('../src/lib/server/db')
const games = await import('../src/lib/server/games')
const launch = await import('../src/lib/server/launch')
const L = await import('../src/lib/server/ledger')
const rewards = await import('../src/lib/server/rewards')
const { chain, ChainError } = await import('../src/lib/server/chain')
const { claimGameFees } = await import('../src/lib/server/chain/sync')
const { saveImage } = await import('../src/lib/server/uploads')

const DAY = 86_400_000
const wallet = () => bs58.encode(nacl.sign.keyPair().publicKey)
const creator = wallet()
const [ann, bob, cat, dan, poor] = [wallet(), wallet(), wallet(), wallet(), wallet()]
const row = () => games.gameById(gameId)!
let gameId = ''
let counter = 0

function score(player: string | null, points: number, at: number, accepted = 1) {
  const id = `r${counter++}`
  run('INSERT INTO sessions(id, game_id, version_n, wallet, tier, started_at, last_seen) VALUES(?,?,1,?,?,?,?)', `s${id}`, gameId, player, 'player', at, at)
  run('INSERT INTO runs(id, session_id, game_id, wallet, started_at, ended_at, score, accepted) VALUES(?,?,?,?,?,?,?,?)', id, `s${id}`, gameId, player, at - 60_000, at, points, accepted)
}

beforeAll(async () => {
  const logo = await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 })
  const p = await launch.prepareLaunch({
    prompt: 'A drift racer in the rain', builder: 'claude', higgsfield: false, name: 'Rain Line', symbol: 'RAIN', description: '', logo, links: {},
    economy: { items: [], tiers: [{ id: 'player', name: 'Player', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [] } }], rewards: { enabled: true, dailyTreasuryPercent: 5, winners: 3, minHoldToWin: 1000 } },
  }, creator, 0n)
  await launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, creator)
  gameId = p.gameId
  for (const w of [creator, ann!, bob!, cat!, dan!]) {
    const { signable } = await chain().prepareSwap(games.gameRef(row()), w, 'buy', 2_000_000_000n, 1000)
    await launch.settleIntent(signable.intent, `demo:${signable.intent}`, w)
  }
  await claimGameFees(gameId)
  run('UPDATE games SET launched_at = launched_at - ? WHERE id = ?', 3 * DAY, gameId)

  const yesterday = games.utcDay(Date.now()) - DAY / 2
  score(creator, 9000, yesterday)
  score(poor!, 8000, yesterday)
  score(null, 7500, yesterday)
  score(dan!, 7000, yesterday, 0)
  score(ann!, 500, yesterday)
  score(ann!, 600, yesterday + 1000)
  score(bob!, 400, yesterday)
  score(cat!, 300, yesterday)
  score(dan!, 200, yesterday)
  score(dan!, 99_999, yesterday - DAY)
  score(dan!, 99_999, Date.now())
})
afterAll(() => {
  db().close()
  rmSync(DATA, { recursive: true, force: true })
})

test('the pot is split in falling shares that never add up to more than the pot', () => {
  const shares = rewards.splitPot(1_000_000_007n, 5)
  expect(shares).toHaveLength(5)
  expect(shares.every((s, i) => i === 0 || s < shares[i - 1]!)).toBe(true)
  const sum = shares.reduce((a, b) => a + b, 0n)
  expect(sum <= 1_000_000_007n && sum > 1_000_000_000n).toBe(true)
  expect(rewards.splitPot(0n, 3)).toEqual([])
})

test('nothing happens on a real chain while payouts are off', async () => {
  const saved = { ...process.env }
  Object.assign(process.env, { CHAIN_MODE: 'devnet', PAYOUTS_ENABLED: 'false', OPS_WALLET: creator, TREASURY_SEED: 'x'.repeat(40), SESSION_SECRET: 'y'.repeat(40) })
  vi.resetModules()
  try {
    const real = await import('../src/lib/server/rewards')
    await real.runRewardRound(gameId)
    await real.payPendingRewards()
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]
    Object.assign(process.env, saved)
    vi.resetModules()
  }
  expect(row().last_reward_at).toBeNull()
  expect(all('SELECT * FROM rewards')).toEqual([])
})

test('yesterday is paid once, to the right people', async () => {
  const before = L.treasury(gameId)
  expect(before.quote).toBeGreaterThan(0n)
  await Promise.all([rewards.runRewardRound(gameId), rewards.runRewardRound(gameId)])
  await rewards.runRewardRound(gameId)

  const booked = all<{ wallet: string; rank: number; coin: string; round: string }>('SELECT * FROM rewards ORDER BY rank')
  expect(booked.map((r) => r.wallet)).toEqual([ann, bob, cat])
  expect(new Set(booked.map((r) => r.round))).toEqual(new Set([new Date(Date.now() - DAY).toISOString().slice(0, 10)]))
  expect(BigInt(booked[0]!.coin) > BigInt(booked[1]!.coin)).toBe(true)

  const buys = all<{ quote: string; coin: string }>(`SELECT quote, coin FROM ledger WHERE kind = 'buyback'`)
  expect(buys).toHaveLength(1)
  expect(-BigInt(buys[0]!.quote)).toBe((before.quote * 5n) / 100n)
  const total = booked.reduce((s, r) => s + BigInt(r.coin), 0n)
  expect(total <= BigInt(buys[0]!.coin) + (before.coin * 5n) / 100n).toBe(true)
})

test('payments are sent once, however often they are retried', async () => {
  const booked = all<{ wallet: string; coin: string }>('SELECT wallet, coin FROM rewards ORDER BY rank')
  const held = await chain().coinBalance(ann!, row().mint!)
  await Promise.all([rewards.payPendingRewards(), rewards.payPendingRewards()])
  // As if the process died after sending but before writing it down.
  run(`UPDATE rewards SET status = 'pending', signature = NULL WHERE wallet = ?`, ann!)
  await rewards.payPendingRewards()
  expect((await chain().coinBalance(ann!, row().mint!)) - held).toBe(BigInt(booked[0]!.coin))
  expect(all(`SELECT 1 FROM rewards WHERE status = 'paid'`)).toHaveLength(3)
  expect(all(`SELECT 1 FROM ledger WHERE kind = 'reward'`)).toHaveLength(3)
  const books = L.treasury(gameId)
  expect(await chain().coinBalance(row().treasury, row().mint!)).toBe(books.coin)
  expect(await chain().quoteBalance(row().treasury)).toBe(books.quote)
})

describe('when a buyback goes wrong', () => {
  const reset = () => {
    run('DELETE FROM rewards')
    run('UPDATE games SET last_reward_at = NULL WHERE id = ?', gameId)
  }
  const buybacks = () => all(`SELECT 1 FROM ledger WHERE kind = 'buyback'`).length

  test('an unknown outcome keeps the round open and repeats the same amount', async () => {
    reset()
    const count = buybacks()
    const spy = vi.spyOn(chain(), 'buyback').mockRejectedValueOnce(new Error('socket hang up'))
    try {
      await expect(rewards.runRewardRound(gameId)).rejects.toThrow('socket hang up')
      expect(row().last_reward_at).toBeNull()
      expect(all('SELECT 1 FROM rewards')).toHaveLength(0)
      L.post({ gameId, account: 'treasury', kind: 'treasury_fee', usd: 0, quote: 1n, ref: 'more-fees' })
      await rewards.runRewardRound(gameId)
      expect(spy.mock.calls.map((c) => c[1])).toEqual([spy.mock.calls[0]![1], spy.mock.calls[0]![1]])
    } finally {
      spy.mockRestore()
      run(`DELETE FROM ledger WHERE ref = 'more-fees'`)
    }
    expect(buybacks()).toBe(count + 1)
    expect(all('SELECT 1 FROM rewards')).toHaveLength(3)
  })

  test('a refusal means the round goes on with the coins already held', async () => {
    reset()
    const count = buybacks()
    const spy = vi.spyOn(chain(), 'buyback').mockRejectedValue(new ChainError('too_big', 'Too big.'))
    try {
      await rewards.runRewardRound(gameId)
    } finally {
      spy.mockRestore()
    }
    expect(buybacks()).toBe(count)
    expect(row().last_reward_at).not.toBeNull()
    expect(all(`SELECT 1 FROM kv WHERE key LIKE 'buyback-%'`)).toHaveLength(0)
  })
})
