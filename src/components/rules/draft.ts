import type { ZodType } from 'zod'
import { placesSchema } from '@/lib/match'
import type { MatchPrize } from '@/lib/rooms'
import { blankEconomy, readEconomy } from '@/lib/rules'
import { buybackSchema, contestSchema, cupSchema, CUP_LIMITS, EFFECTS, groupSchema, itemSchema, launchCupSchema, perksSchema, ruleSchema, settingsSchema, tierSchema, treasurySchema, type CupInput, type Economy, type EffectKey, type Settings } from '@/lib/types'
import { newId, settleIds } from './ids'
import type { PlannedCup } from './lengths'
import { inSteps, type Book } from './problems'

// What somebody was working on, kept in their browser. A half-typed field is kept as it is, so nothing
// they wrote is ever lost. Only a row that is broken beyond use is dropped.

/** JSON has no word for an empty number field, so it gets one. */
const EMPTY = '\u0000empty'
export const pack = (value: unknown) => JSON.stringify(value, (_, v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? EMPTY : v))
export const unpack = (text: string | null): unknown => (text ? JSON.parse(text, (_, v: unknown) => (v === EMPTY ? NaN : v)) : null)

export function load(key: string): unknown {
  try { return unpack(localStorage.getItem(key)) } catch { return null }
}
/** In private mode a draft just does not survive a reload. */
export function save(key: string, value: unknown) {
  try { localStorage.setItem(key, pack(value)) } catch { /* nothing to do */ }
}
/** A sentence from the page "Build" that belongs into the rulebook waits under this name. */
export const ruleKey = (mint: string) => `ploot:rule:${mint}`
export function drop(key: string) {
  try { localStorage.removeItem(key) } catch { /* nothing to drop */ }
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** Good, or only wrong in what was typed: a name that is too short, a number that is missing. */
function usable<T>(schema: ZodType<T>, row: unknown): T | null {
  const read = schema.safeParse(row)
  if (read.success) return read.data
  const typed = read.error.issues.every((i) => i.code === 'custom' || ['string', 'number'].includes(typeof i.path.reduce<unknown>((x, k) => (x as Record<PropertyKey, unknown> | undefined)?.[k], row)))
  return typed ? (row as T) : null
}
const rows = <T>(schema: ZodType<T>, list: unknown, most: number): T[] => (Array.isArray(list) ? list.flatMap((x) => usable(schema, x) ?? []).slice(0, most) : [])

const withPerks = (x: unknown) => (isObject(x) && isObject(x.perks) ? { ...x, perks: { ...perksSchema.parse({}), ...x.perks } } : x)

export function reviveEconomy(raw: unknown): Economy {
  const blank = blankEconomy()
  if (!isObject(raw)) return blank
  const t = isObject(raw.treasury) ? raw.treasury : {}
  const parts = <K extends 'fees' | 'shop'>(k: K): Economy['treasury'][K] => {
    const read = treasurySchema.shape[k].safeParse(t[k])
    return read.success ? (read.data as Economy['treasury'][K]) : blank.treasury[k]
  }
  const pay = isObject(t.rulePay) ? t.rulePay : {}
  const prize = isObject(t.matchPrize) && ['share', 'minHold'].every((k) => typeof (t.matchPrize as Record<string, unknown>)[k] === 'number') ? (t.matchPrize as unknown as MatchPrize) : null
  const buybacks = rows(buybackSchema, t.buybacks, 4)
  const tiers = rows(tierSchema, Array.isArray(raw.tiers) ? raw.tiers.map(withPerks) : [], 6)
  return {
    items: rows(itemSchema, raw.items, 12),
    tiers: tiers[0]?.minHold === 0 ? tiers : [...blank.tiers, ...tiers].slice(0, 6),
    groups: rows(groupSchema, Array.isArray(raw.groups) ? raw.groups.map(withPerks) : [], 6),
    rules: rows(ruleSchema, raw.rules, 20),
    treasury: {
      fees: parts('fees'), shop: parts('shop'), contests: rows(contestSchema, t.contests, 4),
      rulePay: { ...blank.treasury.rulePay, ...Object.fromEntries(['share', 'minHold', 'hours'].flatMap((k) => (typeof pay[k] === 'number' ? [[k, pay[k]]] : []))) },
      ...(prize && { matchPrize: { share: prize.share, minHold: prize.minHold, ...(placesSchema.safeParse(prize.places).success && prize.places && { places: prize.places }) } }),
      ...(buybacks.length && { buybacks }),
      ...(t.own === true && { own: true as const }),
    },
  }
}

export function reviveSettings(raw: unknown): Settings {
  const out = settingsSchema.parse({})
  if (!isObject(raw)) return out
  // Field by field, so that one odd value does not take the others with it.
  for (const key of Object.keys(settingsSchema.shape) as (keyof Settings)[]) {
    const schema = settingsSchema.shape[key] as ZodType
    // These are picked, not typed. There is no field that could show a wrong one.
    const read = key === 'look' || key === 'minutes' || key === 'together' || key === 'match' ? schema.safeParse(raw[key]).data ?? null : usable(schema, raw[key])
    if (raw[key] !== undefined && read !== null) Object.assign(out, { [key]: read })
  }
  return out
}

/** Events that are planned together with the coin. */
export const reviveEvents = (raw: unknown): PlannedCup[] => (Array.isArray(raw) ? raw.flatMap((x: unknown) => {
  const cup = isObject(x) && usable(launchCupSchema, x)
  return cup ? [{ ...cup, id: typeof x.id === 'string' ? x.id : newId() }] : []
}).slice(0, CUP_LIMITS.waiting) : [])

/** An event somebody is still planning. */
export const reviveCup = (raw: unknown): CupInput | null => (isObject(raw) ? usable(cupSchema, raw) : null)

/** Drafts from before the rulebook had a shop, tiers and rewards that we had filled in. Only what the creator changed by hand is theirs. */
export function fromOldDraft(raw: unknown, changed: Partial<Record<string, unknown>>): Economy {
  if (!isObject(raw) || isObject(raw.treasury)) return reviveEconomy(raw)
  const mine = reviveEconomy({ ...(changed.items ? { items: raw.items } : {}), ...(changed.tiers ? { tiers: raw.tiers } : {}) })
  if (!changed.rewards) return mine
  try {
    return { ...mine, treasury: readEconomy({ ...blankEconomy(), treasury: undefined, rewards: raw.rewards }).treasury }
  } catch {
    return mine
  }
}

/** Whether there is anything in it that a new game does not have anyway. */
export const isBlank = ({ economy, settings, events }: Book) => !events?.length && pack([economy, settings]) === pack([blankEconomy(), settingsSchema.parse({})])

/** The dials a game no longer has are left out, so a draft for another base does not get in the way. */
export const knownDials = (s: Settings, dials: { key: string; start: number }[]): Settings =>
  ({ ...s, dials: Object.fromEntries(Object.entries(s.dials).filter(([k, v]) => dials.some((d) => d.key === k && d.start !== v))) })

/** What is sent when rules are saved: steps in order, readable ids, and a kind that fits the effect. */
export const finalEconomy = (e: Economy): Economy =>
  settleIds(inSteps({ ...e, items: e.items.map((x) => ({ ...x, kind: EFFECTS[x.effect.key as EffectKey]?.kind ?? x.kind })) }))
