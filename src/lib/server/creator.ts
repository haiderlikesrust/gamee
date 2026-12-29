import { customAlphabet, nanoid } from 'nanoid'
import { endsItself, NO_SHOP_LINE, sellsNothing } from '../base-limits'
import { lookIn } from '../bridge'
import { DIRECT } from '../director'
import { slotProblem, type Slot } from '../limits'
import { fits, meetOf, togetherFor as wayOfAll, type ManifestMatch, type MatchFormat, type Plays } from '../match'
import { AI_BUILDS_ROOMS, waysOf, type ManifestRoom, type RoomsTested, type TogetherSaid } from '../rooms'
import { describeContest, describeRule, diffEconomy, diffSettings, NOT_IN_GAME, ruleNotInGame } from '../rules'
import { CUP_LIMITS, cupSchema, economySchema, settingsSchema, type CupInput, type DialView, type Economy, type Group, type LaunchCup, type Rule, type Settings, type TemplateId, type Without } from '../types'
import { milestoneName, openRepair } from './ai/jobs'
import { aboutOf } from '../lock'
import { signLine, signLineProblem } from '../signs'
import { madeHere } from './ai/ask/can'
import { checkAdded, checkPromises, noteMeant, openRequest } from './ai/lock'
import { effectProblems, templateManifest } from './ai/plan'
import { wantsPacks } from './ai/plan-packs'
import { saidTogether } from './ai/plan-together'
import { waitingRules } from './ai/wiring'
import { storedBrief } from './brief'
import { all, get, publishChanges, run, tx, type GameRow, type RoundRow } from './db'
import { askNow } from './direct'
import { roomsAt } from './env'
import { notePast } from './fair/runs'
import { fail, parse } from './http'
import { budget, usdMicros } from './ledger'
import { dialsOf, economyOf, findGame, gameById, liveManifest, mustOwn, payoutsOn, prizesOpen, settingsOf } from './lookup'
import { DAY, MINUTE } from './rate'
import { openRounds, ruleRound, rulesOf, type EventRules } from './rounds'
import { keepSold } from './shop'
import { checkEconomyWords, checkWords, linesOf } from './wording'

// Everything a creator can change after the launch. Each change that players should know about is written to the
// public list in the same sentences the pages use, together with the change itself.

// ---- Playing together -----------------------------------------------------------------

/** Counts only what people do with each other. Runs alone must never be paid as if they were matches. */
const withOthers = (x: { measure?: string; counts?: readonly string[] }) => x.measure === 'beaten' || (x.counts !== undefined && !x.counts.includes('alone'))
const partsWithOthers = ({ rules, treasury: { contests, matchPrize } }: Economy) => [
  ...rules.filter((r) => r.when.on === 'won' || withOthers(r)).map((r) => `rule ${r.id}`), ...contests.filter(withOthers).map((c) => `contest ${c.id}`), ...(matchPrize ? ['prize'] : []),
]
/**
 * A site without a rooms program takes nothing that needs one, however it is sent. What was saved while there was one may
 * stay, so that every other change is still possible.
 */
function needsRooms(next: string[], before: string[] = []): void {
  if (next.some((p) => !before.includes(p)) && roomsAt() === null) fail(409, 'no_rooms', 'Playing with others is not switched on on this site, so nothing can be paid or counted for it.')
}

/** How people can play a game together: by its live version, and before there is one by the game it starts from. */
const madeOf = (row: GameRow) => madeHere(liveManifest(row) ?? templateManifest(row.template as TemplateId))

/** What the studio needs for its question: the ways the live version has, what our test said, and what the creator once wrote about it. */
export function togetherFor(row: GameRow): StudioTogether {
  const { rooms, match } = madeOf(row)
  return { rooms, ...(match && { match }), tested: get<{ rooms: RoomsTested }>('SELECT rooms FROM versions WHERE game_id = ? AND n = ?', row.id, row.version_n)?.rooms ?? null, said: rooms.length ? saidTogether(row.prompt, rooms, match) : null }
}
export interface StudioTogether { rooms: ManifestRoom[]; match?: ManifestMatch; tested: RoomsTested; said: TogetherSaid | null }

// ---- Shop, tiers, groups, rules and treasury ------------------------------------------

/** Selling something games do not understand would take a player's coins for nothing. A group for holders of another coin gets the address and the name of that coin. */
export function checkEconomy(economy: Economy, before?: Economy): void {
  needsRooms(partsWithOthers(economy), before && partsWithOthers(before))
  const problem = effectProblems(economy.items)[0]
  if (problem) fail(400, 'bad_effect', problem)
  checkEconomyWords(economy)
  // The schema knows this for the ready part "somebody opens a card pack". The same can be said in words.
  const luck = economy.rules.find((r) => r.when.on === 'words' && wantsPacks(r.when.text) && r.then.some((t) => !['say', 'look', 'words', 'badge'].includes(t.do)))
  if (luck) fail(400, 'bad_words', `The rule “${(luck.when as { text: string }).text}” does not work. Opening a pack can change how things look, but never the score, the strength or a prize.`)
  // The schema knows this for the group that is chosen for a rule. The AI could build the same from words.
  for (const g of economy.groups.filter((x) => x.who.kind === 'wallets')) {
    const named = economy.rules.find((r) => r.when.on === 'words' && r.then.some((t) => t.do === 'coins') && ` ${wordsIn(r.when.text)} `.includes(` ${wordsIn(g.name)} `))
    if (named) fail(400, 'bad_words', `The rule “${(named.when as { text: string }).text}” is about ${g.name}. Coins cannot go to wallets you picked by hand.`)
  }
  for (const { name, who } of economy.groups) {
    if (who.kind !== 'holds') continue
    const other = findGame(who.game)
    if (!other?.mint) fail(400, 'no_game', `The group "${name}" is for holders of a coin that is not on this site.`)
    who.game = other.mint
    who.name = other.name
  }
}

const wordsIn = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** A rule that cannot do anything in this game is not taken. One that was there before the game changed may stay, and the page says that it does nothing. */
export function checkRulesFit(next: Economy, without: readonly Without[] | undefined, symbol: string, before?: Economy): void {
  if (!without?.length) return
  const known = new Set(before?.rules.map((r) => JSON.stringify([r.id, r.then])))
  for (const r of next.rules) {
    const lack = known.has(JSON.stringify([r.id, r.then])) ? null : ruleNotInGame(r, without)
    if (lack) fail(400, 'not_in_game', `${NOT_IN_GAME[lack]} So this rule cannot work: ${describeRule(r, { symbol, economy: next, moments: [] })}`)
  }
}

/** Nothing is sold in a game that sells nothing, and nothing ends one that ends by itself. What was there before may stay. */
export function checkBaseFit(template: string, next: { economy?: Economy; settings?: Settings }, before?: { economy?: Economy; settings?: Settings }): void {
  const had = new Set(before?.economy?.items.map((i) => i.id)), item = next.economy?.items.find((i) => !had.has(i.id))
  if (item && sellsNothing(template)) fail(400, 'no_shop', `${NO_SHOP_LINE} Take "${item.name}" out of the shop.`)
  const { settings: s } = next
  if (s?.minutes && s.minutes !== before?.settings?.minutes && endsItself(template)) fail(400, 'own_end', 'This game ends by itself at the finish, so a run has no time limit. Set it to no limit.')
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

/** meant: the creator was told that something in it cannot be built, and says that they mean something else. */
export function updateEconomy(row: GameRow, wallet: string, input: unknown, meant = false): Economy {
  mustOwn(row, wallet)
  // Rounds of today start by the plan that was there when the day began.
  openRounds(row.id)
  return tx(() => {
    const now = gameById(row.id)!
    const before = economyOf(now)
    const next = renewed(now, before, parse(economySchema, withWallets(input, before)))
    checkEconomy(next, before)
    const manifest = liveManifest(now)
    if (!meant) checkAdded(aboutOf({ economy: before }), aboutOf({ economy: next }), madeOf(now))
    noteMeant(row.id, checkPromises(linesOf(next), { before: linesOf(before).map(([, text]) => text), meant }))
    checkRulesFit(next, manifest?.without, row.symbol, before)
    checkBaseFit(now.template, { economy: next }, { economy: before })
    keepSold(now, next)
    notePast(row.id, now.economy)
    run('UPDATE games SET economy = ?, next_round = 0 WHERE id = ?', JSON.stringify(next), row.id)
    const pay = ruleRound(row.id, Date.now(), before.treasury.rulePay)
    publishChanges(row.id, diffEconomy(before, next, { symbol: row.symbol, moments: manifest?.moments ?? [], together: meetOf(settingsOf(now), madeOf(now), 'works').ways.length > 0, ...(pay.id && { payEnds: pay.ends_at }) }))
    // A contest of minutes or hours starts right now.
    openRounds(row.id)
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

/** The ways to play a creator has shaped, each held against what the game can do. One that waits since the game changed may stay. */
function checkFormats({ match, together, ...settings }: Settings, before: Settings | undefined, made: Plays | undefined): Settings {
  if (!match || together?.way === 'alone') return { ...settings, ...(together && { together }) }
  const old = new Set((before?.match?.formats ?? []).map((f) => JSON.stringify(f)))
  for (const f of match.formats as MatchFormat[]) {
    if (!made || old.has(JSON.stringify(f))) continue
    const { can, says } = fits(f, made.match ?? null)
    if (can === 'no') fail(400, 'not_together', `“${f.name}”: ${says.join(' ')}`)
  }
  checkWords((match.formats as MatchFormat[]).flatMap((f): [string, string][] => [['The name of a way to play', f.name], ...f.roles.map((r): [string, string] => ['The name of a role', r.name]), ...(f.goal.is === 'own' ? [['The goal of a way to play', f.goal.words] as [string, string]] : [])]))
  return { ...settings, match, together: wayOfAll(match.formats as MatchFormat[]) }
}

/** made: how people can play it together. Left out: not checked, only whether the site can do it at all. */
export function checkSettings(sent: Settings, dials: DialView[], without: readonly Without[] = [], before?: Settings, made?: Plays): Settings {
  const settings = checkFormats(sent, before, made), rooms = made?.rooms
  const way = (s?: Settings) => (s?.together && s.together.way !== 'alone' ? ['together'] : [])
  needsRooms(way(settings), way(before))
  // Until the AI has shown that it can add a way, only what the game has can be chosen. What was chosen before the game changed may stay.
  const { together } = settings
  if (rooms && !settings.match && way(settings).length && !AI_BUILDS_ROOMS && JSON.stringify(together) !== JSON.stringify(before?.together)) {
    const [gone] = waysOf(together, rooms, 'works').waits
    if (gone) fail(400, 'not_together', rooms.length ? `This game cannot be played ${gone.way === 'team' ? 'as a team' : 'like that against each other'} yet.` : 'This game is for one player. People cannot play it together yet.')
  }
  checkWords([['The news', settings.news], ['The line on your signs', signLine(settings)]])
  checkWords([['The line on your signs', signLine(settings)]], signLineProblem)
  // What the game starts with anyway is not stored, so a later version can improve it.
  const own = Object.entries(checkDials(settings.dials, dials)).filter(([key, v]) => v !== dials.find((d) => d.key === key)!.start)
  return { ...settings, dials: Object.fromEntries(own), look: lookIn(settings.look, without) }
}

/** Whoever says how people meet, and nothing of formats, does not want the ones from before. The same for the chat, which is on when nothing is said. */
const withoutOld = ({ match, chat, ...rest }: Settings, input: object | null): Partial<Settings> => (input && 'together' in input ? rest : { ...rest, ...(match && { match }), ...(chat === false && { chat }) })
/** Changes what is sent and leaves the rest as it is. meant: as above. */
export function updateSettings(row: GameRow, wallet: string, input: unknown, meant = false): Settings {
  mustOwn(row, wallet)
  return tx(() => {
    const now = gameById(row.id)!
    const before = settingsOf(now)
    const manifest = liveManifest(now), dials = dialsOf(manifest)
    // How the game is built has a way in of its own, see direct.ts. A rulebook that is saved never touches it, so two open pages cannot overwrite each other.
    const { build } = before, sent = parse(settingsSchema.omit({ build: true }), typeof input === 'object' && !Array.isArray(input) ? { ...withoutOld(before, input), ...input } : input)
    const next = checkSettings({ ...sent, ...(build && { build }) }, dials, manifest?.without, before, madeOf(now))
    checkBaseFit(now.template, { settings: next }, { settings: before })
    if (!meant) checkAdded(aboutOf({ settings: before }), aboutOf({ settings: next }), madeOf(now))
    noteMeant(row.id, checkPromises([['The news', next.news]], { before: [before.news], meant }))
    run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify(next), row.id)
    const said = diffSettings(before, next, dials, madeOf(now))
    // A round that is going has players who were measured by the old game.
    const plays = JSON.stringify([before.dials, before.look, before.minutes]) !== JSON.stringify([next.dials, next.look, next.minutes])
    if (plays && get(`SELECT 1 FROM rounds WHERE game_id = ? AND kind NOT IN ('rules','match') AND status = 'running' AND ends_at > ?`, row.id, Date.now())) said.push('That holds from the next run on, also in contests that are running now.')
    publishChanges(row.id, said)
    return next
  })
}

// ---- Events ----------------------------------------------------------------------------------

const dayOf = (ts: number) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const timeOf = (ts: number) => new Date(ts).toISOString().slice(11, 16)
/** "on 7 February from 18:00 to 20:00 UTC" */
const span = (from: number, to: number) => (dayOf(from) === dayOf(to) ? `on ${dayOf(from)} from ${timeOf(from)} to ${timeOf(to)} UTC` : `from ${dayOf(from)}, ${timeOf(from)} to ${dayOf(to)}, ${timeOf(to)} UTC`)

const slotOf = (r: RoundRow): Slot => ({ ...rulesOf<EventRules>(r), startsAt: r.starts_at, endsAt: r.ends_at })

/** Writes a checked event down and tells the players. */
function addPlanned(row: GameRow, { startsAt, endsAt, ...rules }: CupInput): string {
  const id = `${row.id}-e-${nanoid(10)}`
  run(`INSERT INTO rounds(id, game_id, kind, rules, status, starts_at, ends_at, created_at) VALUES(?,?,'event',?,'waiting',?,?,?)`, id, row.id, JSON.stringify(rules satisfies EventRules), startsAt, endsAt, Date.now())
  publishChanges(row.id, [`New event, “${rules.name}”, ${span(startsAt, endsAt)}. ${describeContest({ ...rules, every: 'event', sitOut: 0, startsAt, endsAt }, row.symbol)}`])
  return id
}

const atLaunch = ({ after, lasts, ...rules }: LaunchCup, launched: number): CupInput => ({ ...rules, startsAt: launched + after * MINUTE, endsAt: launched + (after + lasts) * MINUTE })

/** Events that are planned together with the coin, checked while it can still be changed. */
export function checkLaunchEvents(cups: LaunchCup[], dials: DialView[], without: readonly Without[] = []): LaunchCup[] {
  if (!cups.length) return cups
  needsRooms(cups.filter(withOthers).map((c) => c.name))
  if (!payoutsOn()) fail(409, 'payouts_off', 'Payouts are switched off on this site right now, so there is no prize to plan with.')
  // One after the other, like events that are planned later on: each one is counted together with those before it.
  const slots = cups.map((c) => atLaunch(c, 0)).sort((a, b) => a.startsAt - b.startsAt)
  slots.forEach((s, i) => {
    const wrong = slotProblem(s, slots.slice(0, i), s.startsAt)
    if (wrong) fail(400, wrong.code, `“${s.name}”: ${wrong.text}`)
  })
  // With the line itself, so the page can find the field.
  checkWords(cups.flatMap((c) => [[`The name of the event “${c.name}”`, c.name], [`The line “${c.line}”`, c.line]]))
  return cups.map((c) => ({ ...c, twist: { ...c.twist, dials: checkDials(c.twist.dials, dials), look: lookIn(c.twist.look, without) } }))
}

/** The first version is out, so the events planned with the launch get their times. Called once, by openPrizes(). */
export function startLaunchEvents(gameId: string, from: number): void {
  const row = gameById(gameId)
  if (!row?.launch_events) return
  for (const c of JSON.parse(row.launch_events) as LaunchCup[]) addPlanned(row, atLaunch(c, from))
}

/** meant: as above. */
export function planEvent(row: GameRow, wallet: string, input: unknown, meant = false): { id: string } {
  mustOwn(row, wallet)
  if (!payoutsOn()) fail(409, 'payouts_off', 'Payouts are switched off on this site right now, so there is no prize to plan with.')
  if (!prizesOpen(row)) fail(409, 'prizes_later', 'You can plan events as soon as the AI has built the first version of this game. Until then all trading fees pay for building it, so there is nothing to win yet.')
  const { startsAt, endsAt, ...rules }: CupInput = parse(cupSchema, input)
  if (withOthers(rules)) needsRooms([rules.name])
  const now = Date.now()
  if (startsAt > now + CUP_LIMITS.aheadDays * DAY) fail(400, 'too_far', `An event can start in ${CUP_LIMITS.aheadDays} days at most.`)
  if (endsAt - startsAt > CUP_LIMITS.maxDays * DAY) fail(400, 'bad_length', `An event lasts ${CUP_LIMITS.maxDays} days at most.`)
  checkWords([['The name', rules.name], ['The line', rules.line]])
  const said = checkPromises([['The name', rules.name], ['The line', rules.line]], { meant })
  const manifest = liveManifest(row)
  const twist = { ...rules.twist, dials: checkDials(rules.twist.dials, dialsOf(manifest)), look: lookIn(rules.twist.look, manifest?.without) }
  return tx(() => {
    const others = all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'event' AND contest_id IS NULL AND status <> 'called_off' AND ends_at > ? ORDER BY starts_at`, row.id, Math.min(now, startsAt) - DAY)
    const wrong = slotProblem({ name: rules.name, startsAt, endsAt, share: rules.share }, others.map(slotOf), startsAt - now)
    if (wrong) fail(wrong.code === 'overlap' || wrong.code === 'too_much' ? 409 : 400, wrong.code, wrong.text)
    if (others.filter((r) => r.status === 'waiting').length >= CUP_LIMITS.waiting) fail(409, 'too_many', `You can plan ${CUP_LIMITS.waiting} events ahead.`)
    noteMeant(row.id, said)
    return { id: addPlanned(row, { ...rules, twist, startsAt, endsAt }) }
  })
}

export function callOffEvent(row: GameRow, wallet: string, id: string): void {
  mustOwn(row, wallet)
  tx(() => {
    const r = get<RoundRow>(`SELECT * FROM rounds WHERE id = ? AND game_id = ? AND kind = 'event'`, id, row.id)
    if (!r || r.status === 'called_off') fail(404, 'no_event', 'This event is not planned any more.')
    if (r.status !== 'waiting' || r.starts_at <= Date.now()) fail(409, 'started', 'This event has started, so it cannot be called off any more.')
    run(`UPDATE rounds SET status = 'called_off' WHERE id = ?`, id)
    publishChanges(row.id, [`The event “${rulesOf<EventRules>(r).name}” is called off.`])
  })
}

// ---- Work for the AI ----------------------------------------------------------------------------

export const MIN_REQUEST_USD = 0.5

/**
 * A change that starts right now: a card that comes next on the plan. The studio puts cards there itself, and this is for
 * pages from before. meant: the creator has seen what cannot be built and says that the text means something else.
 * Null: it stands on the plan, and the building is paused or a version waits for its creator.
 */
export function requestChange(row: GameRow, wallet: string, instructions: string, budgetUsd: number, meant = false): string | null {
  mustOwn(row, wallet)
  if (!row.version_n) fail(409, 'no_version', 'The starting game is still being published. Try again in a minute.')
  const micros = Math.min(usdMicros(budgetUsd), DIRECT.most)
  if (micros < usdMicros(MIN_REQUEST_USD)) fail(400, 'too_small', `Give the AI at least $${MIN_REQUEST_USD.toFixed(2)} for a change.`)
  const open = meant ? undefined : openRequest(instructions, storedBrief(row.id)?.not ?? [], madeOf(row))
  if (open) fail(409, open.code, open.text)
  const busy = () => fail(409, 'builder_busy', 'The AI is already working on this game. Ask again when it is done.')
  return tx(() => {
    if (get(`SELECT 1 FROM jobs WHERE game_id = ? AND status IN ('queued','running')`, row.id)) busy()
    const first = openRepair(gameById(row.id)!)
    if (first) fail(409, 'repair_first', `${milestoneName(first)} was taken down because it crashed, and the AI repairs that first. Ask again when it is back.`)
    const { available } = budget(row.id)
    if (available < micros) {
      fail(409, 'no_budget', `This game has $${(Math.max(0, Math.floor(available / 10_000)) / 100).toFixed(2)} ready to spend. Trading fees add more.`)
    }
    return askNow(gameById(row.id)!, instructions, micros)
  })
}
