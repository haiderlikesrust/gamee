import { customAlphabet } from 'nanoid'
import { BRIEF_LIMITS, briefSchema, BUILD_STEPS, isEmpty, settleSteps, stepFor, type Brief, type BuildStep, type Must, type Note } from '../brief'
import { isMeant, settledLine } from '../lock'
import { MILESTONES, type GameLook, type TemplateId } from '../types'
import { askFromWords } from './ai/ask'
import { saysOf, canHere, cannotIn, cannotSay, entryOf, madeHere, type CanId, type Made } from './ai/ask/can'
import { failedTries, isBuilt, MAX_ATTEMPTS, planOf } from './ai/jobs'
import { dropPlan, planShown, type PlanShown } from './ai/design'
import { openLines } from './ai/lock'
import { templateManifest } from './ai/plan'
import { get, kvGet, publishChanges, run, tx, type GameRow } from './db'
import { env } from './env'
import { fail, parse } from './http'
import { liveManifest, mustOwn } from './lookup'

// The brief of a game: what the creator read and changed before the launch, and what the builder is held to.
// A game that was launched without one works as before.

const newId = customAlphabet('abcdefghijkmnpqrstuvwxyz23456789', 8)
/** Which version has a line in it, or why it is not there yet. */
export interface Done { n: number; ok: boolean; why?: string }
interface Row { brief: string; built: string }

// Control characters and signs that turn the direction of text around have no business in a prompt or on a page.
const plain = (s: string) => s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim()

/** What a game is like, from its own files: the base can have got another look since it was launched. */
const madeOf = (g: Pick<GameRow, 'id' | 'template' | 'version_n'>) => madeHere(liveManifest(g) ?? templateManifest(g.template as TemplateId))

/** The checklist of the builder names what must never be in as never-1, never-2, and what stands under a name every object has would always look built. */
const taken = (id: string) => id.startsWith('never') || id in {}

/** Every line in its place: single lines, no impossible promise among what must be in, and a new id for new words. look: how the game is drawn. rooms: how people can play it together. */
export function settleBrief(input: Brief, before?: Brief, look?: GameLook, rooms?: Made['rooms'], /** The game it starts from. */ template?: string): Brief {
  const old = new Map(before?.must.map((m) => [m.id, m]))
  const used = new Set<string>()
  const [not, coins] = [[...input.not], [...input.coins]]
  const meant = (id: string, quote: string) => isMeant(id, [quote], input.not)
  const must = input.must.flatMap((m): Must[] => {
    const text = plain(m.text)
    if (text.length < 2) return []
    const no = cannotSay(text, look, rooms, template)
    // Who earns coins is for the rulebook, and the studio reminds of it.
    if (no?.id === 'paying') { coins.push(text); return [] }
    if (no && !cannotIn(text, true, look, template).every((f) => meant(f.id, f.quote))) { not.push({ wish: text, id: no.id }); return [] }
    const same = old.get(m.id)
    // Changed words are something new to build, and so is a line that takes the id of another one.
    const id = !taken(m.id) && !used.has(m.id) && (before ? same?.text === text : true) ? m.id : newId()
    used.add(id)
    return [{ id, text, step: same?.text === text ? same.step : before ? stepFor(text) : m.step }]
  })
  // The text about the game stays as it was written. What it asks for and cannot be had is named, for the studio and for the builder.
  const game = plain(input.game)
  for (const f of cannotIn(game, false, look, template)) if (!canHere(f.id, { rooms, template }) && !meant(f.id, f.quote)) not.push({ wish: f.quote, id: f.id })
  const unique = (lines: string[]) => lines.map(plain).filter((l, i, all) => l.length > 1 && all.findIndex((x) => x.toLowerCase() === l.toLowerCase()) === i)
  const wishes = not.map((n) => { const instead = n.how === 'out' || n.how === 'meant' ? '' : plain(n.instead ?? ''); return { wish: plain(n.wish), id: n.id, ...(n.how && { how: n.how }), ...(n.how && instead.length > 1 && { instead }) } }).filter((n, i, all) => (entryOf(n.id) || n.id === 'kind') && n.wish.length > 1 && all.findIndex((x) => x.id === n.id && (x.wish === n.wish || x.wish.toLowerCase().includes(n.wish.toLowerCase()))) === i)
  return { game, must: settleSteps(must), never: unique(input.never), not: wishes.slice(0, BRIEF_LIMITS.not), coins: unique(coins).slice(0, BRIEF_LIMITS.coins) }
}

export function saveBrief(gameId: string, input: Brief | undefined, before?: Brief): Brief | null {
  if (!input || (isEmpty(input) && !before)) return null
  const row = get<Pick<GameRow, 'id' | 'template' | 'version_n'>>('SELECT id, template, version_n FROM games WHERE id = ?', gameId)
  const made = row && madeOf(row)
  const brief = settleBrief(input, before, made?.look, made?.rooms, made?.template)
  run('INSERT INTO briefs(game_id, brief, updated_at) VALUES(?,?,?) ON CONFLICT(game_id) DO UPDATE SET brief = excluded.brief, updated_at = excluded.updated_at', gameId, JSON.stringify(brief), Date.now())
  return brief
}

const rowOf = (gameId: string) => get<Row>('SELECT brief, built FROM briefs WHERE game_id = ?', gameId)
export function storedBrief(gameId: string): Brief | null {
  const row = rowOf(gameId)
  return row ? briefSchema.safeParse(JSON.parse(row.brief)).data ?? null : null
}
export const doneOf = (gameId: string): Record<string, Done> => { const row = rowOf(gameId); return row ? JSON.parse(row.built) as Record<string, Done> : {} }

/** Under this name it is noted down that something is still in the game which must never be in it. */
export const stillId = (text: string) => `never:${text}`

/** Whether a line is in this version. A version that was taken down took its lines with it. */
export const isIn = (gameId: string, done: Done | undefined, version: number) =>
  !!done?.ok && done.n <= version && (done.n === version || !get(`SELECT 1 FROM versions WHERE game_id = ? AND n = ? AND status = 'rolled_back'`, gameId, done.n))

/** After a build is live: what its checklist said. */
export function noteBuilt(gameId: string, n: number, lines: { id: string; ok: boolean; why?: string }[]) {
  if (!lines.length) return
  tx(() => {
    const row = rowOf(gameId)
    if (!row) return
    const built = JSON.parse(row.built) as Record<string, Done>
    for (const { id, ok, why } of lines) if (ok || !isIn(gameId, built[id], n)) built[id] = { n, ok, ...(why && { why }) }
    run('UPDATE briefs SET built = ? WHERE game_id = ?', JSON.stringify(built), gameId)
  })
}

/** An older version came back. What was built after it is not in the game any more, so it is due again. */
export function dropBuilt(gameId: string, after: number) {
  tx(() => {
    const row = rowOf(gameId)
    if (row) run('UPDATE briefs SET built = ? WHERE game_id = ?', JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(row.built) as Record<string, Done>).filter(([, d]) => d.n <= after))), gameId)
  })
}

/** A repair goes on with the files of a version that was taken down, so everything that version had is in the new one. */
export function moveBuilt(gameId: string, from: number, to: number) {
  tx(() => {
    const row = rowOf(gameId)
    if (!row) return
    const built = Object.fromEntries(Object.entries(JSON.parse(row.built) as Record<string, Done>).map(([id, d]) => [id, d.ok && d.n === from ? { ...d, n: to } : d]))
    run('UPDATE briefs SET built = ? WHERE game_id = ?', JSON.stringify(built), gameId)
  })
}

export interface PutAside extends Note { possible: boolean; /** What the creator said should become of it. */ settled?: string }
/** Wishes that cannot be done, each with its sentence. One that became possible since then says so, unless it was never meant that way. */
const putAside = (not: Brief['not'], made: Pick<Made, 'rooms' | 'look' | 'template'>): PutAside[] => not.flatMap(({ wish, id, how, instead }) => {
  const entry = entryOf(id)
  const settled = settledLine({ how, instead })
  if (id === 'kind') return [{ wish, id, possible: false, says: 'This kind of game was not possible when you launched.', ...(settled && { settled }) }]
  if (!entry) return []
  const can = canHere(id as CanId, made)
  if (can && how === 'meant') return []
  if (id === 'together' && can) return [{ wish, id, possible: true, says: 'People can play this game together now. Switch it on under “Playing together”.' }]
  return [{ wish, id, possible: can, says: can ? 'This can be built now. Add it to what must be in.' : saysOf(id as CanId, made.look), ...(settled && !can && { settled }) }]
})

/** The build steps in the order of the plan. One that was left out keeps its place, so that its open lines go to the step behind it. */
export const stepsInOrder = (g: Pick<GameRow, 'settings' | 'target_usd'>): { id: BuildStep; skip: boolean }[] =>
  planOf(g).flatMap((c) => { const id = BUILD_STEPS.find((s) => s === c.id); return id ? [{ id, skip: !!c.skip }] : [] })

// ---- For the studio ----------------------------------------------------------------------

export interface MustView extends Must {
  /** in: players have it. tried: the last build could not do it. next: it comes with a later step. late: all steps are done. */
  state: 'in' | 'tried' | 'next' | 'late'
  version?: number
  comes?: BuildStep
  why?: string
}
export interface BriefView {
  brief: Brief
  must: MustView[]
  not: PutAside[]
  /** What must never be in and came with the starting game. n: the version that still has it. */
  still: { text: string; n: number }[]
  /** Nobody has saved one yet. This is what the description says. */
  fresh: boolean
  /** Put back from the chain after our records were lost. A brief from before is lost as well, and the description is the one of the coin. */
  recovered: boolean
  /** How the game is drawn. A line cannot ask for another look. */
  look: GameLook
  /** With the demo builder nothing is checked off. */
  demo: boolean
  /** What the AI has planned before the first build, and how far the game is from its starting game. Only for a game that has a plan. */
  plan?: PlanShown
}

export function briefView(row: GameRow): BriefView {
  const saved = storedBrief(row.id)
  const brief = saved ?? fromPrompt(row)
  const done = doneOf(row.id)
  const order = stepsInOrder(row), at = (s: BuildStep) => order.findIndex((x) => x.id === s)
  const left = order.filter((s) => !s.skip && !isBuilt(row.id, s.id) && failedTries(row.id, s.id) < MAX_ATTEMPTS).map((s) => s.id)
  const must = brief.must.map((m): MustView => {
    const d = done[m.id]
    if (isIn(row.id, d, row.version_n ?? 0)) return { ...m, state: 'in', version: d!.n }
    const comes = left.find((s) => at(s) >= at(m.step))
    return { ...m, state: !comes ? 'late' : d && !d.ok ? 'tried' : 'next', ...(comes && { comes }), ...(d?.why && { why: d.why }) }
  })
  const made = madeOf(row)
  const plan = planShown(row)
  const still = brief.never.flatMap((text) => { const d = done[stillId(text)]; return d && !d.ok ? [{ text, n: d.n }] : [] })
  return { brief, must, still, not: putAside(brief.not, made), fresh: !saved, recovered: kvGet(`recovered:${row.id}`) !== undefined, look: made.look, demo: env().AI_MODE === 'demo', ...(plan && { plan }) }
}

/** For a game that was launched without one: what its description says, as a start. */
function fromPrompt(row: GameRow): Brief {
  const made = madeOf(row)
  const ask = askFromWords(row.prompt, { template: row.template as TemplateId, close: true }, made.moments, made)
  return settleBrief({ game: ask.game, must: ask.must.map((m, i) => ({ id: `m${i + 1}`, ...m })), never: ask.never, not: [...ask.questions.flatMap((q) => (q.cannot && q.quote ? [{ wish: q.quote, id: q.cannot }] : [])), ...ask.notes.filter((n) => n.id !== 'rule')], coins: [...ask.coins, ...ask.loose.map((l) => l.words)].slice(0, BRIEF_LIMITS.coins) }, undefined, made.look, made.rooms, row.template)
}

export function updateBrief(row: GameRow, wallet: string, input: unknown): BriefView {
  mustOwn(row, wallet)
  const next = parse(briefSchema, input)
  const before = storedBrief(row.id), old = before ?? fromPrompt(row)
  // The same rule as at the launch: nothing impossible becomes a line that the AI has to build. A line that stood there before is put aside with its reason instead, because its creator did not write it now.
  const known = new Set([old.game, ...old.must.map((m) => m.text)].map(plain))
  const [open] = openLines(next, [next.game, ...next.must.map((m) => m.text)].map(plain).filter((l) => !known.has(l)), '', madeOf(row))
  if (open) fail(409, open.code, `${open.text} When you mean something else by it, say so.`)
  tx(() => {
    const saved = saveBrief(row.id, next, old)
    // The plan of the AI was made for the text and the lines from before. More of them change nothing about it.
    if (saved && (saved.game !== plain(old.game) || old.must.some((m) => !saved.must.some((x) => x.text === plain(m.text))))) dropPlan(row.id)
    if (JSON.stringify(before) !== JSON.stringify(saved)) publishChanges(row.id, ['The creator changed the brief, which says what the AI should build. It counts from the next build step.'])
  })
  return briefView(row)
}

export const stepName = (s: BuildStep) => MILESTONES.find((m) => m.id === s)!.name
