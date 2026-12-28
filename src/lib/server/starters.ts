import { statSync } from 'node:fs'
import path from 'node:path'
import { PRACTICE } from '../try'
import { TEMPLATES, type TemplateId } from '../types'
import { templatesOnDisk } from './ai/templates'
import { stepsOf, type Step } from './steps'

// The finished games a coin can start from. They have no coin, no players and no numbers of their own, so a page
// that shows one says so: a game to start from, free to try. Home, explore, /try and the create page all use this
// list. A kind is on it when its folder in games/templates is complete, and nothing here names one.

/** Silent play of the real game, recorded by its bot with: npm run clips. */
export interface Clip {
  /** 1280x640. */
  wide: string
  /** The same for phones, half as wide. */
  small: string
  /** The first picture of the clip. Show it until the clip plays, and in its place for people who want less motion. */
  still: string
  /** All sizes of it that are there, smallest first, for a page that picks the one that fits. */
  steps?: Step[]
}

export interface Starter {
  id: TemplateId
  name: string
  /** One line about how it plays. */
  blurb: string
  cover: string
  /** Null until one was recorded. Show the cover then. */
  clip: Clip | null
  /** The game itself in a full window. Free, without a wallet. */
  tryPath: string
  /** The create page, with this game already chosen. */
  createPath: string
}

/** Where a clip lies below public/. The script writes there. */
export const clipFiles = (id: TemplateId): Omit<Clip, 'steps'> => ({ wide: `/brand/clips/${id}.mp4`, small: `/brand/clips/${id}-small.mp4`, still: `/brand/clips/${id}.webp` })

const isThere = (file: string) => !!statSync(path.join(process.cwd(), 'public', file), { throwIfNoEntry: false })?.size

function starter(id: TemplateId): Starter {
  const clip = clipFiles(id), there = Object.values(clip).every(isThere), steps = there ? stepsOf(`/brand/clips/${id}`) : []
  return { id, ...TEMPLATES[id], clip: there ? { ...clip, ...(steps.length && { steps }) } : null, tryPath: `/try/${id}`, createPath: `/create?start=${id}` }
}

/** Every game a coin can start from right now. Asked every time, so a new one counts without a restart. */
export const starters = (): Starter[] => templatesOnDisk().map(starter)

/** The one with this id, whatever stood in the address. */
export function starterOf(id: unknown): Starter | null {
  const found = templatesOnDisk().find((t) => t === id)
  return found ? starter(found) : null
}

const bare = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/^the(?=.)|(?:coin|token)$/g, '')
const OURS = new Set(Object.values(TEMPLATES).map((t) => bare(t.name)))

/** Why a new coin cannot be called this, or null. It would stand next to a game of ours that says it has no coin, or be the coin people think they have practiced with. */
export function starterClash(name: string, symbol: string): { code: 'bad_name' | 'bad_symbol'; text: string } | null {
  if (OURS.has(bare(name))) return { code: 'bad_name', text: `“${name}” is one of our own games to start from, and those have no coin. Give your coin a name of its own.` }
  return bare(symbol) === bare(PRACTICE) ? { code: 'bad_symbol', text: `${PRACTICE} is what the coins are called that people try our games with, and those are not real. Pick another ticker.` } : null
}
