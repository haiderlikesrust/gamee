import type { Missing } from '../../../lock'
import type { TemplateId } from '../../../types'
import { GENRES, negatedIn } from '../genres'
import { A_KIND, hitsSaid, isUnread, kindSaid, modelFoundNone, planFor, playedBy } from '../plan'
import { folderProblem, templatesOnDisk } from '../templates'
import { kindFor } from './bank'

// Whether one of our games is the kind that was described. When none is, nothing is picked quietly: the creator hears
// what we understood, that it is not possible yet, and which games come closest. A new folder in games/templates ends
// the refusal for its kind, because this always asks what is there right now.

/** From the nearest neighbour to the farthest. */
export function closestTo(want: TemplateId, ready: readonly TemplateId[]): TemplateId[] {
  const seen = new Set([want])
  // A set also visits what is added while it is walked.
  for (const id of seen) for (const n of GENRES[id].near) seen.add(n)
  return [...new Set([...[...seen].filter((id) => ready.includes(id)), ...ready])]
}

/** "eeee e ee e" and "asdf asdf" are not a description, whatever a model makes of them. */
function saysLittle(prompt: string): boolean {
  // A sign of Chinese or Japanese is a word of its own.
  if ((prompt.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu) ?? []).length >= 4) return false
  return new Set((prompt.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((w) => new Set(w).size > 1)).size < 2
}

const short = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 3).replace(/\s+\S*$/, '')}...`)
const NOTHING = 'We cannot tell yet what the player does in this game.'
/** Japanese, Turkish or Polish is no reason to ask for another sentence. */
const UNREAD = 'We could not tell from single words what the player does in this game.'

/**
 * The words that speak of a kind, when its own name in our list would be a surprise: "hide and seek" is in the drawer of the
 * horror games. first: kinds of ours that the text speaks of as well, which are nearer than the neighbours of that drawer.
 */
function inTheirWords(prompt: string, kind: TemplateId, noun: string): { words: string | null; first: TemplateId[] } {
  const { text, hits } = hitsSaid(prompt), isNegated = negatedIn(text, hits), wanted = hits.filter((h) => !isNegated(h)), ready = templatesOnDisk()
  const own = wanted.filter((h) => h.side === kind).sort((a, b) => Number(b.name) - Number(a.name) || (b.end - b.at) - (a.end - a.at))[0], said = own ? text.slice(own.at, own.end).trim() : null
  // "Get stronger" or "my own song" is a hint and no kind of game. Then our name for it says more.
  const words = own?.name || (said && A_KIND.test(said)) ? said : null
  const stems = (s: string) => (s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !['game', 'games', 'with', 'and', 'the'].includes(w)).map((w) => w.slice(0, 4))
  return { words: !words || stems(words).some((s) => stems(noun).includes(s)) ? null : words, first: [...new Set(wanted.flatMap((h) => ready.filter((t) => t === h.side)))] }
}

/** Null when one of our games is what was described. Reads words, and what a model has said about this text before. Never costs anything. */
export async function missingKind(prompt: string): Promise<Missing | null> {
  const ready = templatesOnDisk()
  const said = kindSaid(prompt)
  if (!said.found && saysLittle(prompt)) return { why: 'nothing', wish: '', says: NOTHING, close: closestTo('runner', ready) }
  const plan = await planFor(prompt, { mayUseModel: false })
  const ours = playedBy(said.template)
  // The words name a kind that is none of ours. A model that calls it a good match all the same does not count.
  const another = said.other !== null || (said.alone && !ours)
  // Which of the two is meant is no question: both are, and the page says which one leads.
  if (plan.mix && !another) return null
  if (plan.fit === 'good' && !another) return null
  const noneOfOurs = modelFoundNone(prompt)
  const fits = ours !== null && plan.template === ours
  if (fits && !noneOfOurs && (said.clear || (said.own && said.alone))) return null
  const close = closestTo(said.other || !said.own ? plan.template : said.template, ready)
  if ((said.clear || said.own) && !ours) {
    const { noun } = kindFor(said.template, prompt)
    // The files are there and did not run: it was possible before, and will be again.
    const broken = folderProblem(said.template) === null
    const { words, first } = inTheirWords(prompt, said.template, noun)
    if (words && !broken) return { why: 'kind', wish: words, says: `${/ games?$/.test(words) ? `${/^[aeiou]/.test(words) ? 'An' : 'A'} ${words.replace(/s$/, '')}` : `${/^[aeiou]/.test(words) ? 'An' : 'A'} “${words}” game`} is not possible on Ploot yet.`, close: [...new Set([...first, ...close])] }
    return { why: 'kind', wish: noun, says: broken ? `${noun} is not possible right now, because our starting game for it does not run.` : `${noun} is not possible on Ploot yet.`, close }
  }
  if (said.other) return { why: 'kind', wish: said.other, says: `A game like “${said.other}” is not possible on Ploot yet.`, close }
  if (noneOfOurs) return { why: 'kind', wish: short(prompt.replace(/\s+/g, ' ').trim(), 120), says: 'None of the games we can build today plays like this.', close }
  const unread = isUnread(prompt) && { unread: true as const }
  if (said.found) return { why: 'unclear', wish: '', says: 'We are not sure which of our games this is.', close, ...unread }
  return { why: 'nothing', wish: '', says: unread ? UNREAD : NOTHING, close, ...unread }
}
