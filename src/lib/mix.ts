import type { TemplateId } from './types'

// A game that mixes two of ours. It starts from the main one and brings parts of the second. There is no list of pairs
// that are built: the AI does the mixing. What is here is the words for the page, what the second half has to bring, and
// how well a pair is expected to go. Read from the prompt alone, see ai/mix-read.ts. For the builder, see ai/second.ts.

/** What a prompt mixes. main leads: its rules, its look, its rooms. */
export interface Mix {
  main: TemplateId
  second: TemplateId
  /** The creator said "only the first". The page can still offer the way back, and nothing else sees a second game. */
  only?: true
  /** They put the other one first, by a press or with the base they chose. So it is not how the text was read. */
  turned?: true
  fit: MixFit
  /** The words that speak of each half, for the page and for tests. Text of a stranger. */
  words?: { main: string; second: string }
}
/** What the creator pressed on that line. It only counts while the prompt still mixes this pair, so it can never go stale: see mixFor(). */
export interface MixChoice { lead: TemplateId; only?: boolean }

/** The second game that is built in, or null: no mix, or only the first. */
export const secondIn = (mix: Mix | undefined): TemplateId | null => (mix && !mix.only ? mix.second : null)

// ---- How well a pair is expected to go ------------------------------------------------------------

/** well: both have a player who moves alike, or the second needs only things the first has. some: it works in a small form. little: the first has hardly a place for it. */
export type MixFit = 'well' | 'some' | 'little'

/**
 * For each main game the second ones that go well and so so. What is in neither is "little". An expectation from the engine
 * parts and the players of each game, and no test result. It warns, and never hides or refuses a choice.
 */
const FITS: Partial<Record<TemplateId, [well: TemplateId[], some: TemplateId[]]>> = {
  fps: [['slasher', 'runner', 'royale'], ['racer', 'dash', 'towers', 'puzzle', 'cards']],
  slasher: [['fps', 'runner'], ['royale', 'dash', 'towers', 'puzzle', 'cards']],
  racer: [['fps', 'carball'], ['slasher', 'runner', 'royale', 'dash', 'towers', 'puzzle', 'cards']],
  motorsport: [['racer'], ['fps', 'carball']],
  // The race and the guns are in it already, so a second game adds little.
  gunrace: [[], ['motorsport', 'racer', 'fps', 'carball']],
  boatrace: [[], ['racer', 'motorsport', 'carball']],
  planerace: [[], ['racer', 'motorsport', 'boatrace']],
  bikerace: [[], ['racer', 'motorsport', 'carball']],
  hunt: [[], ['fps', 'slasher', 'royale']],
  runner: [['fps', 'slasher', 'dash', 'puzzle'], ['racer', 'royale', 'towers', 'blocks', 'cards']],
  royale: [['fps'], ['slasher', 'racer', 'runner', 'towers', 'blocks', 'cards']],
  dash: [['runner'], ['fps', 'slasher', 'racer', 'puzzle', 'football', 'cards']],
  towers: [['cards'], ['fps', 'slasher', 'blocks', 'puzzle']],
  blocks: [['slasher', 'runner', 'towers'], ['fps', 'racer', 'royale', 'puzzle']],
  puzzle: [['cards'], ['slasher', 'towers']],
  carball: [['racer', 'football'], ['fps', 'royale', 'cards']],
  football: [['carball'], ['fps', 'slasher', 'cards']],
  cards: [['towers', 'puzzle'], ['slasher']],
}
/** A game that came later and is not in the table is "some". */
export function fitOf(main: TemplateId, second: TemplateId): MixFit {
  const row = FITS[main]
  return !row || !FITS[second] ? 'some' : row[0].includes(second) ? 'well' : row[1].includes(second) ? 'some' : 'little'
}

/** How they are drawn, where that is not the soft look. A test holds it against the manifests. */
const LOOKS: Partial<Record<TemplateId, 'real' | 'blocky'>> = { fps: 'real', royale: 'real', carball: 'real', football: 'real', motorsport: 'real', gunrace: 'real', boatrace: 'real', planerace: 'real', bikerace: 'real', hunt: 'real', blocks: 'blocky' }
/** A game has one look, and that is the one of the game that leads. */
export const looksDiffer = (a: TemplateId, b: TemplateId) => LOOKS[a] !== LOOKS[b]

/** For comparing two choices. */
export const choiceKey = (c: MixChoice | undefined) => (c ? `${c.lead}${c.only ? ' only' : ''}` : '')

// ---- The words for it -----------------------------------------------------------------------------

/** lead: at the start of a sentence. part: behind "parts of" and behind "only". */
const NAMES: Partial<Record<TemplateId, { lead: string; part: string }>> = {
  fps: { lead: 'Shooter', part: 'the shooter' },
  slasher: { lead: 'Sword fighting game', part: 'the sword fighting game' },
  racer: { lead: 'Racing game', part: 'the racing game' },
  motorsport: { lead: 'Realistic racing game', part: 'the realistic racing game' },
  gunrace: { lead: 'Armed race', part: 'the armed race' },
  boatrace: { lead: 'Boat race', part: 'the boat race' },
  planerace: { lead: 'Plane race', part: 'the plane race' },
  bikerace: { lead: 'Motorbike race', part: 'the motorbike race' },
  hunt: { lead: 'Hunting game', part: 'the hunt' },
  runner: { lead: 'Jumping game', part: 'the jumping game' },
  royale: { lead: 'Battle royale', part: 'the battle royale' },
  dash: { lead: 'Endless runner', part: 'the endless runner' },
  towers: { lead: 'Tower defence', part: 'the tower defence' },
  blocks: { lead: 'Block world', part: 'the block world' },
  puzzle: { lead: 'Puzzle game', part: 'the puzzle game' },
  carball: { lead: 'Car football', part: 'the car football' },
  football: { lead: 'Football game', part: 'the football game' },
  cards: { lead: 'Card game', part: 'the card game' },
}
export const mixName = (id: TemplateId) => NAMES[id] ?? { lead: 'Game', part: 'the second game' }
/** "Racing game with parts of the shooter" */
export const mixLine = (m: Pick<Mix, 'main' | 'second'>) => `${mixName(m.main).lead} with parts of ${mixName(m.second).part}`
/** What is said when a pair is expected to be hard, or null. */
export function mixWarning(m: Pick<Mix, 'main' | 'second' | 'fit'>): string | null {
  if (m.fit === 'well') return null
  const { part } = mixName(m.second)
  if (m.fit === 'some') return `These two play differently, so expect a small part of ${part}.`
  return `There is little room for ${part} in this one, so expect only a hint of it.${fitOf(m.second, m.main) !== 'little' ? ' The other way round has more room.' : ''}`
}
