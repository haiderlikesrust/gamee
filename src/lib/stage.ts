import type { TemplateId } from './types'
import { ideaFor, twistsFor } from './stage-ideas'
import { STAGE_SHOTS } from './stage-shots'
import { asNoun, lookOf, marks } from './stage-words'

// The stage of the create page: footage of the game a coin starts from, in the light its description speaks of.
// Free words and lists only, no model reads anything here. Safe in the browser.
// stage-words.ts reads a text, stage-ideas.ts has the ideas and twists, stage-shots.ts the footage that is there.

export const TIMES = ['day', 'dusk', 'night'] as const
export const WEATHERS = ['clear', 'snow', 'rain', 'fog'] as const
export type StageTime = (typeof TIMES)[number]
export type StageWeather = (typeof WEATHERS)[number]

export interface StageLook {
  template: TemplateId
  time: StageTime
  weather: StageWeather
  /** A colour somebody asked for, in one word. No footage has it, so it is only told about. */
  tint?: string
}

/** From 0 to 1 of the width and the height of a picture. */
export type Point = readonly [x: number, y: number]
/** The four corners of a billboard: top left, top right, bottom right, bottom left. */
export type Corners = readonly [Point, Point, Point, Point]

export interface StageShot {
  template: TemplateId
  time: StageTime
  weather: StageWeather
  /** All of these are addresses below /brand. Wide, for a computer. */
  film: string
  /** The same film for a small or slow screen. */
  small: string
  /** Upright, for a phone. */
  tall: string
  /** The first picture of the wide film. */
  picture: string
  /** The first picture of the upright film. Left out: the wide one is cut. */
  tallPicture?: string
  /** Where a still billboard stands in the wide picture, for the whole film. Null when there is none, or it moves. */
  sign: Corners | null
  /** The same in the upright film. */
  tallSign?: Corners | null
}

/** game: names what is played. The others name what the light and the sky are like. */
export type MarkKind = 'game' | 'time' | 'weather' | 'colour'
/** From and to are places in the text as it was typed, to is behind the last letter. In order, and none overlap. */
export interface Mark { from: number; to: number; kind: MarkKind; /** For kind game: the game the word speaks for. It only lights up while that one is shown. */ game?: TemplateId }

/** missing: words of the text, as short as "pink" or "a dragon", that the look cannot show whatever footage there is. */
export interface Heard { look: StageLook; missing: string[] }

export interface Idea { hero: string; place: string; twist: string; /** All three as one description. */ text: string }
/** What somebody holds while the others change. */
export type Held = Partial<Pick<Idea, 'hero' | 'place' | 'twist'>>
/**
 * seed: any text, such as "Midnight Noodle 3". The same one always gives the same idea.
 * held: what stays. A held part can be of any idea, so every hero, place and twist has to read well together.
 * template: only ideas of this game, for somebody who chose the one it starts from.
 */
export type IdeaFor = (seed: string, held?: Held, template?: TemplateId) => Idea
/** Four to six of them, the best first. None that the text has already, none that this game cannot have, none about coins. */
export type TwistsFor = (template: TemplateId, text: string) => Twist[]
/** One tap adds the sentence to the description, the way it stands here. */
export interface Twist { id: string; label: string; sentence: string }

export { asNoun, ideaFor, lookOf, marks, twistsFor }

// ---- Which footage to show ---------------------------------------------------

const near = (shot: StageShot, look: StageLook) => (shot.weather === look.weather ? 4 : shot.weather === 'clear' ? 1 : 0) + (shot.time === look.time ? 2 : shot.time === 'day' ? 0.5 : 0)

/** The nearest footage of this game, never of another one. Null when there is none at all. */
const clipOf = (template: TemplateId): StageShot => ({ template, time: 'day', weather: 'clear', film: `/brand/clips/${template}.mp4`, small: `/brand/clips/${template}-small.mp4`, tall: `/brand/clips/${template}-small.mp4`, picture: `/brand/clips/${template}.webp`, sign: null })
export function shotFor(look: StageLook, shots: readonly StageShot[] = STAGE_SHOTS): StageShot | null {
  const own = shots.filter((s) => s.template === look.template)
  // A game without a shot shows its clip of the home page, never the footage of another game.
  if (!own.length) return clipOf(look.template)
  return own.reduce<StageShot | null>((best, s) => (!best || near(s, look) > near(best, look) ? s : best), null)
}

/** What a shot shows of the look. A word whose wish it does not show must not light up. */
export const shows = (shot: StageShot | null, look: StageLook) => ({ time: !!shot && shot.time === look.time, weather: !!shot && shot.weather === look.weather })

/** The game whose picture stands on the stage. Lost: it could not be fetched. Null: none so far. */
export type Pictured = TemplateId | 'lost' | null
/** What the page says about the picture. It never calls something a preview that is not there. */
export const previewLine = (template: TemplateId, shown: Pictured) => (shown === template ? 'A preview, not the finished game.' : shown === 'lost' ? 'The preview did not load.' : 'The preview is on its way.')
