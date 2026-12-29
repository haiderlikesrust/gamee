import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import bs58 from 'bs58'
import sharp from 'sharp'
import nacl from 'tweetnacl'
import { hangCovers } from './demo-covers'
import { crowd, crowdTimes } from './demo-life/crowd'
import { DAY, HOUR, STORIES, type Build, type Story } from './demo-life/stories'
import type { DemoPool } from '../src/lib/server/chain/demo'

// Fills a demo database with a week or two of life, so that busy, quiet and empty pages
// can all be looked at: trades, runs, purchases, contests with winners, events, changes
// of the rules, builds and bugs. Everything goes through the functions the site itself
// uses. Only the clock is moved.
//
//   npm run demo:life                 needs the games of the demo library, once per database. npm run demo:games launches the missing ones
//   npm run demo:life -- --pictures   also takes a picture of every version, one browser at a time
//   npm run demo:life -- --covers     only gives the coins their painted pictures, also when they have lived already
//
// It also launches the site's own coin, with a placeholder name, and makes it the coin of the site, pinned and in gold.
// A database that has its life already but not that coin only gets the coin.
//
// It refuses to run with a real chain or a real AI.

const NOW = Date.now()
let clock = NOW
Date.now = () => Math.floor(clock)
// Prices of SOL and everything else on the internet stay out of it.
globalThis.fetch = () => Promise.reject(new Error('offline'))

const MINUTE = 60_000
const SOL = 1_000_000_000

/** The same numbers every time. */
let seed = 7
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (a: number, b: number) => a + random() * (b - a)
const pick = <T>(xs: T[]) => xs[Math.floor(random() * xs.length)]!

/** Players of the demo. Anybody can work out their keys, so they are good for nothing else. */
const PLAYERS = Array.from({ length: 40 }, (_, i) => bs58.encode(nacl.sign.keyPair.fromSeed(createHash('sha256').update(`ploot-demo-player-${i}`).digest()).publicKey))

/** The owner of the preview. Only for this script it is an admin, because nobody else may use the name of the site. */
const OWNER = bs58.encode(nacl.sign.keyPair.fromSeed(createHash('sha256').update('ploot-demo-owner').digest()).publicKey)
process.env.ADMIN_WALLETS = [process.env.ADMIN_WALLETS, OWNER].filter(Boolean).join(',')
// Nobody played these runs in a browser, so there is no tape to look at.
process.env.FAIR_PLAY = 'off'
const OWN = 'ploot'

async function main() {
  const { env } = await import('../src/lib/server/env')
  if (env().CHAIN_MODE !== 'demo' || env().AI_MODE !== 'demo') throw new Error('This only works with CHAIN_MODE=demo and AI_MODE=demo.')
  if (process.argv.includes('--covers')) return console.log(`${await hangCovers()} coins have their painted picture.`)
  const { addEvent, all, get, kvGet, kvSet, run, tx } = await import('../src/lib/server/db')
  const { chain } = await import('../src/lib/server/chain')
  const { demoPrice, demoSwap } = await import('../src/lib/server/chain/demo')
  const { SEEN_RULES } = await import('../src/lib/server/chain/pump-math')
  const { claimGameFees, syncGame } = await import('../src/lib/server/chain/sync')
  const { claimJob, createJob, failJob, milestoneName } = await import('../src/lib/server/ai/jobs')
  const { copySource, publish, removeDir, sourceDir, templateDir, versionDir } = await import('../src/lib/server/ai/versions')
  const { planEvent, updateEconomy, updateSettings } = await import('../src/lib/server/creator')
  const { economyOf, forgetBalance, gameBySlug, gameRef, liveManifest, solPriceUsd } = await import('../src/lib/server/lookup')
  const { recordSpend, usdMicros } = await import('../src/lib/server/ledger')
  const { pinCoin } = await import('../src/lib/server/platform')
  const { openPrizes } = await import('../src/lib/server/prizes-open')
  const { hourOf } = await import('../src/lib/server/traded')
  const { confirmLaunch, prepareLaunch, settleIntent } = await import('../src/lib/server/launch')
  const { endRun, reportBug, ruleInRun, startRun, startSession } = await import('../src/lib/server/play')
  const { finishRounds } = await import('../src/lib/server/rounds')
  const { preparePurchase, priceOf } = await import('../src/lib/server/shop')
  const { payPending, workPots } = await import('../src/lib/server/treasury')
  const { saveImage } = await import('../src/lib/server/uploads')
  const { blankEconomy } = await import('../src/lib/rules')
  const { BRAND, manifestSchema } = await import('../src/lib/types')

  const DONE = 'demo-life'
  const lived = !!kvGet(DONE)
  if (lived && gameBySlug(OWN)) throw new Error('This database already has a life of its own. Start again from a fresh copy.')
  const stories = lived ? STORIES.filter((s) => s.slug === OWN) : STORIES
  const missing = stories.filter((s) => s.slug !== OWN && !gameBySlug(s.slug)).map((s) => s.slug)
  if (missing.length) throw new Error(`These demo games are not in this database: ${missing.join(', ')}. Launch them first with npm run demo:games.`)

  // One price of SOL for the whole time, the one these coins were launched at.
  kvSet('sol-usd', { usd: solPriceUsd(gameBySlug(STORIES[0]!.slug)!) || 150, ts: NOW })

  // The site's own coin is launched like any other. The name and the ticker are placeholders.
  const mark = '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="0" fill="#17191f"/><g transform="translate(63 58) scale(6.2)"><path d="M34 4a23 23 0 0 0-23 23v27a7 7 0 0 0 14 0v-5.8A23 23 0 1 0 34 4z" fill="#ffcf4a"/><ellipse cx="31" cy="25.5" rx="7" ry="8.4" fill="#fff"/><circle cx="33.4" cy="26.1" r="4.5" fill="#2e2200"/><ellipse cx="47" cy="25.5" rx="7" ry="8.4" fill="#fff"/><circle cx="49.4" cy="26.1" r="4.5" fill="#2e2200"/></g></svg>'
  const own = await prepareLaunch({
    name: BRAND.name, symbol: 'PLOOT', logo: await saveImage(await sharp(Buffer.from(mark)).png().toBuffer(), { width: 512, height: 512 }), description: `The coin of ${BRAND.name} itself, with a game like every other coin here.`,
    prompt: 'Run and jump over gaps in the sky and collect coins', builder: 'claude', economy: blankEconomy(),
  }, OWNER, 0n)
  await confirmLaunch(own.gameId, `demo:${own.signable.kind === 'demo' ? own.signable.intent : ''}`)
  const row = (s: Story) => gameBySlug(s.slug)!
  pinCoin(gameBySlug(OWN)!, OWNER)
  const queue: { at: number; name: string; do: () => unknown }[] = []
  const at = (hoursAgo: number, name: string, fn: () => unknown) => queue.push({ at: NOW - hoursAgo * HOUR, name, do: fn })
  const later = (ms: number) => { clock += ms }

  /** The launch moves back, and everything the game has done so far moves with it. */
  function born(s: Story) {
    const g = row(s)
    // By whole minutes, because a candle begins on the minute.
    const by = Math.round((NOW - s.days * DAY - (g.launched_at ?? g.created_at)) / MINUTE) * MINUTE
    tx(() => {
      run('UPDATE games SET created_at = created_at + ?, launched_at = launched_at + ?, opened_day = NULL, opened_week = NULL, economy = ?, last_autofix_at = ? WHERE id = ?', by, by, JSON.stringify(blankEconomy()), NOW - 20 * MINUTE, g.id)
      run(`DELETE FROM rounds WHERE game_id = ? AND id NOT IN (SELECT round FROM rewards)`, g.id)
      for (const [table, columns] of Object.entries({ events: ['ts'], versions: ['created_at'], prices: ['ts'], sessions: ['started_at', 'last_seen'], runs: ['started_at', 'ended_at'], candles: ['ts'], candle_state: ['at', 'gap', 'looks_from'] })) {
        for (const c of columns) run(`UPDATE ${table} SET ${c} = ${c} + ? WHERE game_id = ?`, by, g.id)
      }
      run('UPDATE demo_trades SET at = at + ? WHERE mint = ?', by, g.mint)
      run('UPDATE fees_in SET at = at + ? WHERE game_id = ?', by, g.id)
      // What was traded in the launch itself moves to its hour.
      for (const t of all<{ hour: number; quote: string }>('SELECT hour, quote FROM traded WHERE game_id = ?', g.id)) {
        run('DELETE FROM traded WHERE game_id = ? AND hour = ?', g.id, t.hour)
        run('INSERT INTO traded(hour, game_id, quote) VALUES(?,?,?)', hourOf(t.hour + by), g.id, t.quote)
      }
      run('DELETE FROM site_hours')
      run('INSERT INTO site_hours(hour, quote) SELECT hour, CAST(SUM(CAST(quote AS INTEGER)) AS TEXT) FROM traded GROUP BY hour')
    })
  }

  // ---- Trades and money ----------------------------------------------------------

  async function trade(s: Story, who: string, side: 'buy' | 'sell', amount: bigint) {
    const g = row(s)
    const { signable } = await chain().prepareSwap(gameRef(g), who, side, amount, 5000)
    await chain().settle(signable.intent, `demo:${signable.intent}`)
    forgetBalance(who, g.mint)
    await syncGame(g.id)
  }

  function trades(s: Story, players: string[]) {
    if ('last' in s.trades) {
      const { last, size } = s.trades
      last.forEach((h, i) => at(h, 'trade', () => trade(s, players[i % players.length]!, 'buy', BigInt(Math.round(size * between(0.6, 1.3) * SOL)))))
      return
    }
    const { n, drift, size } = s.trades
    for (let i = 0; i < n; i++) {
      // Busier in its first hours and in waves after that, like real trading.
      const age = s.days * DAY * (i < n * 0.15 ? random() ** 3 * 0.2 : random())
      const wave = Math.sin((age / DAY) * 2.1) * 0.35
      at((s.days * DAY - age) / HOUR, 'trade', async () => {
        const g = row(s)
        const who = pick(players)
        const amount = Math.exp(between(-1.6, 1.1)) * size
        const held = await chain().coinBalance(who, g.mint!)
        if (random() < 0.5 + (drift + wave) / 2 || held < 1_000_000n) await trade(s, who, 'buy', BigInt(Math.round(amount * SOL)))
        else {
          const coins = BigInt(Math.round((amount / g.price_quote) * 1e6))
          await trade(s, who, 'sell', coins < held ? coins : (held * BigInt(Math.round(between(30, 90)))) / 100n)
        }
      })
    }
  }

  /** The strangers trade past the site, like most people do with a real coin. The next look finds them. */
  function strangers(s: Story) {
    const next = crowd(s.slug)
    const born = NOW - s.days * DAY
    for (const t of crowdTimes(s.slug, s.crowd ?? 0, born, NOW)) {
      at((NOW - t) / HOUR, 'crowd', () => {
        const { mint } = row(s)
        const pool = JSON.parse(get<{ state: string }>('SELECT state FROM demo_pools WHERE mint = ?', mint)!.state) as DemoPool
        const trade = next(clock, { price: demoPrice(pool), bonded: pool.amm !== null, quote: Number(pool.amm?.quote ?? pool.curve.vQuote) / SOL, filled: 1 - Number(pool.curve.realToken) / Number(SEEN_RULES.start.realToken) })
        if (trade) demoSwap(mint!, trade.owner, trade.side, trade.amount)
      })
    }
  }

  /** What the worker does all day. */
  async function chores(s: Story) {
    const g = row(s)
    await syncGame(g.id)
    await claimGameFees(g.id)
    await finishRounds(g.id)
    await workPots(g.id)
    await payPending()
    await syncGame(g.id)
  }

  // ---- Players -----------------------------------------------------------------------

  async function play(s: Story, who: string, skill: number) {
    const g = row(s)
    const { sessionId } = await startSession(g, who)
    const { runId } = await startRun(g, sessionId, who)
    const seconds = between(40, 420)
    const happens = economyOf(g).rules.filter((r) => r.on && ['moment', 'start', 'score', 'seconds'].includes(r.when.on))
    for (const r of happens) {
      if (random() > 0.45) continue
      later((seconds * 1000) / (happens.length + 2))
      await ruleInRun(g, sessionId, runId, r.id).catch(() => undefined)
    }
    later(seconds * 1000)
    const score = Math.round(s.pace * seconds * skill * between(0.5, 1.2))
    await endRun(g, sessionId, runId, { score, plain: score })
  }

  /** Somebody who can pay for it. */
  async function shop(s: Story, players: string[]) {
    const g = row(s)
    const { items } = economyOf(g)
    if (!items.length) return
    const item = pick(items)
    for (let tries = 0; tries < 12; tries++) {
      const who = pick(players)
      if ((await chain().coinBalance(who, g.mint!)) < BigInt(Math.ceil(priceOf(g, item) * 1.2)) * 1_000_000n) continue
      const { signable } = await preparePurchase(g, who, item.id)
      if (signable.kind === 'demo') await settleIntent(signable.intent, `demo:${signable.intent}`, who)
      return
    }
  }

  // ---- Builds ----------------------------------------------------------------------------

  /** The same game with a small change in its light. Good enough to see a history of versions. */
  function draftOf(s: Story, b: Build): string {
    const g = row(s)
    const dir = path.join(sourceDir(g.id), '..', '.demo-life')
    const old = liveManifest(g)!
    copySource(b.milestone === 'playable' ? templateDir(old.template) : sourceDir(g.id), dir)
    const file = path.join(dir, 'manifest.json')
    const now = JSON.parse(readFileSync(file, 'utf8')) as typeof old
    writeFileSync(file, JSON.stringify(manifestSchema.parse({ ...now, title: old.title, tagline: old.tagline, theme: { ...old.theme, ...b.theme } }), null, 2))
    return dir
  }

  async function build(s: Story, b: Build) {
    const g = row(s)
    const kind = b.milestone ? 'milestone' as const : b.request ? 'request' as const : 'autofix' as const
    const bugs = kind === 'autofix' ? get<{ ids: string | null }>(`SELECT json_group_array(id) ids FROM bugs WHERE game_id = ? AND status = 'open'`, g.id)?.ids ?? '[]' : '[]'
    const id = createJob({ gameId: g.id, kind, milestone: b.milestone, instructions: b.request ?? `{"bugs":${bugs}}`, budget: usdMicros(Math.max(b.cost * 1.3, 0.5)) })
    if (!id) throw new Error('This game already has a job')
    const job = claimJob(id)!
    if (kind === 'milestone') addEvent(g.id, 'info', 'funded', `"${milestoneName(job.milestone)}" is funded with $${(job.budget_usd / 1e6).toFixed(2)} and is next in line.`, id)
    if (kind === 'request') addEvent(g.id, 'info', 'request', `The creator asked for a change: ${b.request}`, id)
    if (kind === 'autofix') run(`UPDATE bugs SET status = 'fixing' WHERE game_id = ? AND status = 'open'`, g.id)
    addEvent(g.id, 'info', 'build_started', kind === 'milestone' ? `Started building: ${milestoneName(job.milestone)}.` : kind === 'request' ? "Started on the creator's request." : 'Started fixing a reported problem.', id)
    const pause = ((b.took ?? b.at) * HOUR * 0.9) / (b.steps.length + 1)
    for (const step of b.steps) {
      later(pause)
      addEvent(g.id, 'info', 'progress', step, id)
      recordSpend(g.id, id, `demo-life-${id}-${step.length}-${clock}`, b.cost / b.steps.length, 'demo')
    }
    if (b.took === undefined) return
    later(pause)
    if (b.failed) return failJob({ ...job, spent_usd: usdMicros(b.cost) }, b.failed, b.failed)
    const src = draftOf(s, b)
    const n = await publish({ gameId: g.id, src, jobId: id, notes: b.notes, trustedTemplate: true, onLive: () => {
      run(`UPDATE jobs SET status = 'passed', finished_at = ?, lease_until = NULL WHERE id = ?`, clock, id)
      if (b.milestone === 'playable') openPrizes(g.id, Date.now())
    } })
    removeDir(src)
    run(`UPDATE bugs SET status = 'fixed', fixed_in = ? WHERE game_id = ? AND status = 'fixing'`, n, g.id)
    addEvent(g.id, 'good', 'published', `Version ${n} is live. ${b.notes}`, id)
  }

  async function bug(s: Story, text: string, by: number) {
    const g = row(s)
    for (const who of PLAYERS.slice(0, by)) {
      const { sessionId } = await startSession(g, who)
      reportBug(g, sessionId, 'player', text)
    }
    // The regular check sees it too, so the AI may spend money on it.
  }

  // ---- The stories, told in the order in which things happened --------------------------

  for (const s of stories) {
    born(s)
    const players = PLAYERS.slice(0, Math.max(s.players, 1))
    const life = s.days * 24
    trades(s, players)
    strangers(s)
    for (let i = 0; i < s.runs; i++) at(Math.max(life * random() ** 1.3 * 0.97, 0.05), 'run', () => { const who = Math.floor(random() ** 1.6 * players.length); return play(s, players[who]!, 0.55 + ((who * 37) % 40) / 80) })
    for (const r of s.rulebook ?? []) at(r.at, 'rulebook', () => updateEconomy(row(s), row(s).creator, { ...economyOf(row(s)), ...r.economy }))
    for (const x of s.settings ?? []) at(x.at, 'settings', () => updateSettings(row(s), row(s).creator, x.set))
    for (const e of s.events ?? []) at(e.at, 'event', () => planEvent(row(s), row(s).creator, { ...e.event, startsAt: NOW - e.starts * HOUR, endsAt: NOW - e.starts * HOUR + e.hours * HOUR }))
    for (const b of s.builds ?? []) at(b.at, 'build', () => build(s, b))
    for (const b of s.bugs ?? []) at(b.at, 'bug', () => bug(s, b.text, b.by))
    for (let i = 0; i < (s.buyers ?? 0) * 2; i++) at(life * 0.6 * random(), 'purchase', () => shop(s, players))
    if (s.trades && !('last' in s.trades && !s.trades.last.length)) for (let h = life - 0.5; h > 0; h -= 2) at(h, 'chores', () => chores(s))
    // The real worker looks at every coin all the time. Once an hour is enough for the hours of the stats page to have no holes.
    for (let h = life - 0.2; h > 0; h--) at(h, 'look', () => syncGame(row(s).id))
    // A few minutes after midnight the rounds of the day before are settled.
    for (let day = Math.floor(NOW / DAY) * DAY; day > NOW - s.days * DAY; day -= DAY) at((NOW - day) / HOUR - 0.05, 'chores', () => chores(s))
  }

  const refused = new Map<string, number>()
  queue.sort((a, b) => a.at - b.at)
  const no = (name: string, e: unknown) => {
    // A player without enough coins, a job that is still going: the site said no, as it should.
    const why = `${name}: ${(e as Error).message}`
    refused.set(why, (refused.get(why) ?? 0) + 1)
  }
  for (let i = 0; i < queue.length; i++) {
    if (queue[i]!.name === 'crowd') {
      // Thousands of small ones: all that follow each other are written in one go.
      tx(() => {
        for (; queue[i]?.name === 'crowd'; i++) {
          clock = queue[i]!.at
          try { queue[i]!.do() } catch (e) { no('crowd', e) }
        }
      })
      i--
      continue
    }
    clock = queue[i]!.at
    try { await queue[i]!.do() } catch (e) { no(queue[i]!.name, e) }
  }
  clock = NOW
  for (const s of stories) await chores(s)
  kvSet(DONE, { at: NOW })
  console.log(`${queue.length} things happened in ${stories.length} ${stories.length === 1 ? 'game' : 'games'}.`)
  for (const [why, n] of refused) console.log(`  ${n} x ${why}`)
  console.log(`${await hangCovers()} coins have their painted picture.`)
  console.log(`The coin of the site itself is ${own.mint}.`)

  if (process.argv.includes('--pictures')) {
    const { pictureOf, paintCover } = await import('../src/lib/server/ai/cover')
    for (const s of stories) {
      const g = row(s)
      for (let n = 1; n <= g.version_n!; n++) {
        const png = await pictureOf(g, n, 0).catch((e: unknown) => void console.log(`${g.slug} version ${n}: ${(e as Error).message}`))
        if (png) writeFileSync(path.join(versionDir(g.id, n), 'screenshot.jpg'), await sharp(png).resize(1280, 720).jpeg({ quality: 82 }).toBuffer())
      }
      await paintCover(g.id)
      console.log(`${g.slug}: ${g.version_n} pictures`)
    }
  }
}

main().then(() => process.exit(0), (e: unknown) => { console.error((e as Error).message); process.exit(1) })
