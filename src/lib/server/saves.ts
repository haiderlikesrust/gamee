import { existsSync, mkdirSync, statfsSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { saveProblem, type Saved } from '../saves'
import { dataPath } from './env'
import { fail, HttpError, logError } from './http'
import { DAY, HOUR, MINUTE, SECOND } from './rate'

// What a game keeps for a player: one short text for each wallet and game, see
// docs/SAVES.md. It has a file of its own, away from the money: thousands of players
// write here all the time, a full disk must not stop a payment over it, and nothing
// in it is worth a coin. A game that cannot read or write it plays on without.

const GB = 1024 ** 3
/** Tests make these smaller. */
export const SAVE_LIMITS = {
  /** Writes in a minute, for one wallet and for one address. */ wallet: 6, address: 1200,
  /** New saves in a day for one address. */ fresh: 1000,
  /** No new ones above this size of the file, or with less free on the disk. Those that are there go on. */ most: 20 * GB, free: 5 * GB,
  /** Untouched for this long, a save is deleted. */ days: 365,
}
/** What is left of a save after "Start over". Tabs that still know the old one live no longer than this. */
const GONE_DAYS = 3

const SCHEMA = `
CREATE TABLE IF NOT EXISTS saves(game_id TEXT NOT NULL, wallet TEXT NOT NULL, text TEXT NOT NULL, rev INTEGER NOT NULL, version_n INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(game_id, wallet));
CREATE INDEX IF NOT EXISTS saves_age ON saves(updated_at);
`
export const savesFile = () => dataPath('saves.db')

const holder = globalThis as unknown as { __plootSaves?: { db: DatabaseSync; counts: Map<string, { n: number; until: number }>; roomAt: number; full: boolean } }
function own() {
  if (holder.__plootSaves) return holder.__plootSaves
  const file = savesFile()
  mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  try {
    // NORMAL: a power cut can take the last seconds, and here that is fine.
    db.exec('PRAGMA busy_timeout = 4000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;')
    db.exec(SCHEMA)
  } catch (e) { db.close(); throw e }
  return (holder.__plootSaves = { db, counts: new Map(), roomAt: 0, full: false })
}
/** Whether anybody has saved anything on this site. Looking for it must not make the file. */
const begun = () => !!holder.__plootSaves || existsSync(savesFile())
/** For tests and programs that put the file somewhere else. */
export function closeSaves() { holder.__plootSaves?.db.close(); delete holder.__plootSaves }

const rowOf = (gameId: string, wallet: string) => own().db.prepare('SELECT text, rev FROM saves WHERE game_id = ? AND wallet = ?').get(gameId, wallet) as Saved | undefined

/** How many players have saved something in a newer version than this one. */
export function savedAfter(gameId: string, n: number): number {
  try { return begun() ? (own().db.prepare('SELECT COUNT(*) n FROM saves WHERE game_id = ? AND version_n > ?').get(gameId, n) as { n: number }).n : 0 } catch (e) { logError('saves', e); return 0 }
}

/** Null: this player has none. Undefined: nobody can tell right now, so the page must not write over it. */
export function savedFor(gameId: string, wallet: string): Saved | null | undefined {
  try {
    if (!begun()) return null
    const s = rowOf(gameId, wallet)
    return s ? { text: s.text, rev: s.rev } : null
  } catch (e) {
    logError('saves', e)
    return undefined
  }
}

// ---- Limits. Counted here and not in the database of the money, because a save every half minute is a lot of rows.

function spend(key: string, max: number, every: number, now: number, what: string) {
  const { counts } = own(), c = counts.get(key)
  if (counts.size > 20_000) for (const [k, x] of counts) if (x.until <= now) counts.delete(k)
  if (!c || c.until <= now || c.until > now + every) { counts.set(key, { n: 1, until: now + every }); return }
  if (++c.n <= max) return
  const seconds = Math.ceil((c.until - now) / SECOND)
  throw new HttpError(429, 'rate_limited', `${what} Your progress is written again in a moment.`, { 'Retry-After': String(seconds) })
}

/** Whether there is no room for one more. Asked at most once a minute. */
function isFull(now: number): boolean {
  const o = own()
  if (now - o.roomAt < MINUTE && now >= o.roomAt) return o.full
  const n = (name: string) => Number(Object.values(o.db.prepare(`PRAGMA ${name}`).get()!)[0])
  const { bavail, bsize } = statfsSync(path.dirname(savesFile()))
  o.full = (n('page_count') - n('freelist_count')) * n('page_size') >= SAVE_LIMITS.most || bavail * bsize < SAVE_LIMITS.free
  o.roomAt = now
  return o.full
}
/** Forgets what was counted. Only for tests. */
export function freshLimits() { own().counts.clear(); own().roomAt = 0 }

const FULL = 'There is no room for new saved progress right now. You can play on, and what is new in this game is not kept.'

/** Runs fn alone. The website and the worker both write here. */
function alone<T>(fn: () => T): T {
  const { db } = own()
  db.exec('BEGIN IMMEDIATE')
  try { const out = fn(); db.exec('COMMIT'); return out } catch (e) { if (db.isTransaction) db.exec('ROLLBACK'); throw e }
}

/**
 * Keeps a text and returns the number of this writing. rev: the one the page knows, 0 when there was none. The answer to
 * a write can get lost, so the same text twice is fine. Whoever knows an older one than ours has been overtaken by another tab.
 */
export function writeSave(o: { gameId: string; wallet: string; address: string; text: string; rev: number; version: number }, now = Date.now()): number {
  spend(`address ${o.address}`, SAVE_LIMITS.address, MINUTE, now, 'That is too much at once from one address.')
  spend(`wallet ${o.wallet}`, SAVE_LIMITS.wallet, MINUTE, now, 'That is too often.')
  const wrong = saveProblem(o.text)
  if (wrong === 'size') fail(413, 'too_large', 'This saved progress is too large. The limit is 32 KB.')
  if (wrong) fail(400, 'invalid', 'This is no saved progress.')
  // Ours never run ahead of the clock by much, so a higher one was made up.
  if (o.rev > now + DAY) fail(400, 'invalid', 'This number was never given out.')
  try {
    return alone(() => {
      const old = rowOf(o.gameId, o.wallet)
      if (old?.text === o.text) return old.rev
      if (old && old.rev > o.rev) fail(409, 'stale_save', 'This game is open somewhere else, and that one has saved something newer.')
      if (!old) {
        if (isFull(now)) fail(507, 'saves_full', FULL)
        spend(`fresh ${o.address}`, SAVE_LIMITS.fresh, DAY, now, 'That is too much new progress from one address today.')
      }
      const rev = Math.max(old?.rev ?? 0, o.rev, now - 1) + 1
      own().db.prepare(`INSERT INTO saves(game_id, wallet, text, rev, version_n, updated_at) VALUES(?1,?2,?3,?4,?5,?6)
        ON CONFLICT(game_id, wallet) DO UPDATE SET text = ?3, rev = ?4, version_n = ?5, updated_at = ?6`).run(o.gameId, o.wallet, o.text, rev, o.version, now)
      return rev
    })
  } catch (e) {
    // SQLITE_FULL
    if (((e as { errcode?: number }).errcode ?? 0) % 256 === 13) fail(507, 'saves_full', FULL)
    throw e
  }
}

/** The player starts over. The number stays behind for a while, so a tab that still has the old progress cannot bring it back. */
export function dropSave(gameId: string, wallet: string, address: string, now = Date.now()): void {
  spend(`address ${address}`, SAVE_LIMITS.address, MINUTE, now, 'That is too much at once from one address.')
  if (begun()) own().db.prepare(`UPDATE saves SET text = '', rev = MAX(rev + 1, ?3), updated_at = ?3 WHERE game_id = ?1 AND wallet = ?2 AND text <> ''`).run(gameId, wallet, now)
}

/** Everything of one wallet, in all games. Returns how many games that were. */
export const forgetWallet = (wallet: string): number => !begun() ? 0 : Number(own().db.prepare('DELETE FROM saves WHERE wallet = ?').run(wallet).changes)
/** Everything of one game, when it is gone itself. It never stops whoever clears up. */
export function forgetGame(gameId: string): void {
  try { if (begun()) own().db.prepare('DELETE FROM saves WHERE game_id = ?').run(gameId) } catch (e) { logError('saves', e) }
}

let tidiedAt = 0
/** Deletes what nobody has touched for a year, a little at a time. The worker calls it often, and it does something once an hour. */
export function tidySaves(now = Date.now(), force = false): number {
  if (!force && now - tidiedAt < HOUR && now >= tidiedAt) return 0
  tidiedAt = now
  if (!begun()) return 0
  const old = own().db.prepare(`DELETE FROM saves WHERE rowid IN (SELECT rowid FROM saves WHERE updated_at < ?1 OR (updated_at < ?2 AND text = '') LIMIT 500)`)
  let gone = 0
  for (let i = 0; i < 20; i++) { const n = Number(old.run(now - SAVE_LIMITS.days * DAY, now - GONE_DAYS * DAY).changes); gone += n; if (n < 500) break }
  return gone
}
