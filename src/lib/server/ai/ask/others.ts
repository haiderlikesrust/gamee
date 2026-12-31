import type { Note } from '../../../brief'
import type { TemplateId } from '../../../types'
import { cannotIn } from './can'
import { mixLine, mixName } from '../../../mix'
import { negatedIn } from '../genres'
import { isOneGame } from '../mix-read'
import { besideIn, hitsSaid } from '../plan'
import { templatesOnDisk } from '../templates'

// A game starts from one of ours and can take parts of a second one. Whoever names a third, or one that we do not have,
// hears that it cannot be a game of its own in there. Without this it would be gone without a word.

// The same description is read several times for one answer, and looking for all kinds is the slow part of it.
const READ = new Map<string, Note[]>()
/** What a creator said about the kind of game and what is no part of the start. Words of theirs, in small letters. */
export function leftOver(prompt: string, base: TemplateId, second?: TemplateId, out?: TemplateId): Note[] {
  const key = JSON.stringify([prompt, base, second, out]), before = READ.get(key)
  if (before) return before
  const notes = readLeftOver(prompt, base, second, out)
  if (READ.size >= 50) READ.clear()
  READ.set(key, notes)
  return notes
}
function readLeftOver(prompt: string, base: TemplateId, second?: TemplateId, out?: TemplateId): Note[] {
  const { text, hits } = hitsSaid(prompt), isNegated = negatedIn(text, hits), ready = templatesOnDisk() as string[]
  const own = [base, ...(second ? [second] : []), ...(out ? [out] : [])], ours = (t: string) => own.some((o) => o === t || isOneGame(o, t as TemplateId))
  // Dark and scary is how a game of ours can be. And "racing, shooting and sword fighting" names three without a name.
  const listed = (h: (typeof hits)[number]) => !!second && ready.includes(h.side!) && /(?: ,| and| plus|^) $/.test(text.slice(0, h.at)) && /^ (?:$|, |and |plus )/.test(text.slice(h.end))
  const named = hits.filter((h) => h.side && h.side !== 'horror' && (h.name || listed(h)) && !ours(h.side) && !isNegated(h) && !own.some((o) => hits.some((x) => x.side === o && x.at < h.end && h.at < x.end)))
  const wordsOf = (all: typeof named) => [...new Set(all.map((h) => text.slice(h.at, h.end).trim()))]
  const lacking = named.filter((h) => h.side === 'other' || !ready.includes(h.side!)), third = second ? named.filter((h) => !lacking.includes(h) && !/\d/.test(text.slice(h.at, h.end))) : []
  // "A shooter with fishing": a deed without a name counts as well, when it is one of a game that we do not have.
  const isPlace = (words: string) => new RegExp(` (?:in|at|inside|on|near|through|around|behind) (?:a |an |the |my )?(?:\\w+ )?${words}(?= )`).test(text)
  // One thing in a game is no game: "5 levels", "a tank with 200 health", "farm animals". And a borrowed name has a note of its own.
  const borrowed = cannotIn(prompt).filter((f) => f.id === 'brands').map((f) => f.quote.toLowerCase()), isThing = (words: string) => /^(?:an?|my|our|the|\d+) |^(?:tanks?|farms?|(?:\w+ )?hammers?|dj|fly|(?:\w+ )?mini ?games?|planes?|helicopters?|(?:\w+ )?miners?|spaceship|secret doors?|police chases?)$/.test(words) || borrowed.some((b) => b.includes(words))
  const lacked = [...new Set([...wordsOf(lacking), ...besideIn(prompt).filter((b) => b.kind !== 'horror' || /seek/.test(b.words)).map((b) => b.words.trim())])].filter((w) => !isPlace(w) && !isThing(w) && !new RegExp(` ${w} (?:pieces?|figures?|boards?|cards?|decks?|levels?|enem(?:y|ies)|monsters?|boats?|shops?|as cover|in the background|themed?|balls?|players?|costumes?|suits?|outfits?)(?= )`).test(text)).slice(0, 4)
  return [
    ...(third.length ? [{ wish: wordsOf(third).slice(0, 4).join(', '), says: `A game here mixes two of our games at most. This one is a ${mixLine({ main: base, second: second! }).replace(/^./, (c) => c.toLowerCase())}, and the rest can only be a small detail in it.`, id: 'more' }] : []),
    ...(lacked.length ? [{ wish: lacked.join(', '), says: `We have no game of this kind to mix in. You get ${mixName(base).part}, and the AI can only hint at the rest.`, id: 'more' }] : []),
  ]
}

/** How the finished games are seen. A game that is not in here says nothing about it. */
export const SEEN_FROM: Partial<Record<TemplateId, 'eyes' | 'behind' | 'above' | 'side'>> = {
  fps: 'eyes', royale: 'eyes', blocks: 'eyes', slasher: 'behind', runner: 'behind', dash: 'behind', racer: 'behind', motorsport: 'behind', gunrace: 'behind', boatrace: 'behind', planerace: 'behind', bikerace: 'behind', hunt: 'behind', carball: 'behind', football: 'side', towers: 'above', cards: 'above', puzzle: 'above',
}

/** Wishes about the coin that no rule, contest or lock knows. A sentence each, and no launch waits for them. */
const COIN_WISHES: [RegExp, string][] = [
  [/(?<![a-z])(?:only (?:for )?(?:the )?holders(?: (?:with|of) (?:\w+ )?[\d.,]+ ?k?m? ?(?:coins?|tokens?)?)?(?: (?:can|may) (?:play|enter|join))?|(?:for|to) holders only|holders only|token ?gat(?:ed|ing)|(?:need|have|must|has) to (?:hold|own) (?:\w+ ){0,3}(?:coins?|tokens?) to (?:play|enter|join))(?![a-z])/i, 'Everybody can play. In the next step you can give holders more score, extra lives or lower prices.'],
  [/(?<![a-z])(?:(?:every|each) \w+ (?:also )?burns? \d[\d.,]* ?%? ?(?:\w+ )?(?:coins?|tokens?|supply)|burns? \d[\d.,]* ?%? ?(?:(?:of (?:the )?)?(?:coins?|tokens?|supply) )?(?:every time|each time|when(?:ever)?|if|for (?:every|each)|per|on every|with every)(?: \w+){0,3})/i, 'Nothing in the game burns coins. The treasury can buy coins back and burn them, and you set how often in the next step.'],
  [/(?<![a-z])(?:free (?:coins?|tokens?) (?:for|to) (?:all |every |the |any )?(?:new |first |\w+ )?(?:players?|people|users|everyone|everybody|members|beginners)|(?:every )?new (?:players?|users) (?:gets?|receives?|starts? with) (?:\w+ )?(?:free )?(?:coins?|tokens?))(?![a-z])/i, 'Nobody gets coins just for coming. Players earn them by what they do in the game, and you set for what in the next step.'],
]
/** Coins for the best, called an airdrop. The contest itself is read in read/times.ts when it says how often. */
const DROPS: [RegExp, string] = [/(?<![a-z])air ?drops? (?:to|for) (?:the )?(?:top|best|winners?|fastest)(?: \d+)?(?: (?:players?|scores?|runs?))?(?![a-z])/i, 'Prizes for the best players are a contest. Add one in the next step, where you also say when it runs.']
export const coinWishNotes = (prompt: string, contest = false): Note[] => [...COIN_WISHES, ...(contest ? [] : [DROPS])].flatMap(([re, says]) => { const m = re.exec(prompt); return m && !/(?:^|[\s,])(?:no|not|never|without|don'?t)\s+(?:\w+\s+)?$/i.test(prompt.slice(0, m.index)) ? [{ wish: m[0].trim().slice(0, 160), says, id: 'rule' }] : [] })
