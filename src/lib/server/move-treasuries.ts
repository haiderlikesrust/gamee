import { existsSync } from 'node:fs'
import type { Coin, Finder, Holdings } from './chain/find'
import { gameIdOf, seeds, treasuryAddresses } from './chain/keys'
import { reason, type Move, type Mover } from './chain/move'
import { addEvent, all, get, kvGet, run, tx } from './db'
import { dataPath } from './env'
import { logError } from './http'
import { compareBooks } from './reconcile'

// All treasuries from the wallets of TREASURY_SEED_OLD to those of TREASURY_SEED. What has to be done is read from the
// chain each time, so it can stop anywhere, and running it again does only what is left.

type Side = Holdings & { address: string }
export interface Task { coin: Coin; id: string; name: string; old: Side; now: Side; /** The new wallet earns the fees. */ moved: boolean; /** Nothing is left behind either, and the database names the new wallet. */ done: boolean }

export function bothSeeds(): [now: string, old: string] {
  const [now, old] = seeds()
  if (!now || !old) throw new Error('This needs two seeds in .env.local: TREASURY_SEED_OLD is the one that somebody else has seen, TREASURY_SEED a new one. docs/EMERGENCY.md has the steps.')
  if (now === old) throw new Error('TREASURY_SEED and TREASURY_SEED_OLD are the same. Put a new seed into TREASURY_SEED.')
  return [now, old]
}

/** Looking for treasuries must not make a new, empty database. */
const noDatabase = () => !existsSync(dataPath('ploot.db'))
const inDatabase = (coin: Coin) => (noDatabase() ? undefined : get<{ id: string; name: string; treasury: string }>('SELECT id, name, treasury FROM games WHERE mint = ?', coin.mint))

async function taskOf(f: Finder, coin: Coin): Promise<Task | null> {
  const [now, old] = await Promise.all((treasuryAddresses(coin.mint, bothSeeds())).map(async (address) => ({ address, ...(await f.holdings(coin, address)) }))) as [Side, Side]
  const row = inDatabase(coin)
  // Not one of ours: neither wallet earns, holds or ever was the treasury.
  if (![now, old].some((s) => s.weight > 0n || s.quote > 0n || s.coin > 0n || s.address === coin.creator || s.address === row?.treasury)) return null
  const moved = now.weight > old.weight
  return { coin, id: row?.id ?? gameIdOf(coin.mint), name: row?.name ?? coin.name ?? coin.mint, old, now, moved, done: moved && old.quote === 0n && old.coin === 0n && (!row || row.treasury === now.address) }
}

/** Most valuable first, because somebody else may be doing the same. */
export async function tasks(f: Finder): Promise<Task[]> {
  const out: Task[] = []
  const coins = await f.coins(), known = new Set(coins.map((c) => c.mint))
  // The chain leads only to coins that had a claim. The others can have money too, and the database knows them.
  const rows = noDatabase() ? [] : all<{ mint: string }>(`SELECT mint FROM games WHERE status = 'live' AND origin = 'launched' AND config IS NULL AND mint IS NOT NULL`)
  for (const { mint } of rows) if (!known.has(mint)) { const c = await f.coin(mint); if (c) coins.push(c) }
  for (const coin of coins) { const t = await taskOf(f, coin); if (t) out.push(t) }
  const worth = (t: Task) => t.old.quote + t.old.unclaimed
  return out.sort((a, b) => Number(a.done) - Number(b.done) || (worth(a) < worth(b) ? 1 : worth(a) > worth(b) ? -1 : Number(b.old.coin - a.old.coin)))
}

/** The worker claims fees with the old wallet's key while it runs. It says so in here every few seconds, never for minutes ahead: that was a clock that ran wrong. */
export const workerRuns = () => {
  const left = noDatabase() ? 0 : (kvGet<{ until: number }>('worker.lease')?.until ?? 0) - Date.now()
  return left > 0 && left < 2 * 60_000
}

export interface Outcome { task: Task; signatures: string[]; left: string | null; error: string | null }

export async function moveOne(f: Finder, mover: Mover, t: Task): Promise<Outcome> {
  const m: Move = { coin: t.coin, gameId: t.id, from: t.old.address, to: t.now.address }
  let out: Outcome = { task: t, signatures: [], left: null, error: null }
  try {
    out = { ...out, ...(await mover.move(m)) }
  } catch (e) {
    logError(`moving the treasury of ${t.name}`, e)
    out.error = reason(e)
  }
  // What the chain says counts, also when something failed on the way.
  const fresh = await f.coin(t.coin.mint).catch(() => null)
  const after = fresh ? await taskOf(f, fresh).catch(() => null) : null
  if (after) out.task = after
  const row = inDatabase(t.coin)
  if (!after?.moved || !row) return out
  try {
    // Once more what the old wallet has done until now, such as a player who paid it in the last moment. It says old in
    // the database until that is in the books, so a crash here is finished by the next run.
    run('UPDATE games SET treasury = ? WHERE id = ?', m.from, row.id)
    await compareBooks(row.id, true)
    tx(() => {
      // From now on its creator fees come through the fee sharing that was made on the way.
      run('UPDATE games SET treasury = ?, fee_road = ? WHERE id = ?', m.to, fresh!.road, row.id)
      out.task = { ...after, done: after.old.quote === 0n && after.old.coin === 0n }
      if (row.treasury === m.from) addEvent(t.id, 'info', 'treasury_moved', `Ploot moved the treasury of this game to a new wallet, ${m.to}. Everything in it went along, and it pays the same prizes as before.`)
    })
  } catch (e) {
    logError(`the books of ${t.name}`, e)
    out.task = { ...after, done: false }
    out.error ??= `The money has moved, but the books could not be compared: ${reason(e)}`
  }
  return out
}
