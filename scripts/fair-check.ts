import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { HostToGame } from '../src/lib/bridge'
import type { Contest } from '../src/lib/types'

// A contest from the first press to the payment, with real browsers, a real game and the real code of the worker, on a
// demo chain in a folder of its own. Says how long winners wait. No wallet, no network, and nothing of this site is touched.
//   npx tsx scripts/fair-check.ts                    three players of the runner
//   npx tsx scripts/fair-check.ts racer 5            this game, five players
//   npx tsx scripts/fair-check.ts runner 3 cheat     the first one sends a made-up score
//   npx tsx scripts/fair-check.ts runner 3 hang      the code of the game never comes back on our side
//   npx tsx scripts/fair-check.ts runner 3 memory    or takes 5 GB of memory. More would only trouble whoever tries this
// SECONDS=60 for longer runs, LATE=1 when the tapes only come after the end.

// A short contest with fewer than three players pays nothing.
const [template = 'runner', wish = '3', trick = ''] = process.argv.slice(2), players = Math.max(3, Number(wish) || 3), seconds = Number(process.env.SECONDS ?? 20)
const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-fair-'))
Object.assign(process.env, { DATA_DIR: DATA, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3101', OPS_HAIRCUT_BPS: '1000', FAIR_PLAY: 'on' })
globalThis.fetch = async () => { throw new Error('offline') }

const { db, get, all, run } = await import('../src/lib/server/db')
const { chain } = await import('../src/lib/server/chain')
const { claimGameFees, syncGame } = await import('../src/lib/server/chain/sync')
const { demoEarned } = await import('../src/lib/server/chain/demo')
const { gameById, gameRef, economyOf } = await import('../src/lib/server/games')
const { publishTemplate, versionDir } = await import('../src/lib/server/ai/versions')
const { finishRounds, openRounds } = await import('../src/lib/server/rounds')
const { payPending } = await import('../src/lib/server/treasury')
const { checkTapes } = await import('../src/lib/server/fair/check')
const { filmVisit } = await import('../src/lib/server/fair/film')
const { proved } = await import('../src/lib/server/fair/proofs')
const { fairSince } = await import('../src/lib/server/fair/seeds')
const { askTape, takeTape } = await import('../src/lib/server/fair/tapes')
const { fairView } = await import('../src/lib/server/fair/view')
const { endRun, sealRun, seedFor, startRun, startSession } = await import('../src/lib/server/play')
const { BRIDGE_VERSION, gamePlayer } = await import('../src/lib/bridge')
const { newVisit } = await import('../src/lib/fair-wire')
const { blankEconomy } = await import('../src/lib/rules')
const { default: nacl } = await import('tweetnacl')
const { default: bs58 } = await import('bs58')

const wallet = () => bs58.encode(nacl.sign.keyPair().publicKey), SOL = 1_000_000_000n, pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
const since = performance.now(), log = (s: string) => console.log(`${((performance.now() - since) / 1000).toFixed(1).padStart(6)}  ${s}`)

/** What a stranger's game could do to our machine. It plays like before until it is played again. */
const TRICKS: Record<string, string> = {
  hang: `if (location.search.includes('again') || location.hash.includes('again')) for (;;) {}`,
  memory: `if (location.search.includes('again') || location.hash.includes('again')) { const all = []; for (;;) if (all.length < 20) { const b = new Uint8Array(1 << 28); b.fill(1); all.push(b) } }`,
}

try {
  fairSince()
  const contest: Contest = { id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, measure: 'best', boosts: false, winners: Math.min(5, players), split: 'ladder', minHold: 0, minScore: 0, sitOut: 0 }
  const base = blankEconomy(), economy = { ...base, treasury: { ...base.treasury, fees: { prizes: 100, events: 0, build: 0, burn: 0 }, contests: [contest] } }
  const creator = wallet(), id = 'check'
  const p = await chain().prepareLaunch({ gameId: id, creator, name: 'Check', symbol: 'CHECK', metadataUri: 'http://localhost:3101/m/', firstBuy: 0n })
  await chain().settle(p.signable.intent, `demo:${p.signable.intent}`)
  run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, target_usd, created_at, launched_at)
       VALUES(?,?,'live','',?,'claude','Check','CHECK','','',?,?,?,?,?,100000000,?,?)`, id, 'check', template, JSON.stringify(economy), creator, p.treasury, p.mint, p.pool, Date.now(), Date.now())
  await publishTemplate(gameById(id)!)
  const row = () => gameById(id)!, who = Array.from({ length: players }, wallet)
  for (const w of who) {
    const { signable } = await chain().prepareSwap(gameRef(row()), w, 'buy', 5n * SOL, 5000)
    await chain().settle(signable.intent, `demo:${signable.intent}`)
  }
  // As if its first own version were out, and others had traded before: that is when a treasury fills up.
  run('UPDATE games SET prizes_at = ? WHERE id = ?', Date.now(), id)
  demoEarned(p.mint, 500_000_000n)
  await syncGame(id); await claimGameFees(id)
  openRounds(id)
  const dir = versionDir(id, row().version_n!)

  const send = async (w: string, session: string, visit: string, kept: Uint8Array[]) => {
    let ask = askTape(row(), w, session, visit).tape, n = 0
    for (const [i, bytes] of kept.entries()) {
      if (!ask || i + 1 > ask.upTo || ask.have.includes(i + 1)) continue
      ask = (await takeTape(row(), w, { session, visit, nth: i + 1 }, new Request('http://localhost/', { method: 'PUT', body: Buffer.from(bytes) }))).tape
      n += bytes.length
    }
    return n
  }
  const late: (() => Promise<unknown>)[] = []
  const play = async (w: string, n: number) => {
    const s = await startSession(row(), w), visit = newVisit(), e = economyOf(row()), setup = { ...s.settings, minutes: seconds / 60 }
    let runId = ''; const ids: string[] = []
    const film = await filmVisit(id, dir, {
      seconds, runs: 1 + (n % 2), n, setup,
      host: {
        init: { t: 'init', v: BRIDGE_VERSION, symbol: 'CHECK', player: gamePlayer(s.player), items: e.items, tiers: e.tiers, muted: true, practice: false, spots: [], rules: [] } satisfies HostToGame,
        seed: (nth) => seedFor(row(), s.sessionId, w, { visit, nth }).seed!,
        seal: (_, seed, seal) => sealRun(row(), s.sessionId, { seed, ...seal }).luck,
        start: async (nth, seed) => { runId = (await startRun(row(), s.sessionId, w, { visit, nth, seed })).runId; ids.push(runId)
          // Shorter than a creator can choose, for games that only end by the clock.
          run('UPDATE fair_visits SET setup = ? WHERE id = ?', JSON.stringify(setup), visit)
        },
        end: async (nth, m) => {
          const r = await endRun(row(), s.sessionId, runId, { score: trick === 'cheat' && n === 0 ? m.score + 5 : m.score, plain: trick === 'cheat' && n === 0 ? m.score + 5 : m.plain, played: m.played })
          const p = proved(runId)
          log(`player ${n + 1}, run ${nth}: ${m.score} points, ${r.accepted ? `place ${r.rank}` : r.reason}, ${r.tape ? 'tape wanted' : 'no tape wanted'}, ${p?.ok ? 'played in real time' : p?.why}`)
        },
      },
    })
    if (!film) return log(`player ${n + 1}: no run came to an end`)
    // The seals against the tape itself, as the check of a tape does it.
    film.told.runs.forEach((r, i) => { const p = proved(ids[i]!, { run: r, raw: film.tape }); if (!p?.ok || p.slept) { log(`player ${n + 1}, run ${i + 1}: ${p?.why ?? 'its connection was gone'}`); process.exitCode = 1 } })
    const go = async () => log(`player ${n + 1}: ${((await send(w, s.sessionId, visit, film.pieces)) / 1024).toFixed(1)} KB sent for ${Math.round(film.told.runs.at(-1)!.end / 1000)} seconds`)
    if (process.env.LATE) late.push(go); else await go()
  }
  // Two at a time, because that is how many browsers there are for this.
  for (let i = 0; i < who.length; i += 2) await Promise.all(who.slice(i, i + 2).map((w, j) => play(w, i + j)))

  if (TRICKS[trick]) writeFileSync(path.join(dir, 'main.js'), TRICKS[trick]!)
  // The round ends now. Nobody has to wait ten minutes for that.
  const end = Date.now() + 200
  run(`UPDATE rounds SET ends_at = ? WHERE game_id = ? AND status = 'running'`, end, id)
  log('the round is over')
  if (process.env.LATE) setTimeout(() => void Promise.all(late.map((f) => f())), 1500)

  // The three loops of the worker, as fast as they go there.
  let on = true
  const loop = async (every: number, fn: () => Promise<unknown>) => { while (on) { try { const s = await fn(); if (typeof s === 'string') log(s) } catch (e) { log(`error: ${(e as Error).message.split('\n')[0]}`) } await pause(every) } }
  const loops = [loop(2000, () => finishRounds(id)), loop(1000, payPending), loop(1000, () => checkTapes())]
  const known = new Map<string, string>()
  for (const until = Date.now() + 240_000; Date.now() < until; await pause(100)) {
    const now = all<{ id: string; wallet: string; rank: number; status: string; state: string | null }>(`SELECT r.id, r.wallet, r.rank, r.status, p.state FROM rewards r LEFT JOIN fair_prizes p ON p.reward_id = r.id WHERE r.game_id = ? ORDER BY r.rank`, id)
    for (const r of now) {
      const is = r.status === 'paid' ? 'paid' : r.status === 'back' ? 'went back to the pot' : 'pending'
      if (known.get(r.id) !== is && is !== 'pending') log(`place ${r.rank}, player ${who.indexOf(r.wallet) + 1}: ${is} ${((Date.now() - end) / 1000).toFixed(1)} s after the end`)
      known.set(r.id, is)
    }
    if (known.size && [...known.values()].every((v) => v !== 'pending')) break
    // Settled without a winner: no run came out the same, or fewer than three had points.
    if (!known.size && Date.now() > end + 15_000 && !get(`SELECT 1 FROM rounds WHERE game_id = ? AND ends_at <= ? AND status <> 'done'`, id, end)) {
      log(`nobody was paid, ${((Date.now() - end) / 1000).toFixed(0)} s after the end`)
      if (!TRICKS[trick]) process.exitCode = 1
      break
    }
  }
  on = false
  await Promise.all(loops)
  for (const h of fairView().doubts) log(`no place for player ${who.indexOf(h.wallet) + 1}: ${h.score} points, ours ${h.ours}. ${h.reasons.join(' ')}`)
  const odd = get<{ n: number }>(`SELECT COUNT(*) n FROM fair_runs WHERE again <> 'same'`)!.n
  log(`${get<{ n: number }>(`SELECT COUNT(*) n FROM fair_runs WHERE again = 'same'`)!.n} runs came out the same, ${odd} did not`)
  if (!trick && odd) process.exitCode = 1
} finally {
  db().close()
  rmSync(DATA, { recursive: true, force: true, maxRetries: 5 })
}
process.exit()
