import { addressesIn, earningOf, MOST, type Again, type Choice, type Counts, type Earning, type Found, type Limit, type Mark, type Sort } from '../explore'
import { closesAt } from '../limits'
import type { GameCard, TemplateId } from '../types'
import { all, get, type GameRow } from './db'
import { gameCard } from './games'
import { fail, logError } from './http'
import { cleanKey, economyOf, gameByAddress, gameById, looksLikeAddress, utcDay } from './lookup'
import { platformMint } from './platform'
import { DAY, MINUTE, SECOND } from './rate'

// Finding coins. A card needs a dozen small queries, so nobody can sort thousands of them by what can be earned with a
// query of its own. The server keeps the cards of all live coins in memory instead, and every list is made from those.
// Nothing here is written down: after a restart it is worked out again.

// ---- The cards ------------------------------------------------------------

/** With so few coins every card is worked out for every look. */
const FEW = 60
/** With more, a timer looks this often for coins where something happened. */
const EVERY = 5 * SECOND
/** What only time changes, like the players of the last 24 hours, is at most this old. */
const OLDEST = 5 * MINUTE
/** Everybody else has to wait while cards are worked out, so it stops for a moment after this long. */
const SLICE_MS = 20

interface Entry {
  card: GameCard
  earning: Earning | null
  /** The name and the ticker, as a search compares them. words: every word of the name after a space. joined: the name without spaces and signs. */
  name: string
  words: string
  joined: string
  ticker: string
  /** Changes with every trade, every new version and every new picture. */
  mark: string
  /** When a round starts or ends, or a rule that pays coins closes. */
  turn: number
}

interface Board {
  /** By the id of the game. The one that was worked out longest ago comes first. */
  entries: Map<string, Entry>
  /** Coins whose card is out of date. */
  waiting: Set<string>
  /** How far each table has been read. */
  read: Record<Source, number>
  /** For few coins: nothing was written since the last look. */
  key: string
  timer?: NodeJS.Timeout
}

/** Tables that only grow. A new row in one of them can change the card of its game. */
const SOURCES = ['ledger', 'events', 'runs', 'rounds'] as const
type Source = (typeof SOURCES)[number]

const holder = globalThis as unknown as { __plootBoard?: Board }
const board = (): Board => (holder.__plootBoard ??= { entries: new Map(), waiting: new Set(), read: { ledger: 0, events: 0, runs: 0, rounds: 0 }, key: '' })

/** So that Café and cafe are the same. */
const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
const SIGNS = /[^\p{L}\p{N}]+/gu

type Traded = Pick<GameRow, 'id' | 'market_cap_usd' | 'volume_usd' | 'quote_raised' | 'version_n' | 'graduated_at' | 'cover'>
const markOf = (r: Traded) => `${r.market_cap_usd} ${r.volume_usd} ${r.quote_raised} ${r.version_n} ${r.graduated_at} ${r.cover}`

function workOut(b: Board, id: string) {
  b.waiting.delete(id)
  // Taken out first, so that it goes to the end of the line.
  const old = b.entries.get(id)
  b.entries.delete(id)
  try {
    const row = gameById(id), now = Date.now()
    if (row?.status !== 'live' || row.off_at !== null || !row.mint) return
    const card = gameCard(row)
    const turn = get<{ at: number | null }>(
      `SELECT MIN(CASE WHEN starts_at > ?1 THEN starts_at ELSE ends_at END) at FROM rounds WHERE game_id = ?2 AND status IN ('waiting','running') AND ends_at > ?1`, now, id)?.at
    const closes = economyOf(row).rules.map((r) => closesAt(r.time, row.launched_at)).filter((at) => at > now)
    b.entries.set(id, { card, earning: earningOf(card), name: plain(row.name), words: ` ${plain(row.name).replace(SIGNS, ' ')}`, joined: plain(row.name).replace(SIGNS, ''), ticker: plain(row.symbol), mark: markOf(row), turn: Math.min(turn ?? Infinity, card.rulePay?.endsAt ?? Infinity, ...closes, utcDay(now) + DAY) })
  } catch (e) {
    // One damaged game must not take the list away from all others.
    logError(`card ${id}`, e)
    if (old) b.entries.set(id, old)
  }
}

/** Finds the coins whose card is out of date, and those whose turn it is anyway. */
function notice(b: Board, share: number) {
  const now = Date.now()
  for (const table of SOURCES) {
    const last = get<{ id: number | null }>(`SELECT MAX(rowid) id FROM ${table}`)?.id ?? 0
    if (last > b.read[table] && b.entries.size) for (const { id } of all<{ id: string }>(`SELECT DISTINCT game_id id FROM ${table} WHERE rowid > ?`, b.read[table])) if (b.entries.has(id)) b.waiting.add(id)
    b.read[table] = last
  }
  const live = all<Traded>(`SELECT id, market_cap_usd, volume_usd, quote_raised, version_n, graduated_at, cover FROM games WHERE status = 'live' AND off_at IS NULL`)
  for (const row of live) {
    const e = b.entries.get(row.id)
    if (!e || e.turn <= now || e.mark !== markOf(row)) b.waiting.add(row.id)
  }
  if (b.entries.size > live.length - b.waiting.size) {
    const ids = new Set(live.map((r) => r.id))
    for (const id of b.entries.keys()) if (!ids.has(id)) b.entries.delete(id)
  }
  let turn = Math.ceil(b.entries.size * share)
  for (const id of b.entries.keys()) { if (turn-- <= 0) break; b.waiting.add(id) }
}

function work(b: Board, ms: number) {
  const until = performance.now() + ms
  for (const id of b.waiting) { workOut(b, id); if (performance.now() > until) return }
}

/** Does what is waiting in small pieces, with room for everybody else in between. */
function goOn(b: Board) {
  if (b.waiting.size === 0) return
  work(b, SLICE_MS)
  setTimeout(() => goOn(b), SLICE_MS).unref()
}

/** The cards of all live coins. */
function look(): Entry[] {
  const b = board()
  if (b.entries.size <= FEW) {
    const key = [get<{ n: number }>('SELECT total_changes() n')!.n, get<{ data_version: number }>('PRAGMA data_version')!.data_version, Math.floor(Date.now() / SECOND), platformMint()].join()
    if (key !== b.key) { notice(b, 1); work(b, Infinity) }
    b.key = key
  }
  if (b.entries.size > FEW) {
    b.timer ??= setInterval(() => {
      const idle = b.waiting.size === 0
      try { notice(b, EVERY / OLDEST) } catch (e) { logError('explore', e) }
      if (idle) goOn(b)
    }, EVERY).unref()
  }
  return [...b.entries.values()]
}

/** Works everything out before the first visitor comes. With thousands of coins that takes some seconds. */
export function warmUp() {
  try { look() } catch (e) { logError('explore', e) }
}

/** What the timer does, all at once. */
export function catchUp() {
  const b = board()
  notice(b, EVERY / OLDEST)
  work(b, Infinity)
}

/** The cards of all live coins, in no order. */
export const liveCards = (): GameCard[] => look().map((e) => e.card)

// ---- Lists ----------------------------------------------------------------

/** What each order compares, the largest first. What is still equal is decided by the newer coin and then by the id. */
const ORDER: Record<Sort, (e: Entry) => number[]> = {
  played: ({ card }) => [card.players24h, card.volumeUsd],
  new: () => [],
  top: ({ card }) => [card.marketCapUsd],
  volume: ({ card }) => [card.volumeUsd],
  // Up or down.
  move: ({ card }) => [card.change24h === null ? -1 : Math.abs(card.change24h), card.volumeUsd],
  earn: ({ card, earning }) => [earning?.usd ?? -1, card.players24h],
  bond: ({ card }) => [card.graduated ? -1 : card.bondProgress],
}

type Placed = { id: string; keys: number[] }
/** The site's own coin comes before everybody in every order. */
const place = (e: Entry, sort: Sort) => {
  const keys = [...ORDER[sort](e), e.card.createdAt]
  return { id: e.card.id, keys: e.card.platform ? keys.map(() => Infinity) : keys, e }
}
function before(a: Placed, b: Placed): number {
  for (let i = 0; i < a.keys.length; i++) if (a.keys[i] !== b.keys[i]) return a.keys[i]! > b.keys[i]! ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

// The next page starts after the numbers that the last coin of this page had, and not after a count. Coins that come or go
// at the top in the meantime move nothing.
const bookmark = (p: Placed) => [...p.keys, p.id].join('~')
function openBookmark(text: string, sort: Sort): Placed {
  const parts = text.split('~'), id = parts.pop()!, keys = parts.map(Number)
  const size = { played: 3, new: 1, top: 2, volume: 2, move: 3, earn: 3, bond: 2 }[sort]
  if (keys.length !== size || parts.some((p) => p === '') || keys.some(Number.isNaN)) fail(400, 'invalid', 'This list cannot go on from there. Load the page again.')
  return { id, keys }
}

const MARK: Record<Mark, (e: Entry) => boolean> = {
  earn: (e) => e.earning !== null,
  event: (e) => e.card.prize?.event ?? false,
  building: (e) => e.card.milestone.state === 'building',
  bonded: (e) => e.card.graduated,
  unbonded: (e) => !e.card.graduated,
}
const limitOf = (m: Mark): Limit => (m === 'unbonded' ? 'bonded' : m)

/** The coin that an address in the text belongs to. Null: there is an address, but no coin here has it. Undefined: these are words. */
function coinIn(q: string): string | null | undefined {
  const found = addressesIn(q)
  // An address that a space or a line break has cut in two is only noticed when a coin has it, because long names look the same.
  const whole = cleanKey(q)
  for (const address of looksLikeAddress(whole) ? [whole, ...found] : found) {
    const mint = gameByAddress(address)?.mint
    if (mint) return mint
  }
  return found.length > 0 ? null : undefined
}

/** Name or ticker. With a dollar sign only the ticker. Several words can stand in any order, like in "Moss Market ($MOSS)", when each is the start of one. */
function named(q: string): (e: Entry) => boolean {
  const text = plain(q).replace(/\s+/g, ' ').trim()
  const ticker = text.replace(/^\$\s*/, '')
  if (ticker !== text && !ticker.includes(' ')) return (e) => e.ticker.includes(ticker)
  const words = text.split(SIGNS).filter(Boolean), joined = words.join('')
  return (e) => e.name.includes(text) || e.ticker.includes(text) || (joined !== '' && (e.joined.includes(joined) || words.every((w) => e.words.includes(` ${w}`) || e.ticker.startsWith(w))))
}

export interface GameQuery extends Partial<Omit<Choice, 'kind'>> { kind?: TemplateId | null; creator?: string; limit?: number; /** `next` of the page before. */ after?: string }

function pick({ q = '', kind, is = [], creator }: GameQuery) {
  const coin = coinIn(q)
  // An address only ever finds the coin it belongs to, and never one that has it in its name.
  const tests: [Limit, (e: Entry) => boolean][] = []
  if (coin !== undefined) tests.push(['q', (e) => e.card.mint === coin])
  else if (q.trim()) tests.push(['q', named(q)])
  if (kind) tests.push(['kind', (e) => e.card.template === kind])
  for (const m of is) tests.push([limitOf(m), MARK[m]])

  const counts: Counts = { all: 0, kinds: [], marks: { earn: 0, event: 0, building: 0, bonded: 0, unbonded: 0 }, without: Object.fromEntries(tests.map(([l]) => [l, 0])) }
  const kinds = new Map<TemplateId, number>()
  const found: Entry[] = []
  for (const e of look()) {
    if (creator && e.card.creator !== creator) continue
    counts.all++
    const template = e.card.template
    if (!kinds.has(template)) kinds.set(template, 0)
    let fails = 0, last: Limit | null = null
    for (const [limit, test] of tests) if (!test(e)) { last = limit; if (++fails > 1) break }
    if (fails > 1) continue
    if (fails === 0) {
      found.push(e)
      for (const l of Object.keys(counts.without) as Limit[]) counts.without[l]!++
    } else counts.without[last!]!++
    if (fails === 0 || last === 'kind') kinds.set(template, kinds.get(template)! + 1)
    for (const m of Object.keys(MARK) as Mark[]) if ((fails === 0 || last === limitOf(m)) && MARK[m](e)) counts.marks[m]++
  }
  counts.kinds = [...kinds].filter(([id]) => (id as string) !== 'none').map(([id, n]) => ({ id, n }))
  return { found, counts, address: coin }
}

const sorted = (found: Entry[], sort: Sort) => found.map((e) => place(e, sort)).sort(before)

/** One page of coins. The site's own coin is first, but only where it belongs: a search or a filter still leaves it out. */
export function findGames({ sort = 'played', after, limit = MOST, ...q }: GameQuery): Found {
  const { found, counts, address } = pick(q)
  let list = sorted(found, sort)
  if (after) { const from = openBookmark(after, sort); list = list.filter((p) => before(from, p) < 0) }
  const page = list.slice(0, limit)
  return { games: page.map((p) => p.e.card), total: found.length, next: list.length > page.length ? bookmark(page.at(-1)!) : null, counts, ...(address !== undefined && { address }), at: Date.now() }
}

/** The numbers of today for coins that are on a screen already, whether they still fit the choice or not. */
export function lookAgain(mints: string[], { sort = 'played', ...q }: GameQuery): Again {
  const wanted = new Set(mints)
  const { found, counts } = pick(q)
  return { games: look().filter((e) => wanted.has(e.card.mint)).map((e) => e.card), first: sorted(found, sort).slice(0, 12).map((p) => p.e.card.mint), total: found.length, counts }
}

/** The first coins of a list, for a place that shows only a few. */
export const listGames = ({ sort = 'new', ...q }: GameQuery = {}): GameCard[] => findGames({ sort, ...q }).games
