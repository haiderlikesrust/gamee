import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { describe, expect, test } from 'vitest'
import { contest, fees, kit, plan, SOL, wallet } from './kit'

// The owner takes one game off the site: it is gone from every list, nobody can play, buy or build it, and whoever holds
// the coin can still sell it and is still paid.

const pair = nacl.sign.keyPair(), owner = bs58.encode(pair.publicKey)
const k = await kit('off', { ADMIN_WALLETS: owner, PAYOUTS_ENABLED: 'true' })
const { namedGame, offGames, onlyOff, putOn, takeOff } = await import('../src/lib/server/off')
const { findGames } = await import('../src/lib/server/explore')
const { latest, pulse } = await import('../src/lib/server/activity')
const { scheduleBuilds } = await import('../src/lib/server/ai/scheduler')
const { claimJob, renewLease } = await import('../src/lib/server/ai/jobs')
const { servePlay } = await import('../src/lib/server/play')
const { sessionCookie } = await import('../src/lib/server/auth')
const route = async (file: string) => (await import(`../src/app/api/${file}/route`)) as Record<'GET' | 'POST', (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>>
const swap = await route('games/[slug]/swap'), quote = await route('games/[slug]/quote'), player = await route('games/[slug]/player'), session = await route('games/[slug]/session')
const detail = await route('games/[slug]'), metadata = (await import('../src/app/m/[mint]/route')) as unknown as Awaited<ReturnType<typeof route>>, uploads = await route('uploads/[file]'), admin = await route('admin/games')

const at = 'http://localhost:3101'
const ask = (r: Awaited<ReturnType<typeof route>>, params: Record<string, string>, o: { who?: string; body?: unknown; q?: string } = {}) =>
  (o.body ? r.POST : r.GET)(new Request(`${at}/api/x${o.q ?? ''}`, { method: o.body ? 'POST' : 'GET', ...(o.body ? { body: JSON.stringify(o.body) } : {}), headers: { origin: at, ...(o.who ? { cookie: sessionCookie(o.who).split(';')[0]! } : {}) } }), { params: Promise.resolve(params) })
const daily = { treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ share: 20, winners: 1, split: 'even' })] }) }

describe('a game that is taken off', () => {
  test('is gone from every list, cannot be played, bought or built, and says why', async () => {
    const me = wallet(), [g, other] = [await k.game(daily, { buyers: [me] }), await k.game()], { mint } = k.row(g.id), slug = mint!
    k.run(`INSERT INTO events(game_id, ts, type, level, message) VALUES(?,?,'launch','good','It launched.')`, g.id, Date.now())
    const listed = () => findGames({}).games.map((x) => x.mint)
    expect(listed()).toContain(mint)
    expect(latest(50).some((n) => n.game.mint === mint)).toBe(true)
    const before = (await pulse()).games

    expect(takeOff(namedGame(` ${mint} `)!, 'It uses the name of somebody else.')).toBe(true)
    expect(takeOff(k.row(g.id), 'Again.')).toBe(false)
    expect(offGames()).toEqual([{ mint, name: k.row(g.id).name, symbol: 'RAIN', at: Date.now(), why: 'It uses the name of somebody else.' }])

    k.pass(60_000)
    expect(listed()).toEqual([k.row(other.id).mint])
    expect(findGames({ q: mint! }).games).toEqual([])
    expect(latest(50).some((n) => n.game.mint === mint)).toBe(false)
    expect((await pulse()).games).toBe(before - 1)
    expect((await ask(detail, { slug })).status).toBe(404)
    expect((await ask(session, { slug }, { who: me, body: {} })).status).toBe(404)
    expect(k.games.findGame(g.slug)).toBeUndefined()

    // Nobody can buy it, and nobody is locked in.
    const buy = await ask(swap, { slug }, { who: me, body: { side: 'buy', amount: '1000000', slippageBps: 500 } })
    expect([buy.status, JSON.stringify(await buy.json()).includes('nobody can buy it here')]).toEqual([409, true])
    expect((await ask(quote, { slug }, { q: '?side=buy&amount=1000000' })).status).toBe(409)
    expect((await ask(quote, { slug }, { q: '?side=sell&amount=1000000' })).status).toBe(200)
    expect((await ask(swap, { slug }, { who: me, body: { side: 'sell', amount: '1000000', slippageBps: 500 } })).status).toBe(200)
    const mine = await (await ask(player, { slug }, { who: me })).json() as { coinBalance: string }
    expect(BigInt(mine.coinBalance) > 0n).toBe(true)

    // What wallets show of the coin has neither its picture nor its links.
    k.run(`UPDATE games SET links = '{"website":"https://bad.example"}' WHERE id = ?`, g.id)
    const paper = await (await ask(metadata, { mint: slug })).text()
    expect(paper).not.toContain('bad.example')
    expect(paper).toContain('/brand/empty.png')

    expect(putOn(k.row(g.id))).toBe(true)
    expect(putOn(k.row(g.id))).toBe(false)
    k.pass(60_000)
    expect(listed().sort()).toEqual([mint, k.row(other.id).mint].sort())
    expect((await ask(detail, { slug })).status).toBe(200)
  })

  test('the AI starts nothing on it, and prizes that were won are paid', async () => {
    const me = wallet(), g = await k.game(daily), ref = k.games.gameRef(k.row(g.id))
    await k.trade(g.id, g.creator, 'buy', 40n * SOL); await k.syncGame(g.id); await k.claimGameFees(g.id)
    k.rounds.openRounds(g.id)
    k.played(g.id, me, 500)
    takeOff(k.row(g.id), 'A test.')
    scheduleBuilds()
    expect(k.all('SELECT id FROM jobs WHERE game_id = ?', g.id)).toEqual([])
    k.nextDay()
    await k.rounds.finishRounds(g.id)
    await k.treasury.payPending()
    expect(await k.chain().coinBalance(me, ref.mint)).toBeGreaterThan(0n)
    await k.walletFits(g.id)
    putOn(k.row(g.id))
    scheduleBuilds()
    const job = claimJob(k.all<{ id: string }>('SELECT id FROM jobs WHERE game_id = ?', g.id)[0]!.id)!
    expect(job).toMatchObject({ game_id: g.id, status: 'running' })
    // Taken off in the middle of a build: the work ends, its money is free again, and nothing is published.
    takeOff(k.row(g.id), 'A test.')
    expect(k.all('SELECT status FROM jobs WHERE game_id = ?', g.id)).toEqual([{ status: 'cancelled' }])
    expect(renewLease(job.id)).toBe(false)
    scheduleBuilds()
    expect(k.all('SELECT id FROM jobs WHERE game_id = ?', g.id)).toHaveLength(1)
    putOn(k.row(g.id))
    // The last bill of the job that was stopped may still come.
    k.pass(61_000)
    scheduleBuilds()
    expect(k.all('SELECT status, milestone FROM jobs WHERE game_id = ? ORDER BY created_at, rowid', g.id)).toEqual([{ status: 'cancelled', milestone: job.milestone }, { status: 'queued', milestone: job.milestone }])
  })

  test('its pictures are gone too, unless an honest coin uses the same one', async () => {
    const [bad, honest] = [await k.game(), await k.game()], file = `${'a1'.repeat(12)}.webp`, image = `/uploads/${file}`
    mkdirSync(path.join(k.DATA, 'uploads'), { recursive: true }); writeFileSync(path.join(k.DATA, 'uploads', file), 'x')
    k.run('UPDATE games SET logo = ? WHERE id IN (?, ?)', image, bad.id, honest.id)
    takeOff(k.row(bad.id), 'It took the picture of another coin.')
    expect([onlyOff(image), (await ask(uploads, { file })).status]).toEqual([false, 200])
    takeOff(k.row(honest.id), 'So did this one.')
    expect([onlyOff(image), (await ask(uploads, { file })).status]).toEqual([true, 404])
    // The game itself, also for somebody who kept the address of its files.
    await expect(servePlay(at, bad.id, 'v1', ['main.js'])).rejects.toMatchObject({ status: 404 })
    putOn(k.row(bad.id))
    expect((await servePlay(at, bad.id, 'v1', ['main.js'])).status).toBe(200)
  })
})

describe('on the admin page', () => {
  const press = (who: string | null, body: unknown) => ask(admin, {}, { who: who ?? undefined, body })
  test('only the owner can do it, with a reason, and the wallet signs to put it back', async () => {
    const g = await k.game(), { mint, name } = k.row(g.id), off = () => k.row(g.id).off_at !== null
    expect((await press(null, { game: mint, on: false, why: 'A fraud.' })).status).toBe(401)
    expect((await press(g.creator, { game: mint, on: false, why: 'A fraud.' })).status).toBe(403)
    expect((await press(owner, { game: mint, on: false })).status).toBe(400)
    expect((await press(owner, { game: wallet(), on: false, why: 'A fraud.' })).status).toBe(404)
    expect(off()).toBe(false)
    expect((await press(owner, { game: mint, on: false, why: 'A fraud.' })).status).toBe(200)
    expect((await press(owner, { game: mint, on: false, why: 'A fraud.' })).status).toBe(409)
    expect(off()).toBe(true)

    const { sign } = await (await press(owner, { game: mint, on: true })).json() as { sign: { message: string; nonce: string } }
    expect(sign.message).toContain(`Puts ${name} back on the site.`)
    expect(off()).toBe(true)
    expect((await press(owner, { game: mint, on: true, nonce: sign.nonce, signature: bs58.encode(new Uint8Array(64)) })).status).toBe(401)
    expect(off()).toBe(true)
    const again = await (await press(owner, { game: mint, on: true })).json() as { sign: { message: string; nonce: string } }
    expect((await press(owner, { game: mint, on: true, nonce: again.sign.nonce, signature: bs58.encode(nacl.sign.detached(new TextEncoder().encode(again.sign.message), pair.secretKey)) })).status).toBe(200)
    expect(off()).toBe(false)
  })
})
