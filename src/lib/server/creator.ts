import { customAlphabet, nanoid } from 'nanoid'
import { describeContest, diffEconomy, diffSettings } from '../rules'
import { CUP_LIMITS, cupSchema, economySchema, settingsSchema, type CupInput, type DialView, type Economy, type Group, type Rule, type Settings } from '../types'
import { createJob } from './ai/jobs'
import { effectProblems } from './ai/plan'
import { waitingRules } from './ai/wiring'
import { addEvent, all, get, run, tx, type GameRow, type RoundRow } from './db'
import { fail, parse } from './http'
import { budget, usdMicros } from './ledger'
import { dialsOf, economyOf, gameById, gameBySlug, liveManifest, mustOwn, payoutsOn, settingsOf } from './lookup'
import { DAY, HOUR, MINUTE } from './rate'
import { openRounds, rulesOf, type EventRules } from './rounds'
import { keepSold } from './shop'
import { checkEconomyWords, checkWords, textProblem } from './wording'

// Everything a creator can change after the launch. Each change that players should know about is written to the
// public list in the same sentences the pages use, together with the change itself.

/** The type of the events that make up the public list of changes. */
export const CHANGE = 'rules'
const publish = (gameId: string, sentences: string[]) => { for (const s of sentences) addEvent(gameId, 'info', CHANGE, s, null, 1500) }

// ---- Shop, tiers, groups, rules and treasury ------------------------------------------

/** Selling something games do not understand would take a player's coins for nothing. */
export function checkEconomy(economy: Economy): void {
  const problem = effectProblems(economy.items)[0]
  if (problem) fail(400, 'bad_effect', problem)
  checkEconomyWords(economy)
  for (const { name, who } of economy.groups) {
    if (who.kind === 'holds' && !gameBySlug(who.game)?.mint) fail(400, 'no_game', `The group "${name}" is for holders of a coin that is not on this site.`)
  }
}

/** The page only knows how many wallets a creator picked by hand, so a group that comes back without any keeps the ones it has. */
function withWallets(input: unknown, now: Economy): unknown {
  const sent = input as { groups?: unknown } | null
  if (typeof sent !== 'object' || !Array.isArray(sent?.groups)) return input
  const known = new Map(now.groups.map((g) => [g.id, g.who]))
  return {
    ...sent,
    groups: (sent.groups as Partial<Group>[]).map((g) => {
      const old = known.get(g?.id ?? '')
      return g?.who?.kind === 'wallets' && !g.who.wallets?.length && old?.kind === 'wallets' ? { ...g, who: old } : g
    }),
  }
}

const newRuleId = customAlphabet('23456789abcdefghjkmnpqrstuvwxyz', 8)
const wordsOf = (r: Rule) => JSON.stringify([r.when.on === 'words' ? r.when.text : null, ...r.then.map((t) => (t.do === 'words' ? t.text : null))])
const WORDLESS = /^\[null(?:,null)*\]$/

/** The AI builds words by the id of their rule. New words under an old id would do what the old ones said, so they get an id of their own and wait. */
function renewed(row: GameRow, before: Economy, next: Economy): Economy {
  const old = new Map(before.rules.map((r) => [r.id, wordsOf(r)]))
  const unbuilt = new Set(waitingRules(row, next, liveManifest(row)))
  return { ...next, rules: next.rules.map((r) => {
    const words = wordsOf(r)
    const known = old.get(r.id)
    return WORDLESS.test(words) || known === words || (known === undefined && unbuilt.has(r.id)) ? r : { ...r, id: `r-${newRuleId()}` }
  }) }
}

export function updateEconomy(row: GameRow, wallet: string, input: unknown): Economy {
  mustOwn(row, wallet)
  // Rounds of today start by the plan that was there when the day began.
  openRounds(row.id)
  return tx(() => {
    const now = gameById(row.id)!
    const before = economyOf(now)
    const next = renewed(now, before, parse(economySchema, withWallets(input, before)))
    checkEconomy(next)
    keepSold(now, next)
    run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify(next), row.id)
    publish(row.id, diffEconomy(before, next, { symbol: row.symbol, moments: liveManifest(now)?.moments ?? [] }))
    return next
  })
}

// ---- Dials, look, length, news and wishes -----------------------------------------------

/** Keeps the dials this game has, on a step of the control. */
function checkDials(values: Record<string, number>, dials: DialView[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const d of dials) {
    const v = values[d.key]
    if (v === undefined) continue
    if (v < d.min || v > d.max) fail(400, 'dial_range', `${d.label} goes from ${d.min} to ${d.max}.`)
    // Counted from the lowest value, like the control on the page. Rounded, because 0.1 + 0.2 is not 0.3.
    out[d.key] = v === d.start ? v : Math.min(Number((d.min + Math.round((v - d.min) / d.step) * d.step).toFixed(6)), d.max)
  }
  return out
}

export function checkSettings(settings: Settings, dials: DialView[]): Settings {
  checkWords([['The news', settings.news]])
  // What the game starts with anyway is not stored, so a later version can improve it.
  const own = Object.entries(checkDials(settings.dials, dials)).filter(([key, v]) => v !== dials.find((d) => d.key === key)!.start)
  return { ...settings, dials: Object.fromEntries(own) }
}

/** Changes what is sent and leaves the rest as it is. */
export function updateSettings(row: GameRow, wallet: string, input: unknown): Settings {
  mustOwn(row, wallet)
  return tx(() => {
    const now = gameById(row.id)!
    const before = settingsOf(now)
    const dials = dialsOf(liveManifest(now))
    const next = checkSettings(parse(settingsSchema, typeof input === 'object' && !Array.isArray(input) ? { ...before, ...input } : input), dials)
    run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify(next), row.id)
    publish(row.id, diffSettings(before, next, dials))
    return next
  })
}

// ---- Events ----------------------------------------------------------------------------------

const dayOf = (ts: number) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const timeOf = (ts: number) => new Date(ts).toISOString().slice(11, 16)
/** "on 7 February from 18:00 to 20:00 UTC" */
const span = (from: number, to: number) => (dayOf(from) === dayOf(to) ? `on ${dayOf(from)} from ${timeOf(from)} to ${timeOf(to)} UTC` : `from ${dayOf(from)}, ${timeOf(from)} to ${dayOf(to)}, ${timeOf(to)} UTC`)

export function planEvent(row: GameRow, wallet: string, input: unknown): { id: string } {
  mustOwn(row, wallet)
  if (!payoutsOn()) fail(409, 'payouts_off', 'Treasuries on this site are still locked, so there is no prize to plan with yet.')
  const { startsAt, endsAt, ...rules }: CupInput = parse(cupSchema, input)
  const now = Date.now()
  // A minute of grace, because the page worked out the hour before it was sent.
  if (startsAt < now + CUP_LIMITS.noticeHours * HOUR - MINUTE) fail(400, 'too_soon', 'Players must hear about it at least an hour before it starts.')
  if (startsAt > now + CUP_LIMITS.aheadDays * DAY) fail(400, 'too_far', `An event can start in ${CUP_LIMITS.aheadDays} days at most.`)
  const length = endsAt - startsAt
  if (length < CUP_LIMITS.minHours * HOUR || length > CUP_LIMITS.maxDays * DAY) fail(400, 'bad_length', `An event lasts from one hour to ${CUP_LIMITS.maxDays} days.`)
  checkWords([['The name', rules.name], ['The line', rules.line]])
  const twist = { ...rules.twist, dials: checkDials(rules.twist.dials, dialsOf(liveManifest(row))) }
  return tx(() => {
    const others = all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'event' AND status IN ('waiting','running') ORDER BY starts_at`, row.id)
    const clash = others.find((r) => r.starts_at < endsAt && r.ends_at > startsAt)
    if (clash) fail(409, 'overlap', `“${rulesOf<EventRules>(clash).name}” is on at that time. Two events cannot run at once.`)
    if (others.filter((r) => r.status === 'waiting').length >= CUP_LIMITS.waiting) fail(409, 'too_many', `You can plan ${CUP_LIMITS.waiting} events ahead.`)
    const id = `${row.id}-e-${nanoid(10)}`
    run(`INSERT INTO rounds(id, game_id, kind, rules, status, starts_at, ends_at, created_at) VALUES(?,?,'event',?,'waiting',?,?,?)`, id, row.id, JSON.stringify({ ...rules, twist } satisfies EventRules), startsAt, endsAt, now)
    publish(row.id, [`New event, “${rules.name}”, ${span(startsAt, endsAt)}. ${describeContest({ ...rules, every: 'event', sitOut: 0 }, row.symbol)}`])
    return { id }
  })
}

export function callOffEvent(row: GameRow, wallet: string, id: string): void {
  mustOwn(row, wallet)
  tx(() => {
    const r = get<RoundRow>(`SELECT * FROM rounds WHERE id = ? AND game_id = ? AND kind = 'event'`, id, row.id)
    if (!r || r.status === 'called_off') fail(404, 'no_event', 'This event is not planned any more.')
    if (r.status !== 'waiting' || r.starts_at <= Date.now()) fail(409, 'started', 'This event has started, so it cannot be called off any more.')
    run(`UPDATE rounds SET status = 'called_off' WHERE id = ?`, id)
    publish(row.id, [`The event “${rulesOf<EventRules>(r).name}” is called off.`])
  })
}

// ---- Work for the AI ----------------------------------------------------------------------------

export const MIN_REQUEST_USD = 0.5

export function requestChange(row: GameRow, wallet: string, instructions: string, budgetUsd: number): string {
  mustOwn(row, wallet)
  if (!row.version_n) fail(409, 'no_version', 'The first version is still being published. Try again in a minute.')
  const micros = usdMicros(budgetUsd)
  if (micros < usdMicros(MIN_REQUEST_USD)) fail(400, 'too_small', `Give the AI at least $${MIN_REQUEST_USD.toFixed(2)} for a change.`)
  const busy = () => fail(409, 'builder_busy', 'The AI is already working on this game. Ask again when it is done.')
  return tx(() => {
    if (get(`SELECT 1 FROM jobs WHERE game_id = ? AND status IN ('queued','running')`, row.id)) busy()
    const { available } = budget(row.id)
    if (available < micros) {
      fail(409, 'no_budget', `This game has $${(Math.max(0, Math.floor(available / 10_000)) / 100).toFixed(2)} ready to spend. Trading fees add more.`)
    }
    const id = createJob({ gameId: row.id, kind: 'request', instructions, budget: micros })
    if (!id) return busy()
    // Everybody can read this, so it is only quoted when it could also stand on the page.
    addEvent(row.id, 'info', 'request', textProblem(instructions) ? 'The creator asked for a change.' : `The creator asked for a change: ${instructions.length > 160 ? `${instructions.slice(0, 157)}...` : instructions}`, id)
    return id
  })
}
