import type { GameCard, JobKind, MilestoneId } from './types'

// What the page "Building now" gets. Everybody may read it, so every field is named here one by one. It never has what the
// creator asked for in his own words, what the AI says while it works, what a single call cost, a key or a line of code.

export type BuildGame = Pick<GameCard, 'slug' | 'mint' | 'name' | 'symbol' | 'logo' | 'cover'>
/** A picture that the test player took of one version. 960 x 540, kept as long as the version. */
export interface BuildPicture { n: number; src: string }

/** The four steps of every build. They follow from the job and from two fixed lines in its events, never from free text. */
export const BUILD_STEPS = ['read', 'write', 'test', 'live'] as const
export type BuildStep = (typeof BUILD_STEPS)[number]
/** One thing that happened in this build. text is always one of our own sentences. */
export interface BuildLine { id: number; at: number; tone: 'info' | 'good' | 'bad'; text: string }

export interface LiveBuild {
  id: string
  game: BuildGame
  kind: JobKind
  milestone: MilestoneId | null
  /** One sentence of ours: what the AI works on. */
  what: string
  startedAt: number
  /** Seconds that builds of this kind usually take. Null: too few so far to say it. */
  takes: number | null
  step: BuildStep
  /** The newest last, eight at most. */
  lines: BuildLine[]
  /** What players see now. The picture after it comes when the version is live, never before. */
  before: BuildPicture | null
}
/** Paid for and in line. */
export interface NextBuild { id: string; game: BuildGame; what: string; ahead: number; /** Seconds. */ starts: number | null }
/** A version that reached players, with the picture of the one before it. */
export interface DoneBuild { id: string; game: BuildGame; kind: JobKind; milestone: MilestoneId | null; what: string; at: number; /** Seconds the AI worked on it. */ took: number | null; before: BuildPicture | null; after: BuildPicture | null }

export interface Building {
  now: LiveBuild[]
  next: NextBuild[]
  done: DoneBuild[]
  /** Building stands still on the whole site. */
  paused: boolean
}
