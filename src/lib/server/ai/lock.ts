import { asSentence, BRIEF_LIMITS, isEmpty, type Ask, type Brief } from '../../brief'
import { aboutOf, isMeant, openIn, wishText, type About, type Open, type Wish } from '../../lock'
import { mixName } from '../../mix'
import { TEMPLATES, type Draft, type GamePlan } from '../../types'
import { kvGet, kvSet } from '../db'
import { env } from '../env'
import { fail } from '../http'
import { HOUR, hit } from '../rate'
import { askedBefore, askFor, type Start } from './ask'
import { madeHere, type Made } from './ask/can'
import { paidIn } from './read/prompt'
import { missingKind } from './ask/kinds'
import { promisesIn, wishesAbout, wishesOf, withLocks } from './ask/locks'
import { templateManifest } from './plan'

// The lock of a launch, on the server. It works everything out again from the text itself and believes nothing that a
// page claims. What a model read in the same text before counts as well. A model that is down opens nothing, because
// the words are read in any case, and it keeps nobody out, because every question has an answer.

/** What was read in a description, with everything that has to be settled before a launch. */
export async function askWithLocks(prompt: string, start: Start, o: { mayUseModel: boolean; /** The rest of the launch. Read by its words only. */ about?: About }): Promise<Ask> {
  const missing = await missingKind(prompt)
  // As long as nobody knows what it starts from, the questions of a model would be about the wrong game. It is asked after that.
  const ask = await askFor(prompt, start, { mayUseModel: o.mayUseModel && !(missing && !start.close) })
  const made = madeHere(templateManifest(start.template))
  return { ...withLocks(ask, prompt, { asks: askedBefore(prompt), about: o.about, made, paid: paidIn(prompt, made.moments, made.without) }), ...(missing && { missing }) }
}

/** The base from the plan, as the questions want it. */
export const startOf = (plan: Pick<GamePlan, 'template' | 'fit' | 'chosen' | 'mix'>): Start => ({ template: plan.template, close: !!plan.chosen || plan.fit === 'good', ...(plan.chosen && { chosen: true }), ...(plan.mix && (plan.mix.only ? { leftOut: plan.mix.second } : { second: plan.mix.second })) })

/** Lines the AI would have to build and cannot. made: the game it builds them in. A line the creator says is meant another way is fine, and so are words of the description (`said`) once they are settled there. */
export function openLines(brief: Pick<Brief, 'game' | 'must' | 'not'>, lines = [brief.game, ...brief.must.map((m) => m.text)], said = '', made?: Made): Open[] {
  const settled = (w: Wish) => brief.not.some((n) => n.id === w.id && n.how) && w.quotes.every((q) => said.toLowerCase().includes(q.toLowerCase()))
  return lines.flatMap((line) => wishesOf(line, true, made).filter((w) => !isMeant(w.id, w.quotes, brief.not) && !settled(w)).map((w): Open => {
    const quote = wishText(w.quotes)
    return { code: 'open_line', id: w.id, short: 'A line of the brief cannot be built.', text: `“${quote}” stands in the brief and cannot be built. ${w.says} Write that line another way or take it out.` }
  }))
}

/** A change request is paid work, so what cannot be built is said before the job and not after it. The whole text at once, because "I did not mean it that way" counts for the whole text. */
export function openRequest(text: string, not: Brief['not'], made?: Made): Open | undefined {
  const wishes = wishesOf(text, false, made).filter((w) => !isMeant(w.id, w.quotes, not))
  return wishes[0] && { code: 'open_line', id: wishes[0].id, short: 'This cannot be built.', text: `${wishes.map((w) => `“${wishText(w.quotes)}”: ${w.says}`).join(' ')} Ask for something else instead. Nothing was spent.` }
}

/** Wishes for the build steps and rules in words that are written after the launch. One that stood there before stays, because its creator does not write it now. */
export function checkAdded(before: Pick<About, 'wishes' | 'rules'>, next: Pick<About, 'wishes' | 'rules'>, made?: Made) {
  const added = (was: string[], now: string[]) => now.filter((text) => !was.includes(text))
  const [w] = wishesAbout({ name: '', description: '', wishes: added(before.wishes, next.wishes), rules: added(before.rules, next.rules) }, made)
  if (w) fail(409, 'open_line', `“${wishText(w.quotes)}” in ${w.where!.includes('wishes') ? 'your wish for a build step' : 'your rule'} cannot be built. ${w.says} Write it another way.`)
}

/**
 * What players read beside a game must not promise money that nobody pays. lines: what it is, and its text. before: what
 * stood there already. meant: the creator says that it is no promise. Returns those words, and the admin page shows them.
 */
export function checkPromises(lines: [what: string, text: string][], { before = [], made, meant = false }: { before?: string[]; made?: Made; meant?: boolean } = {}): string[] {
  return lines.filter(([, text]) => text && !before.includes(text)).flatMap(([what, text]) => promisesIn(text, /^The (?:name|badge)/.test(what), made).flatMap((w) => {
    if (!meant) fail(409, 'open_line', `${what} does not work. “${wishText(w.quotes)}” is a promise that nobody keeps. ${w.says}`)
    return w.quotes
  }))
}

/** Words about money in the public texts of a coin whose creator said that they are no promise. */
export interface MeantNote { at: number; quotes: string[] }
export function noteMeant(gameId: string, quotes: string[]): void {
  if (quotes.length) kvSet(`meant:${gameId}`, { at: Date.now(), quotes: [...new Set([...quotes, ...(kvGet<MeantNote>(`meant:${gameId}`)?.quotes ?? [])])].slice(0, 10) } satisfies MeantNote)
}
/** After checkLock() every promise that is still there is one its creator does not mean as one. */
export const promisesOf = (draft: Parameters<typeof aboutOf>[0], made?: Made) => wishesAbout(aboutOf(draft), made).flatMap((w) => (w.promise ? w.quotes : []))

/** What took the place of a wish in the creator's own words has to be possible too. */
const impossible = (n: Brief['not'][number], made: Made) => n.how === 'instead' && n.id !== 'kind' && !!n.instead && wishesOf(n.instead, true, made).length > 0

const refuse = ([first]: Open[]) => { if (first) fail(409, first.code, first.text) }

/** Refuses a launch that would promise a game nobody can build. Returns the brief that is kept: with it, or because of it, the builder and the studio know what was settled. */
export async function checkLock(draft: Pick<Draft, 'prompt' | 'start' | 'brief'> & Partial<Draft>, plan: GamePlan, wallet: string): Promise<Brief | undefined> {
  const made = madeHere(templateManifest(plan.template))
  const brief: Brief = { game: '', must: [], never: [], coins: [], ...draft.brief, not: (draft.brief?.not ?? []).filter((n) => n.id !== 'kind' && !impossible(n, made)) }
  const about = aboutOf(draft)
  const verdict = async (mayUseModel: boolean) => {
    const ask = await askWithLocks(draft.prompt, startOf(plan), { mayUseModel, about })
    refuse(openIn(ask, { start: draft.start, not: brief.not }))
    return ask
  }
  let ask = await verdict(false)
  refuse(openLines(brief, undefined, [draft.prompt, ...Object.values(about).flat()].join('\n'), made))
  // Nobody has read this text with more than words yet, for example because it was written before they signed in.
  if (env().AI_MODE === 'openrouter' && !askedBefore(draft.prompt).length && hit(`ask-model:wallet:${wallet}`, 8, HOUR) === 0) ask = await verdict(true)
  const { missing } = ask
  if (missing?.why === 'kind' && draft.start) brief.not.unshift({ wish: missing.wish.slice(0, BRIEF_LIMITS.line), id: 'kind', how: 'instead', instead: asSentence(TEMPLATES[draft.start].name) })
  brief.not = brief.not.slice(0, BRIEF_LIMITS.not)
  // The description still speaks of the half they have left out on the page, and the AI reads all of it.
  if (plan.mix?.only) { const out = `Parts of ${mixName(plan.mix.second).part}.`; brief.never = [out, ...brief.never.filter((l) => l !== out)].slice(0, BRIEF_LIMITS.never) }
  return isEmpty(brief) ? undefined : brief
}
