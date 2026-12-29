import { customAlphabet } from 'nanoid'
import { act, buildSchema, careOf, CARES, DIRECT, fullPlan, hear, isOwn, mostOf, nextCard, publicBuild, REFUSED, saidRules, usually, type Action, type Build, type Care, type Next, type Problem } from '../director'
import type { PlanRow, PlanView } from '../plan-view'
import { MILESTONES, type Builder, type MilestoneId, type TemplateId } from '../types'
import { madeHere } from './ai/ask/can'
import { buildOf, createJob, factsOf, isBusy, isOpenLook, LIMITS, MAX_ATTEMPTS, milestoneName, planOf, spentOn, stepsOf, takenDown } from './ai/jobs'
import { grownOf } from './ai/grown'
import { inLine } from './ai/in-line'
import { openRequest } from './ai/lock'
import { partOf, saidPart, tendMissing } from './ai/missing-part'
import { templateManifest } from './ai/plan'
import { storedBrief } from './brief'
import { addEvent, all, get, publishChanges, run, tx, type GameRow, type JobRow } from './db'
import { lastChange, lineOf, note } from './diary'
import { fail } from './http'
import { budget } from './ledger'
import { gameById, liveManifest, mustOwn, settingsOf } from './lookup'
import { DAY } from './rate'
import { textProblem } from './wording'

// The creator directs the build. Everything that changes a plan comes through here and through act() in director.ts, inside
// one transaction: read what is saved, change it, write it, one line in the diary. The scheduler asks here what comes next,
// and the page gets its answer from the same function, so what it says a card waits for is what it really waits for.

const newId = customAlphabet('abcdefghijkmnpqrstuvwxyz23456789', 8)
const usd = (micros: number) => `$${(Math.max(0, micros) / 1e6).toFixed(2)}`
const short = (t: string) => (t.length > 80 ? `${t.slice(0, 77)}...` : t)
export const activeJob = (gameId: string) => get<JobRow>(`SELECT * FROM jobs WHERE game_id = ? AND status IN ('queued','running')`, gameId)
/** The card or step a job works on. Null for a repair. */
export const cardOf = (j: Pick<JobRow, 'kind' | 'card' | 'milestone'>): string | null => (j.kind === 'autofix' ? null : j.card ?? j.milestone)
/** What it is called. The words of an own card are only for its creator. */
export const nameOfJob = (j: Pick<JobRow, 'kind' | 'milestone' | 'instructions'> & Partial<Pick<JobRow, 'game_id' | 'card'>>): string => (j.kind === 'autofix' ? 'A repair' : j.kind === 'request' ? grownOf(j.game_id ?? '', j.card ?? null)?.title ?? short(j.instructions ?? 'A change') : milestoneName(j.milestone))

// ---- What comes next ---------------------------------------------------------------------

/** What went into new things in the last 24 hours, and when the first of it is a day old. Repairs have a limit of their own. */
export function spentToday(gameId: string, on: 'new' | 'repairs', now = Date.now()): { spentToday: number; dayEnds?: number } {
  const r = get<{ s: number | null; t: number | null }>(`SELECT SUM(spent_usd) s, MIN(COALESCE(finished_at, ?1)) t FROM jobs WHERE game_id = ?2 AND spent_usd > 0 AND (kind = 'autofix') = ?3 AND COALESCE(finished_at, ?1) > ?4`, now, gameId, on === 'repairs' ? 1 : 0, now - DAY)!
  return { spentToday: r.s ?? 0, ...(r.t !== null && { dayEnds: r.t + DAY }) }
}

export function nextUp(g: GameRow, now = Date.now(), facts = factsOf(g)): Next | null {
  const build = buildOf(g), look = get<{ card: string }>(`SELECT card FROM tryouts WHERE game_id = ? AND status = 'open'`, g.id)?.card
  // What waits for its creator is done for now. The next one is the one behind it.
  return nextCard({ build, steps: stepsOf(g), facts: (id) => (id === look ? { ...facts(id), built: true } : facts(id)), money: budget(g.id), limits: LIMITS, now, waiting: isOpenLook(g.id), ...(build?.daily !== undefined && spentToday(g.id, 'new', now)) })
}

/** Starts the next card when it can start now. Call it inside a transaction. */
export function startNext(g: GameRow): string | null {
  tendMissing(g)
  if (isBusy(g.id)) return null
  // Its plan can have a card more by now.
  const now = gameById(g.id) ?? g, next = nextUp(now)
  return next?.go ? startCard(now, next.id, next.budget, next.tries) : null
}

function startCard(g: GameRow, id: string, most: number, tries = 0): string | null {
  const build = buildOf(g), card = planOf(g).find((c) => c.id === id)
  if (!card) return null
  const how = { budget: most, maker: card.by ?? build?.by ?? (g.builder as Builder), care: careOf(card, stepsOf(g), build) }
  if (isOwn(id)) {
    const text = card.text!, job = createJob({ gameId: g.id, kind: 'request', instructions: text, card: id, ...how }), part = partOf(g.id, id)
    if (part) {
      if (job) addEvent(g.id, 'info', 'funded', `${saidPart(part)} is funded with ${usd(most)} and is next in line.`.replace(/^./, (c) => c.toUpperCase()), job)
      return job
    }
    // Everybody can read this, so it is only quoted when it could also stand on the page.
    // What the AI decides is said when it decides it.
    if (job && !grownOf(g.id, card.id)) addEvent(g.id, 'info', 'request', textProblem(text) ? 'The creator asked for a change.' : `The creator asked for a change: ${text.length > 160 ? `${text.slice(0, 157)}...` : text}`, job)
    return job
  }
  const [lost] = takenDown(g.id, id), job = createJob({ gameId: g.id, kind: 'milestone', milestone: id as MilestoneId, ...how })
  const name = milestoneName(id)
  if (job) {
    addEvent(g.id, 'info', 'funded', lost !== undefined ? `"${name}" is back in line with ${usd(most)}, because version ${lost} was taken down.`
      : tries ? `Trying "${name}" again.` : `"${name}" is funded with ${usd(most)} and is next in line.`, job)
  }
  return job
}

// ---- Changing it --------------------------------------------------------------------------

const save = (g: Pick<GameRow, 'id' | 'settings'>, build: Build | undefined) => {
  const { build: _, ...settings } = settingsOf(g)
  run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ ...settings, ...(build && Object.keys(build).length && { build }) }), g.id)
}
/** Players read when nothing new is built, and when they get what is new. Everything else is between the creator and the AI. */
function publish(gameId: string, before: Build | undefined, after: Build | undefined) {
  const [a, b] = [publicBuild(before), publicBuild(after)], out: string[] = []
  if (a?.paused !== b?.paused) out.push(b?.paused ? 'The creator has paused building. Repairs go on.' : 'Building goes on.')
  if (a?.first?.hours !== b?.first?.hours) out.push(b?.first ? `The creator looks at every new version before players get it. ${saidRules(b, { first: b.first }).split('. ')[1]}` : 'New versions go live as soon as they pass their tests.')
  if (!!a?.grow?.off !== !!b?.grow?.off) out.push(b?.grow?.off ? 'The AI builds only what is on the plan from now on.' : 'When the plan is done, the AI goes on by itself and adds to the world.')
  if (a?.live !== b?.live) out.push(b?.live ? 'A new version waits until the running contest is over, a day at most.' : 'New versions do not wait for the end of a contest any more.')
  publishChanges(gameId, out)
}
const STATUS: Partial<Record<Problem, number>> = { too_small: 400, too_much: 400 }

/** Cards the AI works on or that wait for the creator, and those that are in the game. */
function standing(g: GameRow, facts = factsOf(g)) {
  const open = all<JobRow>(`SELECT * FROM jobs WHERE game_id = ?1 AND (status IN ('queued','running') OR id IN (SELECT job_id FROM tryouts WHERE game_id = ?1 AND status = 'open'))`, g.id)
  const steps = stepsOf(g)
  return { steps, busy: new Set(open.flatMap((j) => cardOf(j) ?? [])), done: new Set(steps.filter((s) => facts(s.id).built).map((s) => s.id)) }
}

/** What cannot be built is said before any money is spent. */
function checkWords(row: GameRow, texts: string[]) {
  const made = madeHere(liveManifest(row) ?? templateManifest(row.template as TemplateId)), not = storedBrief(row.id)?.not ?? []
  for (const text of texts) {
    const open = openRequest(text, not, made)
    if (open) fail(409, open.code, open.text)
    const heard = hear(text)
    if ('not' in heard) fail(409, 'refused', REFUSED[heard.not])
  }
}
const textsOf = (a: Action) => (a.do === 'check' ? [a.check.text] : 'text' in a && a.text ? [a.text] : [])
/** Pictures of their own, pointing and helpers are not there yet, so nothing of them is saved. */
function onlyBuilt(a: Action): Action {
  if (a.do === 'add') { const { at: _at, things: _things, part: _part, from, ...rest } = a; return { ...rest, ...(from === 'check' && { from }) } }
  return a.do === 'set' && a.first ? { ...a, first: { hours: a.first.hours } } : a
}

/** Does all of it or nothing. meant: the creator was told that something in it cannot be built, and means something else. */
export function direct(row: GameRow, wallet: string, actions: Action[], meant = false): void {
  mustOwn(row, wallet)
  if (!meant) checkWords(row, actions.flatMap(textsOf))
  tx(() => {
    const now = gameById(row.id)!, before = buildOf(now), on = { ...standing(now), newId, version: now.version_n ?? undefined }, said: string[] = []
    let build = before
    for (const a of actions) {
      const r = act(build, onlyBuilt(a), on)
      if ('problem' in r) return fail(STATUS[r.problem] ?? 409, r.problem, r.text)
      // Another try goes on with what was sent back, under its new name.
      if (a.do === 'again') run('UPDATE tryouts SET card = ? WHERE game_id = ? AND card = ?', r.build.cards!.find((c) => !build?.cards?.some((x) => x.id === c.id))!.id, row.id, a.id)
      build = r.build
      said.push(r.said)
    }
    write(now, before, build, said.join('\n'))
  })
}

function write(row: GameRow, before: Build | undefined, after: Build | undefined, said: string) {
  if (JSON.stringify(before ?? {}) === JSON.stringify(after ?? {})) return
  save(row, after)
  note(row.id, 'creator', said, { before, after })
  publish(row.id, before, after)
}

/** Changes the plan as a part of something larger, with one line in the diary for all of it. Nobody can take that line back by itself. */
export function withPlan(gameId: string, said: string, actions: (g: GameRow) => Action[], who: 'creator' | 'site' = 'creator'): void {
  tx(() => {
    const g = gameById(gameId)!, before = buildOf(g)
    let build = before
    for (const a of actions(g)) { const r = act(build, a, { ...standing(g), newId }); if ('problem' in r) return fail(STATUS[r.problem] ?? 409, r.problem, r.text); build = r.build }
    if (JSON.stringify(before ?? {}) !== JSON.stringify(build ?? {})) save(g, build)
    note(gameId, who, said)
  })
}

/** The next change of a creator who asked for one right now, without a plan. Returns the job, or null when it waits on the plan. */
export function askNow(row: GameRow, text: string, most: number): string | null {
  const before = buildOf(row), r = act(before, { do: 'add', text, most, next: true }, { ...standing(row), newId, version: row.version_n ?? undefined })
  if ('problem' in r) return fail(STATUS[r.problem] ?? 409, r.problem, r.text)
  write(row, before, r.build, r.said)
  const now = gameById(row.id)!, id = r.build.cards!.find((c) => !before?.cards?.some((x) => x.id === c.id) && isOwn(c.id))!.id
  return r.build.paused || isOpenLook(row.id) ? null : startCard(now, id, most)
}

/** Ends the work on a card. What was spent is gone, and the rest is free again. The card is left out until the creator puts it back. */
export function stopCard(row: GameRow, wallet: string, id: string): void {
  mustOwn(row, wallet)
  tx(() => {
    const now = gameById(row.id)!, job = activeJob(row.id)
    if (!job || cardOf(job) !== id) return fail(409, 'not_running', 'The AI does not work on this one any more.')
    if (job.milestone === 'playable') return fail(409, 'first', 'The first own version cannot be stopped. Everything else is built on it.')
    run(`UPDATE jobs SET status = 'cancelled', error = 'Stopped by the creator', finished_at = ?, lease_until = NULL WHERE id = ?`, Date.now(), job.id)
    const before = buildOf(now), r = act(before, { do: 'skip', id }, { ...standing(now), newId, version: now.version_n ?? undefined })
    if ('problem' in r) return fail(409, r.problem, r.text)
    save(now, r.build)
    note(row.id, 'creator', `Stopped: ${nameOfJob(job)}. ${usd(job.spent_usd)} were spent on it, and the rest is free again.`, { before, after: r.build })
    addEvent(row.id, 'warn', 'stopped', `The creator stopped ${job.kind === 'request' ? 'a change' : `the work on “${milestoneName(job.milestone)}”`}.${now.version_n ? ` Version ${now.version_n} stays live.` : ''}`, job.id)
  })
}

/** After a version is live or gone. An own card has done its work then, and a step stands on the plan as done. */
export function dropCard(gameId: string, id: string | null): void {
  if (!id || !isOwn(id)) return
  const g = gameById(gameId)!, build = buildOf(g)
  if (!build?.cards?.some((c) => c.id === id)) return
  const cards = build.cards.filter((c) => c.id !== id), usual = JSON.stringify(cards) === JSON.stringify(fullPlan(undefined, stepsOf(g)))
  const { cards: _, ...rest } = build
  save(g, usual ? rest : { ...rest, cards })
}

// ---- For the studio ------------------------------------------------------------------------

const lastWords = (gameId: string, id: string) => get<{ message: string }>(`SELECT e.message FROM events e JOIN jobs j ON j.id = e.job_id WHERE j.game_id = ? AND j.${isOwn(id) ? 'card' : 'milestone'} = ? AND e.type IN ('request_failed','build_failed') ORDER BY e.id DESC LIMIT 1`, gameId, id)?.message

export function planRows(g: GameRow, facts = factsOf(g)): PlanRow[] {
  const { steps, busy, done } = standing(g, facts), build = buildOf(g), job = activeJob(g.id), working = job && cardOf(job)
  return fullPlan(build, steps).map((c): PlanRow => {
    const own = isOwn(c.id), step = MILESTONES.find((m) => m.id === c.id), f = facts(c.id)
    const lost = own ? f.lost > 0 : f.lost > 1, stuck = lost || f.tries >= (own ? 1 : MAX_ATTEMPTS)
    const state = working === c.id ? 'now' : busy.has(c.id) ? 'look' : done.has(c.id) ? 'done' : c.skip ? 'out' : stuck ? 'stuck' : 'waits'
    const why = state !== 'stuck' ? undefined : lost ? 'The version with it crashed for players and was taken down.' : lastWords(g.id, c.id) ?? 'It did not work out.'
    // Said when the creator chose it for this card, or when its sum is too small for what counts for all of them.
    const care = careOf(c, steps, build), other = c.care || (own && care !== build?.care)
    const idea = own ? grownOf(g.id, c.id) : null
    return {
      id: c.id, own, name: idea?.title ?? (own ? short(c.text!) : step!.name), ...(idea && { idea: idea.why }), text: own ? c.text! : step!.goal, most: mostOf(c, steps, build), spent: spentOn(g.id, c.id), state,
      ...(c.by && { by: c.by }), ...(other && { care }), ...(why && { why }),
    }
  })
}

/** From this game when there are enough, otherwise from all of them. */
function usual(gameId: string): PlanView['usual'] {
  const spent = (care: Care, where = '', ...args: string[]) => all<{ s: number }>(`SELECT spent_usd s FROM jobs WHERE kind = 'request' AND status = 'passed' AND COALESCE(care, 'normal') = ? ${where} ORDER BY finished_at DESC LIMIT 100`, care, ...args).map((r) => r.s)
  return Object.fromEntries(CARES.map((c) => [c, usually(spent(c, 'AND game_id = ?', gameId)) ?? usually(spent(c))])) as PlanView['usual']
}

export function planView(row: GameRow): Omit<PlanView, 'repairs' | 'tryout' | 'tests' | 'back' | 'grow'> {
  const facts = factsOf(row), { steps, busy, done } = standing(row, facts), job = activeJob(row.id), money = budget(row.id)
  return {
    build: buildOf(row) ?? {}, steps, busy: [...busy], done: [...done], rows: planRows(row, facts), next: nextUp(row, Date.now(), facts),
    now: job ? { job: job.id, id: cardOf(job), name: nameOfJob(job), queued: job.status === 'queued', line: { ...inLine(job), ...(partOf(row.id, job.card) && { takes: null }) }, spent: job.spent_usd, most: job.budget_usd } : null,
    money: { earned: money.earned, available: Math.max(0, money.available) }, usual: usual(row.id), builder: row.builder as Builder, live: row.version_n ?? 1,
  }
}

// ---- Taking something back -------------------------------------------------------------------

/** Puts the plan back to what it was before a line of the diary. Only the newest change, and not while the AI works on what it changed. */
export function undo(row: GameRow, wallet: string, id: number): void {
  mustOwn(row, wallet)
  tx(() => {
    const now = gameById(row.id)!, build = buildOf(now), line = lastChange(row.id, build)
    if (!line || line.id !== id) return fail(409, 'changed', 'Something has changed since then, so this cannot be taken back any more. Change it on the plan instead.')
    const { before } = lineOf(line).undo!, was = (b: Build | null | undefined, card: string) => JSON.stringify(b?.cards?.find((c) => c.id === card))
    if ([...standing(now).busy].some((card) => was(build, card) !== was(before, card))) return fail(409, 'busy', 'The AI works on this one right now. You can stop it, or wait until it is done.')
    write(now, build, before ?? undefined, `Taken back: ${line.what}`)
  })
}
/** A version with an own card in it was taken down. The card stands on the plan again and waits for a word of its creator. */
export function returnCard(gameId: string, version: number): void {
  tx(() => {
    const g = gameById(gameId)!, j = get<JobRow>('SELECT j.* FROM jobs j JOIN versions v ON v.job_id = j.id WHERE v.game_id = ? AND v.n = ?', gameId, version), build = buildOf(g)
    // An idea of the AI that crashed is not tried again. It has others.
    if (!j?.card || !j.instructions || build?.cards?.some((c) => c.id === j.card) || grownOf(gameId, j.card)) return
    const { steps, busy, done } = standing(g), plan = fullPlan(build, steps)
    const at = plan.findLastIndex((c) => busy.has(c.id) || done.has(c.id) || steps.some((s) => s.starter && s.id === c.id)) + 1
    const next = buildSchema.safeParse({ ...build, cards: plan.toSpliced(at, 0, { id: j.card, text: j.instructions, most: Math.min(Math.max(j.budget_usd, DIRECT.least), DIRECT.most), ...(j.care && { care: j.care }), ...(j.maker && j.maker !== g.builder && { by: j.maker }), ...(partOf(gameId, j.card) && { part: true as const }) }) })
    // A full plan has no room for it. Then it only stands in the diary.
    if (next.success) save(g, next.data)
  })
}
