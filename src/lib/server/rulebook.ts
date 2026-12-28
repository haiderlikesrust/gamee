import { gameRule, type GameRule } from '../bridge'
import { KEPT_A_DAY, limitWindow, ruleOpenAt } from '../limits'
import type { Counts } from '../rooms'
import { COIN_RULES_A_DAY, COIN_RUN_SECONDS, describeThen, describeWhen, describeWho, listed, type Terms } from '../rules'
import { KEPT_ACTIONS, type Coming, type Economy, type Rule, type RuleHit } from '../types'
import { waitingRules } from './ai/wiring'
import { all, get, run, tx, type GameRow, type RoundRow, type RuleHitRow } from './db'

import { fail } from './http'
import { cannotWin, COIN_UNIT, economyOf, gameById, liveManifest, paysSince, prizesOpen, utcDay } from './lookup'
import { standingOf, type Standing } from './players'
import { DAY, MINUTE, SECOND } from './rate'
import { openRuleDay, titleOf, WON } from './rounds'
import { payoutsHeld } from './stops'
import { NO_COINS } from './treasury'

// The rules on the server's side. A game runs in the player's browser and can claim anything, so a report only
// starts something here: the rule, the player, the run and every limit are looked up again, and what was earned
// is given when the run has been accepted. See docs/CREATOR-RULES.md, "Where a rule runs".

/** Coins from rules need a run that was really played, not one that was opened to claim something. */
const LONG_ENOUGH = COIN_RUN_SECONDS * SECOND

export const termsOf = (row: GameRow, economy = economyOf(row)): Terms => { const m = liveManifest(row); return { symbol: row.symbol, economy, moments: m?.moments ?? [], without: m?.without ?? [] } }

type Kept = RuleHit['given'][number]
const keptBy = (r: Rule, economy: Economy): Kept[] => r.then.flatMap((t): Kept[] =>
  t.do === 'item' ? economy.items.filter((i) => i.id === t.item).map((i) => ({ do: 'item' as const, item: i.id, name: i.name }))
    : t.do === 'badge' || t.do === 'coins' ? [t] : [])

// ---- Which rules a player has ------------------------------------------------------

const isFor = (r: Rule, who: Standing, economy: Economy) =>
  (!r.who.tier || who.balance >= (economy.tiers.find((t) => t.id === r.who.tier)?.minHold ?? Infinity)) && (!r.who.group || who.groups.some((g) => g.id === r.who.group))

/** The creator and the treasury can play, but never get coins. */
const mayEarn = (row: GameRow, wallet: string) => !cannotWin(row).has(wallet)

/**
 * How often a rule can still count for this player. Runs that are still going are not in it, because they may not count.
 * With HELD they are, also the one that started yesterday: it counts for the day on which it ends.
 */
function leftOf(gameId: string, wallet: string, r: Rule, status = `status IN ('counted','closed')`): number {
  if (r.limit.per === 'run') return r.limit.times
  const count = (since: string, from: number) => get<{ n: number }>(`SELECT COUNT(*) n FROM rule_hits WHERE game_id = ? AND wallet = ? AND rule_id = ? AND ${status} AND (${since} >= ? OR status = 'waiting')`, gameId, wallet, r.id, from)!.n
  const window = limitWindow(r.limit)
  if (window === null) return Math.max(r.limit.times - count('day', r.limit.per === 'day' ? utcDay(Date.now()) : 0), 0)
  // "Once an hour" is an hour after the last time, and not at the next full hour.
  const left = r.limit.times - count('created_at', Date.now() - window + 1)
  const today = r.then.some((t) => (KEPT_ACTIONS as readonly string[]).includes(t.do)) ? KEPT_A_DAY - count('day', utcDay(Date.now())) : Infinity
  return Math.max(Math.min(left, today), 0)
}
const HELD = `status <> 'void'`

/** Rules that are switched on, built, open to this player, and in their time. at: when the run started. */
function openTo(row: GameRow, who: Standing, economy: Economy, at = Date.now()): Rule[] {
  const waiting = new Set(waitingRules(row, economy, liveManifest(row)))
  return economy.rules.filter((r) => r.on && !waiting.has(r.id) && isFor(r, who, economy) && ruleOpenAt(r.time, at, row.launched_at))
}

/** What a game is told: the rules that can still count, and how often. */
export function rulesLeft(row: GameRow, wallet: string, who: Standing, economy = economyOf(row)): Record<string, number> {
  const useless = (r: Rule) => r.then.every((t) => t.do === 'coins') && (!mayEarn(row, wallet) || !economy.treasury.rulePay.share || !prizesOpen(row))
  return Object.fromEntries(openTo(row, who, economy).filter((r) => !useless(r)).map((r) => [r.id, leftOf(row.id, wallet, r)] as const).filter(([, n]) => n > 0))
}

/** open: anybody can have it, so its points are part of the plain score. picked: only for wallets that the creator chose by hand. */
export type RunRule = GameRule & { open: boolean; picked?: true }
/** The rules that can raise the score of a run that starts now. Stored with it, because the creator may change them while it is going. */
export function scoringRules(row: GameRow, wallet: string | null, who: Standing, way: 'alone' | 'room' = 'alone', economy = economyOf(row)): RunRule[] {
  const left = wallet ? rulesLeft(row, wallet, who, economy) : {}
  const picked = new Set(economy.groups.filter((g) => g.who.kind === 'wallets').map((g) => g.id))
  return openTo(row, who, economy).filter((r) => countsIn(r, way) && (!wallet || left[r.id]) && r.then.some((t) => t.do === 'points' || t.do === 'score'))
    .map((r) => ({ ...gameRule(r, left[r.id]), open: !r.who.tier && !r.who.group, ...(r.who.group && picked.has(r.who.group) ? { picked: true as const } : {}) }))
}

// ---- When a rule comes true ----------------------------------------------------------

const countedCoins = (gameId: string, wallet: string, day: number) =>
  get<{ n: number }>(`SELECT COUNT(*) n FROM rule_hits WHERE game_id = ? AND wallet = ? AND coin <> '0' AND (status = 'waiting' OR (day >= ? AND ${HELD}))`, gameId, wallet, day)!.n
/** How often rules can still pay this player coins today, whichever rules they are. */
export const coinRulesLeft = (row: GameRow, wallet: string) => Math.max(COIN_RULES_A_DAY - countedCoins(row.id, wallet, utcDay(Date.now())), 0)
const TOO_SHORT = `A run has to last ${COIN_RUN_SECONDS} seconds before it can pay coins.`
const TODAY_IS_DONE = `You have had coins from rules ${COIN_RULES_A_DAY} times today. There can be more tomorrow.`

/** Takes coins out that this player cannot have, and says why. began: when the run started, or when it happened. */
function withoutBarred(row: GameRow, wallet: string, who: Known, economy: Economy, kept: Kept[], began: number): { kept: Kept[]; note: string | null } {
  if (!kept.some((k) => k.do === 'coins')) return { kept, note: null }
  const { share, minHold } = economy.treasury.rulePay
  const no = (note: string | null) => ({ kept: withoutCoins(kept), note })
  if (!share || !paysSince(row, began)) return no(null)
  if (!mayEarn(row, wallet)) return no('The creator of a game gets no coins from its rules.')
  // Whoever gets coins is asked again on the day they are paid. So nobody loses them because Solana did not answer just now.
  if (who.sure !== false && who.balance < minHold) return no(`Hold ${minHold.toLocaleString('en-US')} ${row.symbol} to get coins from rules.`)
  return countedCoins(row.id, wallet, utcDay(Date.now())) >= COIN_RULES_A_DAY ? no(TODAY_IS_DONE) : { kept, note: null }
}

/** sure: false when Solana did not say what they hold. */
export type Known = Standing & { sure?: boolean }

const coinsIn = (kept: Kept[]) => kept.reduce((n, k) => n + (k.do === 'coins' ? k.coins : 0), 0)

/** Writes down that a rule came true. Nothing is given yet. */
function note(row: GameRow, r: Rule, wallet: string, ref: string, kept: Kept[], economy: Economy): RuleHitRow {
  return get<RuleHitRow>(
    `INSERT INTO rule_hits(game_id, rule_id, wallet, ref, status, gives, coin, text, day, created_at) VALUES(?,?,?,?,'waiting',?,?,?,?,?) RETURNING *`,
    row.id, r.id, wallet, ref, JSON.stringify(kept), String(BigInt(coinsIn(kept)) * COIN_UNIT), describeWhen(r.when, termsOf(row, economy)), utcDay(Date.now()), Date.now())!
}

const withoutCoins = (kept: Kept[]) => kept.filter((k) => k.do !== 'coins')

/** Gives what a hit is worth. Coins are only promised: they are paid when the day or the hours the creator chose are over, see rounds.ts. */
function give(row: GameRow, h: RuleHitRow, noCoins: string | null): RuleHit {
  const all = JSON.parse(h.gives) as Kept[]
  const [kept, coin] = noCoins ? [withoutCoins(all), '0'] : [all, h.coin]
  // The run may have ended on another day than the one it was reported on.
  const day = coin === '0' ? utcDay(Date.now()) : openRuleDay(row.id, Date.now(), economyOf(row).treasury.rulePay).starts_at
  run(`UPDATE rule_hits SET status = 'counted', day = ?, coin = ?, gives = ? WHERE id = ?`, day, coin, JSON.stringify(kept), h.id)
  for (const k of kept) if (k.do !== 'coins') run('INSERT INTO gifts(game_id, wallet, kind, what, hit_id, created_at) VALUES(?,?,?,?,?,?)', row.id, h.wallet, k.do, k.do === 'item' ? k.item : k.name, h.id, Date.now())
  return { rule: h.rule_id, given: kept, note: noCoins }
}

/** Whether a rule counts where this happened. room: a match that still runs, and only its receipt says which way it was. What happens outside of a run counts always. */
export const countsIn = (r: Pick<Rule, 'counts'>, way: Counts | 'room' | undefined): boolean => !r.counts || !way || (way === 'room' ? r.counts.some((c) => c !== 'alone') : r.counts.includes(way))

export interface OpenRun {
  id: string; wallet: string; startedAt: number
  /** In a match with others. */
  room?: boolean
  /** The highest score this run can have by now, and the highest that everybody could have. */
  reach: number; open: number
}

/**
 * A game says that a rule came true. What it gives waits for the end of the run, and the player hears that.
 * Without anything to say or to give the list is empty, because an honest page reports now and then what is used up.
 */
export function reportRule(row: GameRow, r: OpenRun, ruleId: string, who: Known): RuleHit[] {
  return tx(() => {
    const economy = economyOf(row)
    const rule = economy.rules.find((x) => x.id === ruleId && x.on)
    if (!rule) fail(404, 'no_rule', 'The creator has changed this rule.')
    if (!gameRule(rule).report) fail(400, 'not_reported', 'A game cannot report this rule.')
    if (waitingRules(row, economy, liveManifest(row)).includes(rule.id)) fail(409, 'not_built', 'The AI has not built this rule yet.')
    if (!ruleOpenAt(rule.time, r.startedAt, row.launched_at) || !countsIn(rule, r.room ? 'room' : 'alone')) return []
    if (who.sure === false && (rule.who.tier || rule.who.group)) fail(503, 'balance_unavailable', 'We could not read your balance from Solana.')
    if (!isFor(rule, who, economy)) return [{ rule: rule.id, given: [], note: `This one is only for ${describeWho(rule.who, termsOf(row, economy))}.` }]
    const all = keptBy(rule, economy)
    // What stays with a player needs a score that everybody can reach. Otherwise one rule could give points to a few wallets, and another one pay for them.
    const early = rule.when.on === 'seconds' ? Date.now() - r.startedAt + 2 * SECOND < rule.when.seconds * SECOND : rule.when.on === 'score' && (all.length ? r.open : r.reach) < rule.when.points
    if (early) fail(409, 'too_early', 'That cannot have happened yet.')
    if (leftOf(row.id, r.wallet, rule, HELD) < 1) return []
    const { kept, note: why } = withoutBarred(row, r.wallet, who, economy, all, r.startedAt)
    // Coins were all there was to keep. The rule stays open, so it can still pay them another time.
    if (all.length > 0 && kept.length === 0) return why ? [{ rule: rule.id, given: [], note: why }] : []
    note(row, rule, r.wallet, r.id, kept, economy)
    const got = kept.map((k) => describeThen(k, termsOf(row, economy)).text)
    return got.length || why ? [{ rule: rule.id, given: [], note: got.length ? `Finish this run to get ${listed(got)}.` : why }] : []
  })
}

/** The run is over: gives what its rules promised, or drops it when the run does not count. */
export function settleHits(row: GameRow, runId: string, accepted: boolean, lasted: number): RuleHit[] {
  const waiting = all<RuleHitRow>(`SELECT * FROM rule_hits WHERE ref = ? AND status = 'waiting' ORDER BY id`, runId)
  if (!accepted) {
    dropHits('ref = ?', runId)
    return []
  }
  return waiting.map((h) => {
    const short = h.coin !== '0' && lasted < LONG_ENOUGH
    if (!short || withoutCoins(JSON.parse(h.gives) as Kept[]).length) return give(row, h, short ? TOO_SHORT : null)
    // Coins were all there was to keep, so a longer run can still get them today.
    dropHits('id = ?', h.id)
    return { rule: h.rule_id, given: [], note: TOO_SHORT }
  }).filter((h) => h.given.length > 0 || h.note)
}

/** Nothing is given for a run that was left or replaced. One wallet plays one run at a time in a game. */
export const dropHits = (where: string, ...args: (string | number)[]) => void run(`UPDATE rule_hits SET status = 'void' WHERE status = 'waiting' AND ${where}`, ...args)

// ---- What the server sees for itself -----------------------------------------------------

/** way: left out for a run alone. among: whether he came in among the first so many of a match, see inFirst() in lib/matches.ts. */
export type Seen = { on: 'end'; run: string; lasted: number; way?: Counts } | { on: 'won'; run: string; lasted: number; way: Counts; among: (first: number) => boolean } | { on: 'streak'; days: number; lasted: number; way?: Counts } | { on: 'buy'; item: string; purchase: string } | { on: 'pack'; order: string }

/** Carries out the rules for something that is certain. Repeating it for the same event changes nothing. */
export function noticed(row: GameRow, wallet: string, who: Known, what: Seen): RuleHit[] {
  const economy = economyOf(row)
  const matches = (r: Rule) => r.when.on === what.on && countsIn(r, 'lasted' in what ? what.way ?? 'alone' : undefined)
    && (r.when.on !== 'won' || (what.on === 'won' && what.among(r.when.first)))
    && (r.when.on !== 'streak' || (what.on === 'streak' && what.days > 0 && what.days % r.when.days === 0))
    && (r.when.on !== 'buy' || !r.when.item || (what.on === 'buy' && what.item === r.when.item))
  if (!economy.rules.some((r) => r.on && matches(r))) return []
  // One streak a day, however many runs the day has.
  const ref = what.on === 'end' ? what.run : what.on === 'won' ? `${WON}${what.run}` : what.on === 'buy' ? `buy:${what.purchase}` : what.on === 'pack' ? `pack:${what.order}` : `streak:${utcDay(Date.now())}`
  const began = Date.now() - ('lasted' in what ? what.lasted : 0)
  return tx(() => openTo(row, who, economy, began).filter(matches).flatMap((r) => {
    if (get('SELECT 1 FROM rule_hits WHERE ref = ? AND rule_id = ? AND wallet = ? AND game_id = ?', ref, r.id, wallet, row.id)) return []
    if (leftOf(row.id, wallet, r, HELD) < 1) return []
    const all = keptBy(r, economy)
    let { kept, note: why } = withoutBarred(row, wallet, who, economy, all, began)
    if ('lasted' in what && what.lasted < LONG_ENOUGH && coinsIn(kept)) [kept, why] = [withoutCoins(kept), TOO_SHORT]
    // Coins were all there was to keep, so the rule stays open. Or the game does everything by itself, and nothing has to be counted.
    if (!kept.length && (all.length > 0 || (r.limit.per === 'run' && !buysBack(r)))) return why ? [{ rule: r.id, given: [], note: why }] : []
    return [{ ...give(row, note(row, r, wallet, ref, kept, economy), null), note: why }]
  }))
}

/** Its times are counted over all players, see buybacksNext() in treasury.ts. */
const buysBack = (r: Rule) => r.then.some((t) => t.do === 'buyback')
const watches = (row: GameRow, on: Rule['when']['on']) => economyOf(row).rules.some((r) => r.on && r.when.on === on)

/** After a purchase has been recorded. */
export async function noticePurchase(row: GameRow, wallet: string, item: string, purchase: string): Promise<RuleHit[]> {
  const hits = watches(row, 'buy') ? noticed(row, wallet, await standingOf(row, wallet), { on: 'buy', item, purchase }) : []
  run('UPDATE purchases SET noticed = 1 WHERE id = ?', purchase)
  return hits
}

/** Purchases that no page has told the rules about: the player left before it could, or only the comparison with the chain found them. */
export async function noticePurchases(): Promise<void> {
  for (const p of all<{ id: string; game_id: string; wallet: string; item_id: string }>('SELECT id, game_id, wallet, item_id FROM purchases WHERE noticed = 0 AND created_at > ? ORDER BY created_at LIMIT 100', Date.now() - 3 * DAY)) {
    const row = gameById(p.game_id)
    if (row) await noticePurchase(row, p.wallet, p.item_id, p.id)
  }
}

const looked = new Set<string>()
/** Packs that were opened a moment ago. The page asks for the one it shows, and the worker opens some by itself. */
export async function noticePacks(order?: string): Promise<void> {
  const fresh = all<{ id: string; game_id: string; wallet: string }>(
    `SELECT id, game_id, wallet FROM plugin_orders WHERE status = 'opened' AND updated_at > ? AND json_extract(result, '$.openedAt') > ?${order ? ' AND id = ?' : ''}`,
    Date.now() - 10 * MINUTE, Date.now() - 10 * MINUTE, ...(order ? [order] : [])).filter((o) => !looked.has(o.id))
  for (const o of fresh) {
    const row = gameById(o.game_id)
    if (row && watches(row, 'pack')) noticed(row, o.wallet, await standingOf(row, o.wallet), { on: 'pack', order: o.id })
    if (looked.size > 5000) looked.clear()
    looked.add(o.id)
  }
}

// ---- What is on its way --------------------------------------------------------------------

/** What a prize was for. Whoever is paid for a match has won it, so there is no place to say. */
export const nameOfPrize = (r: RoundRow | undefined, rank: number): string =>
  rank === 0 ? 'Coins from rules' : r?.kind === 'match' ? MATCH_WON : `${r ? titleOf(r) : 'Best of the day'}, place ${rank}`
export const MATCH_WON = 'A match won against others'

/** Coins a player will get: prizes that are booked, and what rules promised today. */
export function comingTo(row: GameRow, wallet: string): Coming[] {
  const paidAt = new Map<number, number>()
  /** What is still in a run counts from its end, so for now the payment that runs is the best answer. */
  const payday = (h: RuleHitRow) => {
    const of = h.status === 'counted' ? h.day : -1
    if (!paidAt.has(of)) paidAt.set(of, get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND contest_id IS NULL AND kind = 'rules' AND ends_at > ? ORDER BY ends_at LIMIT 1`, row.id, of < 0 ? Date.now() : of)?.ends_at ?? h.day + DAY)
    return paidAt.get(of)!
  }
  const whole = (coin: string) => Number(BigInt(coin) / COIN_UNIT)
  const now = Date.now()
  const held = payoutsHeld() !== null
  const needs = (waits: number) => waits === NO_COINS
    ? `The treasury does not hold enough coins right now. It is sent ${held ? 'when it does and payouts run again' : 'as soon as it does'}.`
    : `Hold some ${row.symbol} and it is sent${held ? ' when payouts run again' : ''}.`
  return [
    ...all<{ id: string; coin: string; rank: number; round: string; waits: number }>(`SELECT id, coin, rank, round, waits FROM rewards WHERE game_id = ? AND wallet = ? AND status = 'pending' ORDER BY created_at`, row.id, wallet).map((r): Coming => {
      const round = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', r.round)
      return { text: nameOfPrize(round, r.rank), coins: whole(r.coin), upTo: false, at: now, ...(r.waits ? { needs: needs(r.waits) } : {}) }
    }),
    ...all<RuleHitRow>(`SELECT * FROM rule_hits WHERE game_id = ? AND wallet = ? AND status IN ('waiting','counted') AND coin <> '0' ORDER BY id`, row.id, wallet)
      .map((h): Coming => ({ text: h.text, coins: whole(h.coin), upTo: true, at: payday(h) })),
  ]
}
