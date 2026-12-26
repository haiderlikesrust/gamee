import { act, CARE, fullPlan, hear, isOwn, LOCKS, MEASURES, mostOf, priceOf, NEW_CARD, REFUSED, saidRules, type Action, type Build, type Care, type Lock, type Next } from '@/lib/director'
import { usd } from '@/lib/client'
import { startsLine } from '@/lib/in-line'
import type { PlanRow, PlanView } from '@/lib/plan-view'
import type { Builder } from '@/lib/types'

// What the page "Build" says. No markup in here, so every sentence can be tested without a browser.

/** Sums of the plan are whole micros. */
export const money = (micros: number) => usd(micros / 1e6)
export const MAKER: Record<Builder, string> = { claude: 'Claude', chatgpt: 'ChatGPT' }
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR
const count = (n: number, one: string) => (n === 1 ? (one === 'hour' ? 'an hour' : `a ${one}`) : `${n} ${one}s`)
/** "19 hours", rounded so that nobody waits for longer than it says. */
export function span(ms: number): string {
  if (ms < MINUTE) return 'a moment'
  if (ms < 90 * MINUTE && ms % HOUR) return count(Math.ceil(ms / MINUTE), 'minute')
  return ms < 2 * DAY ? count(Math.ceil(ms / HOUR), 'hour') : count(Math.ceil(ms / DAY), 'day')
}
const cut = (t: string, most = 60) => (t.length > most ? `${t.slice(0, most - 3).trimEnd()}...` : t)
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

// ---- The plan right away ------------------------------------------------------------------

const PRACTICE_ID = 'aaaaaaaa'
const on = (v: PlanView) => ({ steps: v.steps, busy: new Set(v.busy), done: new Set(v.done), version: v.live, newId: () => PRACTICE_ID })
/** All of them, one after the other, or why that cannot be. */
export function tryActions(v: PlanView, actions: readonly Action[]): { build: Build; said: string } | { text: string } {
  let build: Build = v.build
  const said: string[] = []
  for (const a of actions) { const r = act(build, a, on(v)); if ('problem' in r) return { text: r.text }; build = r.build; said.push(r.said) }
  return { build, said: said.join(' ') }
}
/** What the page shows until the server has answered: the same cards in their new order. */
export function guess(v: PlanView, actions: readonly Action[]): PlanView {
  const r = tryActions(v, actions)
  if (!('build' in r)) return v
  const rows = fullPlan(r.build, v.steps).flatMap((c): PlanRow[] => {
    const row = v.rows.find((x) => x.id === c.id)
    return row ? [{ ...row, most: mostOf(c, v.steps, r.build), state: c.skip ? 'out' : row.state === 'out' ? 'waits' : row.state }] : []
  })
  return { ...v, build: r.build, rows }
}

// ---- One sentence of the creator --------------------------------------------------------------

export interface How { most?: number; care?: Care; by?: Builder }
export interface Understood {
  is: 'card' | 'lock' | 'test' | 'choice' | 'versions' | 'refused' | 'problem'
  line: string
  /** The most it can cost. Missing: nothing. */ most?: number; /** What stands behind the sum. */ usually?: string
  /** Empty: there is nothing to press. */ button?: string
  actions: Action[]; version?: number | null
}

const usualOf = (v: PlanView, care: Care, most: number) => { const u = v.usual[care]; return u && u.from < most ? `, usually ${money(u.from)} to ${money(Math.min(u.to, most))}.` : ', usually less.' }
const careOf = (v: PlanView, how: How) => how.care ?? v.build.care ?? 'normal'
/** The sum of a change that nobody has written yet, so that it never comes as a surprise. */
export const sumOf = (v: PlanView, how: How) => { const care = careOf(v, how), most = how.most ?? CARE[care].most; return { most, usually: usualOf(v, care, most) } }
/** Hours that are set by a sentence stay when the next one is about a sum. */
const merged = (v: PlanView, a: Action): Action => (a.do === 'set' && a.repair && v.build.repair ? { ...a, repair: { ...v.build.repair, ...a.repair } } : a)

/** When the work on a new card begins. */
function begins(v: PlanView, build: Build, most: number): string {
  const plan = fullPlan(build, v.steps), at = plan.findIndex((c) => c.id === `c-${PRACTICE_ID}`)
  const before = plan.slice(0, at).map((c) => v.rows.find((r) => r.id === c.id)).findLast((r) => r && ['now', 'waits', 'look'].includes(r.state))
  if (build.paused) return 'Building is paused, so it waits on the plan.'
  if (build.daily !== undefined && most > build.daily) return `It waits, because your limit is ${money(build.daily)} a day.`
  const missing = priceOf(plan[at]!.id, plan, v.steps, v.money, NEW_CARD, { minJob: 0, fix: 0, tries: 1, retry: [] }, build).missing
  if (missing > 0) return `The AI starts with this when ${money(missing)} more in trading fees is there.`
  if (before) return before.state === 'look' ? 'The AI starts with this after you have looked at the new version.' : `The AI starts with this after “${cut(before.name, 40)}”.`
  return v.now ? 'The AI starts with this after the repair.' : 'The AI starts with this in a moment.'
}

/** What a sentence becomes. The page shows it before anything happens. word: the creator wants exactly these words as a card. */
export function understand(text: string, v: PlanView, how: How, zone: string, word = false): Understood | null {
  const said = text.trim()
  if (said.length < 3) return null
  const heard = hear(said, zone)
  if (!word && 'not' in heard) return { is: 'refused', line: REFUSED[heard.not], actions: [] }
  if (!word && 'opens' in heard && heard.opens === 'versions') {
    return { is: 'versions', line: `${heard.version ? `Version ${heard.version}` : 'An older version'} can come back. You see what is different before anything happens.`, button: 'Open Versions', actions: [], version: heard.version }
  }
  const own = { do: 'add' as const, text: said, ...(how.most !== undefined && { most: how.most }), ...(how.care && { care: how.care }), ...(how.by && { by: how.by }) }
  const actions = word || !('does' in heard) ? [own] : heard.does.map((a) => (a.do === 'add' ? { ...own, ...(a.from && { from: a.from }) } : merged(v, a)))
  const r = tryActions(v, actions)
  if (!('build' in r)) return { is: 'problem', line: r.text, actions: [] }
  const first = actions[0]!
  if (first.do === 'add') {
    const { most, usually } = sumOf(v, how), test = actions.some((a) => a.do === 'check')
    return { is: 'card', line: `${begins(v, r.build, most)}${test ? ' From then on every version is tested for it.' : ''}`, most, usually, button: 'Put it on the plan', actions }
  }
  switch (first.do) {
    case 'lock': return { is: 'lock', line: `${r.said}. ${lockNote(actions.flatMap((a) => (a.do === 'lock' ? [a.lock] : [])))}`, button: 'Lock it', actions }
    case 'check': return { is: 'test', line: `${r.said}.`, button: 'Add this test', actions }
    case 'next': return { is: 'choice', line: `The order is then: ${list(fullPlan(r.build, v.steps).flatMap((c) => { const x = v.rows.find((y) => y.id === c.id); return x && x.state === 'waits' ? [x.name] : [] }).slice(0, 4))}.`, button: 'Use this order', actions }
    case 'skip': return { is: 'choice', line: `${r.said}. You can put it back at any time.`, button: 'Leave it out', actions }
    case 'pause': return { is: 'choice', line: 'Nothing new is built until you say so. Repairs go on.', button: 'Pause building', actions }
    case 'go': return { is: 'choice', line: r.said, button: 'Go on building', actions }
    default: return { is: 'choice', line: r.said, button: 'Save this', actions }
  }
}

/** Words that can mean a rule of the coin. Those cost nothing, and the AI must not build them into the game. */
export const soundsLikeRule = (text: string, symbol: string) => text.trim().length >= 8 && new RegExp(`\\b(?:coins?|tokens?|prizes?|rewards?|contests?|tournaments?|leaderboard|burn|earns?|pays?|discount|holders?|${symbol.toLowerCase().replace(/[^a-z0-9]/g, '') || 'coin'})\\b`).test(text.toLowerCase())

// ---- The plan --------------------------------------------------------------------------------

const extra = (r: PlanRow) => (r.care || r.by ? ` ${[r.care && `${CARE[r.care].name} work`, r.by && `by ${MAKER[r.by]}`].filter(Boolean).join(' ')}.`.replace(/ by/, r.care ? ' by' : ' By') : '')
const spent = (r: PlanRow) => (r.spent > 0 ? ` ${money(r.spent)} went into it so far.` : '')
/** The line below the name of a card: what it can cost and what it waits for. */
export function rowLine(r: PlanRow, v: Pick<PlanView, 'now' | 'next' | 'build'>, now: number): string {
  const most = `At most ${money(r.most)}.`
  if (r.idea && (r.state === 'waits' || r.state === 'now')) return `An idea of the AI. ${r.idea} ${rowLine({ ...r, idea: undefined }, v, now)}`
  switch (r.state) {
    case 'now': return v.now!.queued ? `It ${startsLine(v.now!.line)}. At most ${money(v.now!.most)}.` : `The AI works on it now. ${money(v.now!.spent)} of ${money(v.now!.most)} spent.`
    case 'look': return 'It is ready and waits for you.'
    case 'out': return 'Left out.'
    case 'stuck': return `${r.why ?? 'It did not work out.'}${spent(r)}`
    case 'done': return `In the game.${r.spent > 0 ? ` It cost ${money(r.spent)}.` : ''}`
  }
  const next = v.next?.id === r.id ? v.next : null
  if (!next) return `${most}${extra(r)}`
  return `${nextLine(next, most, v.build, now)}${extra(r)}`
}
function nextLine(n: Next, most: string, build: Build, now: number): string {
  // What went into it already is off the sum.
  if (n.go) return `Next. At most ${money(n.budget)}.`
  switch (n.why) {
    case 'money': return `${most} It starts when ${money(n.missing)} more in trading fees is there.`
    case 'paused': return `Next, when you go on building. ${most}`
    case 'look': return `Next, when you have looked at the new version. ${most}`
    case 'day': return `Next. It starts in ${span(n.until - now)}, because of your limit of ${money(build.daily ?? 0)} a day.`
    case 'retry': return `It did not work out. The AI tries again in ${span(n.until - now)}.`
    case 'limit': return `It can cost ${money(n.most)}, and your limit is ${money(build.daily ?? 0)} a day. Waiting does not help: raise the limit or make it smaller.`
  }
}

/** Steps at the end that nobody has touched stand in one line, so that a plan is short before somebody works with it. */
export function folded(v: Pick<PlanView, 'rows' | 'next' | 'steps'>): { shown: PlanRow[]; rest: PlanRow[]; done: PlanRow[] } {
  const done = v.rows.filter((r) => r.state === 'done'), open = v.rows.filter((r) => r.state !== 'done')
  const plain = (r: PlanRow) => r.state === 'waits' && !r.own && !r.by && !r.care && r.id !== v.next?.id && r.most === v.steps.find((s) => s.id === r.id)?.cost
  let at = open.length
  while (at > 0 && plain(open[at - 1]!)) at--
  return open.length - at < 2 ? { shown: open, rest: [], done } : { shown: open.slice(0, at), rest: open.slice(at), done }
}
const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six']
export const number = (n: number) => NUMBERS[n] ?? String(n)
export const namesOf = (rows: PlanRow[]) => { const t = rows.map((r, i) => (i ? r.name.charAt(0).toLowerCase() + r.name.slice(1) : r.name)).join(', '); return t }

/** Where a card goes when it moves by one, among those that can move. Null: it is there already. */
export function moveBy(v: PlanView, id: string, by: 1 | -1): Action | null {
  const rows = v.rows.filter((r) => !v.busy.includes(r.id) && !v.done.includes(r.id) && !v.steps.some((s) => s.starter && s.id === r.id)), i = rows.findIndex((r) => r.id === id)
  if (i < 0 || !rows[i + by]) return null
  return { do: 'move', id, before: by < 0 ? rows[i - 1]!.id : rows[i + 2]?.id ?? null }
}
export const canMove = (v: PlanView, r: PlanRow) => !v.busy.includes(r.id) && r.state !== 'done' && !v.steps.some((s) => s.starter && s.id === r.id)

// ---- How it gets built ----------------------------------------------------------------------------

const lockNote = (locks: Lock[]) => (locks.every((l) => LOCKS[l.on].held) ? 'We compare it before and after every change.' : 'Only the AI watches this one.')
/** The lock in a sentence: "the controls", or what the creator wrote. names: what the numbers of this game are called. */
export const lockName = (l: Lock, names: Readonly<Record<string, string>> = {}) => (l.on === 'number' ? names[l.key] ?? l.key : 'key' in l ? l.key : l.on === 'points' ? 'the points a run can bring' : LOCKS[l.on].line)

export type HowForm = 'grow' | 'live' | 'ai' | 'repair' | 'locks' | 'tests'
export const USUAL_WAY = 'The AI builds by itself, and players get every version that passes its tests.'
export const FORMS: Record<HowForm, { title: string; about: string }> = {
  grow: { title: 'The world grows', about: 'What the AI adds by itself when the plan is done.' },
  live: { title: 'New versions', about: 'When players get them, and whether you look first.' },
  ai: { title: 'The AI', about: 'Which one builds, how carefully, and a limit a day.' },
  repair: { title: 'Repairs', about: 'When bugs are fixed, and what that may cost.' },
  locks: { title: 'Leave alone', about: 'What the AI must not change.' },
  tests: { title: 'Your tests', about: 'What must be true in every version.' },
}
/** One sentence for every choice that was made. Nothing chosen: none. */
export function howLines(v: Pick<PlanView, 'build' | 'tests'>, names: Readonly<Record<string, string>> = {}): { form: HowForm; line: string }[] {
  const b = v.build, out: { form: HowForm; line: string }[] = []
  const say = (form: HowForm, keys: (keyof Build)[]) => { const has = keys.filter((k) => b[k] !== undefined); if (has.length) out.push({ form, line: saidRules(b, Object.fromEntries(has.map((k) => [k, b[k]]))) }) }
  say('grow', ['grow']); say('live', ['first', 'live']); say('ai', ['by', 'care', 'daily']); say('repair', ['repair'])
  const locks = b.locks ?? [], bad = v.tests.filter((t) => t.ok === false).length, open = v.tests.filter((t) => t.ok === null).length
  if (locks.length) out.push({ form: 'locks', line: locks.length > 3 ? `The AI leaves ${locks.length} things alone.` : `The AI leaves this alone: ${list(locks.map((l) => cut(lockName(l, names), 40)))}.` })
  if (v.tests.length) {
    const all = v.tests.length === 1 ? 'Your test' : `Your ${number(v.tests.length).toLowerCase()} tests`
    out.push({ form: 'tests', line: bad ? `${bad === v.tests.length ? all : `${number(bad)} of your ${v.tests.length} tests`} ${bad === 1 ? 'does' : 'do'} not hold yet.` : open ? `${all} ${v.tests.length === 1 ? 'is' : 'are'} tried with the next version.` : `${all} ${v.tests.length === 1 ? 'holds' : 'hold'}.` })
  }
  return out
}
/** What the world waits for, in one sentence for its creator. */
export function growLine(g: PlanView['grow'], now: number): string {
  const w = g.waits
  if (!w) return 'The AI is about to decide what comes next.'
  const left = w.missing ?? 0
  switch (w.why) {
    case 'off': return 'The AI adds nothing by itself.'
    case 'plan': return 'What is on the plan comes first. After that the AI adds to the world by itself.'
    case 'bugs': return 'A bug has to be repaired first. Nothing is built on top of a fault.'
    case 'money': return `The AI thinks of something new when ${money(left)} more in trading fees is there.`
    case 'players': return `The AI thinks of something new after ${left === 1 ? 'one more run' : `${left} more runs`}, so that it can see how the game is played.`
    case 'time': return `The AI thinks of something new in ${span((w.until ?? now) - now)}.`
    case 'rest': return `Two ideas in a row did not work out, so the AI takes a break and goes on in ${span((w.until ?? now) - now)}.`
    case 'stopped': return 'Three ideas in a row did not work out, so the AI has stopped. Put something on the plan yourself, and it goes on after that.'
    case 'full': return 'The game is as large as it can be. The AI only repairs it now.'
    case 'limit': return 'Your limit a day is too low for a new part of the world.'
  }
}
export const BECAME: Record<PlanView['grow']['parts'][number]['state'], string> = { waits: 'On the plan', live: 'In the game', failed: 'Did not pass its tests', down: 'Taken out again', no: 'Left out' }
export { isOwn, MEASURES }
