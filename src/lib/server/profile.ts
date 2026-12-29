import { createHash } from 'node:crypto'
import { readLine } from '../chat'
import { USD } from '../types'
import { HANDLE, NAME_MOST, SHOWS_FIRST, type BestMoment, type EarnedGame, type MyProfile, type PlayedGame, type PlayerPage, type ProfileSet, type ProfileShows } from '../profile'
import { all, get, run, tx, type GameRow } from './db'
import { fail } from './http'
import { COIN_UNIT, coinValueMicros, liveManifest, utcDay } from './lookup'
import { coverOf } from './games'
import { DAY, MINUTE } from './rate'
import { soundsLikeUs, textProblem } from './wording'

// The page of a player. Only reads what the server has decided, and writes nothing but the table profiles.
//
// What is counted: runs that were accepted, of coin games that are on the site. A session with room 2 is a private lobby,
// where nothing counts, and the free try pages never write a run at all. A run that fell out of the check for fair play has
// no place on any board and none here. Times are given as whole days, because the exact second of a run stands next to a
// wallet on the board of the game.

interface Row { wallet: string; handle: string; name: string; face: number; open: number; found: number; shows: string; off_at: number | null; off_why: string | null; made_at: number; named_at: number }

const MOMENTS = 6
const rowOf = (wallet: string) => get<Row>('SELECT * FROM profiles WHERE wallet = ?', wallet)
const showsOf = (row: Row): ProfileShows => ({ ...SHOWS_FIRST, ...JSON.parse(row.shows) as Partial<ProfileShows> })
const setOf = (row: Row): ProfileSet => ({ handle: row.handle, name: row.name, face: row.face, open: row.open === 1, found: row.found === 1, shows: showsOf(row) })

// ---- What a wallet has done ---------------------------------------------------

const ofGame = (row: GameRow) => ({ slug: row.slug, mint: row.mint!, name: row.name, symbol: row.symbol, logo: row.logo, cover: coverOf(row) })
const COUNTS = `r.accepted = 1 AND r.ended_at IS NOT NULL AND s.room <> 2 AND f.out IS NULL`
const RUNS = `FROM runs r JOIN sessions s ON s.id = r.session_id LEFT JOIN fair_runs f ON f.run_id = r.id WHERE r.game_id = ? AND r.wallet = ? AND ${COUNTS}`
/** What the server wrote down about each match when it was over, see settle() in matches.ts. */
const WON = `FROM runs r JOIN sessions s ON s.id = r.session_id LEFT JOIN fair_runs f ON f.run_id = r.id JOIN seats q ON q.run_id = r.id JOIN matches m ON m.id = q.match_id
  WHERE r.game_id = ? AND r.wallet = ? AND ${COUNTS} AND m.met = 'open' AND m.ended_at IS NOT NULL AND json_extract(m.worth, '$."' || r.id || '".after.won') = 1`

type Facts = Pick<PlayerPage, 'wins' | 'games' | 'moments'> & { earned: NonNullable<PlayerPage['earned']>; made: NonNullable<PlayerPage['made']>; first: number | null }

function factsOf(wallet: string): Facts {
  // One look into an index per game, in this order.
  const rows = all<GameRow>(`SELECT g.* FROM games g WHERE g.status = 'live' AND g.off_at IS NULL AND g.mint IS NOT NULL AND (
    EXISTS (SELECT 1 FROM runs r WHERE r.game_id = g.id AND r.wallet = ?1) OR EXISTS (SELECT 1 FROM rewards w WHERE w.game_id = g.id AND w.wallet = ?1) OR EXISTS (SELECT 1 FROM gifts b WHERE b.game_id = g.id AND b.wallet = ?1))`, wallet)
  const games: PlayedGame[] = [], earned: EarnedGame[] = [], wins = { rounds: 0, matches: 0 }
  const moments: Record<BestMoment['kind'], BestMoment[]> = { first: [], match: [], score: [], badge: [] }
  let first: number | null = null, micros = 0
  for (const row of rows) {
    const game = ofGame(row), here = [row.id, wallet] as const
    const add = (kind: BestMoment['kind'], at: number, text: string) => void moments[kind].push({ at: utcDay(at), game, kind, text })

    const played = get<{ n: number; first: number | null; last: number | null }>(`SELECT COUNT(*) n, MIN(r.ended_at) first, MAX(r.ended_at) last ${RUNS}`, ...here)!
    if (played.n > 0) {
      const best = get<{ score: number; at: number }>(`SELECT r.score, r.ended_at at ${RUNS} AND r.score IS NOT NULL ORDER BY r.score DESC, r.ended_at LIMIT 1`, ...here)
      const scoreLabel = liveManifest(row)?.scoring.label ?? 'Points'
      games.push({ game, runs: played.n, best: best?.score ?? 0, scoreLabel, lastAt: utcDay(played.last!) })
      if (best && best.score > 0) add('score', best.at, `Best run so far, with a score of ${best.score.toLocaleString('en-US')}`)
      first = Math.min(first ?? Infinity, played.first!)
    }

    // Rank 0 are coins from rules, which nobody won. The prize of a match is counted as a match. Without a round it is a day from before there were rounds.
    const places = `FROM rewards w LEFT JOIN rounds d ON d.id = w.round WHERE w.game_id = ? AND w.wallet = ? AND w.rank = 1 AND w.status <> 'back' AND (d.id IS NULL OR d.kind IN ('contest','event'))`
    wins.rounds += get<{ n: number }>(`SELECT COUNT(*) n ${places}`, ...here)!.n
    for (const w of all<{ rules: string | null; at: number }>(`SELECT d.rules, COALESCE(d.settled_at, w.created_at) at ${places} ORDER BY at DESC LIMIT ${MOMENTS}`, ...here)) add('first', w.at, `First place in “${(w.rules ? (JSON.parse(w.rules) as { name?: string }).name : undefined) ?? 'Best of the day'}”`)

    wins.matches += get<{ n: number }>(`SELECT COUNT(DISTINCT m.id) n ${WON}`, ...here)!.n
    for (const m of all<{ at: number; people: number }>(`SELECT m.ended_at at, (SELECT COUNT(*) FROM seats o WHERE o.match_id = m.id) people ${WON} ORDER BY m.ended_at DESC LIMIT ${MOMENTS}`, ...here)) add('match', m.at, `Won a match of ${m.people} players`)

    for (const b of all<{ what: string; at: number }>(`SELECT what, MIN(created_at) at FROM gifts WHERE game_id = ? AND wallet = ? AND kind = 'badge' GROUP BY what ORDER BY at DESC LIMIT ${MOMENTS}`, ...here)) add('badge', b.at, `Got the badge “${b.what}”`)

    // The same sum as on the page of what somebody has earned, see earnedBy() in earn.ts.
    const paid = all<{ coin: string }>(`SELECT coin FROM rewards WHERE game_id = ? AND wallet = ? AND status = 'paid'`, ...here).reduce((n, w) => n + BigInt(w.coin), 0n)
    if (paid > 0n) {
      const worth = coinValueMicros(row, paid)
      micros += worth
      earned.push({ game, coins: Number(paid / COIN_UNIT), usd: worth / USD })
    }
  }
  const newest = (a: BestMoment, b: BestMoment) => b.at - a.at
  const piles = [moments.first, moments.match, moments.score, moments.badge].map((p) => p.sort(newest)), picked: BestMoment[] = []
  // One of each kind in turn, so a day full of matches does not push a first place off the page.
  for (let i = 0; i < MOMENTS; i++) for (const p of piles) if (p[i] && picked.length < MOMENTS) picked.push(p[i]!)
  return {
    wins, games: games.sort((a, b) => b.lastAt - a.lastAt || b.runs - a.runs), moments: picked.sort(newest),
    earned: { usd: micros / USD, games: earned.sort((a, b) => b.usd - a.usd || b.coins - a.coins) },
    made: all<GameRow>(`SELECT * FROM games WHERE creator = ? AND status = 'live' AND off_at IS NULL AND mint IS NOT NULL AND origin = 'launched' ORDER BY launched_at DESC LIMIT 24`, wallet).map(ofGame),
    first,
  }
}

const holder = globalThis as unknown as { __plootFacts?: Map<string, { at: number; facts: Facts }> }
/** What a wallet has done, for half a minute. Whether anybody may see it is asked every time. */
const kept = (holder.__plootFacts ??= new Map())
function facts(wallet: string): Facts {
  const had = kept.get(wallet), now = Date.now()
  if (had && had.at <= now && now - had.at < MINUTE / 2) return had.facts
  const fresh = factsOf(wallet)
  if (kept.size > 500) kept.clear()
  kept.set(wallet, { at: now, facts: fresh })
  return fresh
}

function pageOf(row: Row, { earned, made, first, ...rest }: Facts): PlayerPage {
  const shows = showsOf(row)
  return {
    handle: row.handle, name: row.name, face: row.face, since: utcDay(Math.min(first ?? Infinity, row.made_at)), ...rest,
    ...(shows.earned ? { earned } : {}), ...(shows.made && made.length ? { made } : {}),
  }
}

// ---- Who may see it ------------------------------------------------------------

/** Null for a name nobody has, for a page that is closed and for one that was taken off. All three look the same. */
export function playerPage(handle: string): { page: PlayerPage; found: boolean } | null {
  const key = handle.toLowerCase()
  if (!HANDLE.test(key)) return null
  const row = get<Row>('SELECT * FROM profiles WHERE handle = ? AND open = 1 AND off_at IS NULL', key)
  return row ? { page: pageOf(row, facts(row.wallet)), found: row.found === 1 } : null
}

export function myProfile(wallet: string): MyProfile {
  const row = rowOf(wallet)
  // A row without a real address is what stays of a page that was closed by us and then deleted.
  const set = row && HANDLE.test(row.handle) ? setOf(row) : null
  if (!row || (!set && row.off_at === null)) return { set: null, page: null, off: null }
  if (row.off_at !== null) return { set, page: null, off: row.off_why ?? 'The owner of this site has closed it.' }
  return { set, page: pageOf(row, factsOf(wallet)), off: null }
}

// ---- What its owner writes -------------------------------------------------------

/** Words that would look like a page of ours. */
const OURS = new Set(['me', 'you', 'player', 'players', 'profile', 'settings', 'support', 'help', 'team', 'staff', 'mod', 'mods', 'root', 'system', 'owner', 'security', 'wallet', 'null', 'undefined', 'anonymous', 'nobody', 'everyone'])
const US = 'Players could think that you are from Ploot. Pick another one.'
const NOT_SENT = { empty: 'It needs at least one letter or number.', long: `Use ${NAME_MOST} characters at most.`, wallet: 'It sounds like a message about a wallet. Pick another one.', address: 'Leave out addresses of coins and wallets.', link: 'Leave out web addresses, phone numbers and names on other sites.', words: 'It looks like the secret words of a wallet. Never type them anywhere.' } as const
const stars = (text: string) => text.split('*').length

/** A name the way everybody may read it. The same reader as for the chat, and the checks for names that players could take for ours. */
function readName(raw: string): string {
  const read = readLine(raw)
  if ('no' in read) fail(400, 'bad_name', `This name does not work. ${(NOT_SENT as Record<string, string>)[read.no] ?? 'Pick another one.'}`)
  const { text } = read
  // Pages show it as plain text anyway. But a name goes to places that others have written.
  if (/<\/?[a-z!]|&#?\w+;|\$\{|javascript:/i.test(text)) fail(400, 'bad_name', 'This name does not work. Leave out pieces of code.')
  if (!/[\p{L}\p{N}]/u.test(text)) fail(400, 'bad_name', `This name does not work. ${NOT_SENT.empty}`)
  if ([...text].length > NAME_MOST) fail(400, 'bad_name', `This name does not work. ${NOT_SENT.long}`)
  const problem = stars(text) > stars(raw) ? 'Pick another one.' : soundsLikeUs(text) || OURS.has(text.toLowerCase()) ? US : textProblem(text)
  if (problem) fail(400, 'bad_name', `This name does not work. ${problem}`)
  return text
}
function checkHandle(handle: string): void {
  if (!HANDLE.test(handle)) fail(400, 'bad_handle', 'Use 3 to 20 small letters, numbers or underscores.')
  if (!/[a-z0-9]/.test(handle) || OURS.has(handle.replaceAll('_', ''))) fail(400, 'bad_handle', 'This address does not work. Pick another one.')
  for (const text of [handle.replaceAll('_', ' ').trim(), handle.replaceAll('_', '')]) {
    const read = readLine(text)
    if ('no' in read || read.text !== text.replace(/ {2,}/g, ' ') || soundsLikeUs(text) || textProblem(text)) fail(400, 'bad_handle', 'This address does not work. Pick another one.')
  }
}

const closed = () => fail(403, 'page_closed', 'The owner of this site has closed your page, so it cannot be changed.')

export function saveProfile(wallet: string, set: ProfileSet): MyProfile {
  if (rowOf(wallet)?.off_at != null) closed()
  const name = readName(set.name)
  checkHandle(set.handle)
  tx(() => {
    const now = Date.now(), was = rowOf(wallet)
    if (was?.off_at != null) closed()
    const moved = was !== undefined && was.handle !== set.handle
    // Otherwise somebody could sit on one good address after the other, or leave links behind that a stranger takes over.
    if (moved && now - was.named_at < DAY && now >= was.named_at && now - was.made_at > DAY / 24) fail(409, 'handle_soon', 'You can change the address of your page once a day.')
    if (get('SELECT 1 FROM profiles WHERE handle = ? AND wallet <> ?', set.handle, wallet)) fail(409, 'handle_taken', 'This address is taken. Pick another one.')
    // A closed page is in no search engine, and it has to be asked for again when it opens.
    run(`INSERT INTO profiles(wallet, handle, name, face, open, found, shows, made_at, changed_at, named_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?8,?8)
      ON CONFLICT(wallet) DO UPDATE SET handle = ?2, name = ?3, face = ?4, open = ?5, found = ?6, shows = ?7, changed_at = ?8, named_at = CASE WHEN handle = ?2 THEN named_at ELSE ?8 END`,
      wallet, set.handle, name, set.face, set.open ? 1 : 0, set.open && set.found ? 1 : 0, JSON.stringify({ earned: set.shows.earned, made: set.shows.made }), now)
  })
  return myProfile(wallet)
}

/**
 * Everything we keep for the page is gone. Scores and payments stay, because they belong to the games. Of a page that the
 * owner of the site has closed only that stays, without its name, or it would be open again a minute later.
 */
export function deleteProfile(wallet: string): MyProfile {
  tx(() => {
    run('DELETE FROM profiles WHERE wallet = ? AND off_at IS NULL', wallet)
    run(`UPDATE profiles SET handle = ?, name = '', face = 0, open = 0, found = 0, shows = '{}', changed_at = ? WHERE wallet = ?`, `gone-${createHash('sha256').update(wallet).digest('hex').slice(0, 24)}`, Date.now(), wallet)
  })
  kept.delete(wallet)
  return myProfile(wallet)
}

// ---- The owner of the site -------------------------------------------------------

/** Closes a page that breaks the law or hurts somebody, or opens the way for it again. Used by scripts/off.ts. False: there is none, or nothing changed. */
export const closePage = (handle: string, why: string): boolean => run('UPDATE profiles SET open = 0, found = 0, off_at = ?, off_why = ? WHERE handle = ? AND off_at IS NULL', Date.now(), why, handle.toLowerCase()).changes === 1
export const freePage = (handle: string): boolean => run('UPDATE profiles SET off_at = NULL, off_why = NULL WHERE handle = ? AND off_at IS NOT NULL', handle.toLowerCase()).changes === 1
