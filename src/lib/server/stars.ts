import { statSync } from 'node:fs'
import path from 'node:path'
import { env } from './env'
import { clipFiles, starters, type Starter } from './starters'
import { stepsOf, type Step } from './steps'

// The three games the home page shows largest: the shooter, the cars and the hunting. Their pictures come straight out
// of our own engine. Whether one of them can be played is asked here and nowhere else, from the same list as everything
// on the site: as soon as its folder in games/templates is complete, it gets its Play button, its name and its way to a
// coin, and nothing else has to change. Until then the page shows it with the words "In the making" and leads nowhere.

/** Silent footage of one star, in every size that lies in public/brand/stars. tall is the upright cut for phones. */
export interface StarClip { steps: Step[]; tall?: Step[]; still: string }

/** Where the footage starts further down the page, so that the same picture never stands there twice, and the still of that moment. */
export interface Scene { at: number; still: string; tall?: string }

export interface Star {
  id: 'shooter' | 'car' | 'hunting'
  name: string
  /** One short line. It says what is seen, never that it can be played. */
  line: string
  /** What the picture shows, for people who cannot see it. */
  alt: string
  clip: StarClip | null
  scene: Scene | null
  /** For a computer that has no footage, or a site that lost it. */
  still: string
  /** The game itself. Null: it cannot be played yet. */
  game: Pick<Starter, 'tryPath' | 'createPath'> | null
  /** It is still being built. A finished game that is switched off for a while is not. */
  making: boolean
}

/** kind: the folder in games/templates. done: it is finished, so without it the page never says that it is being made. */
const STARS = [
  { id: 'shooter', kind: 'fps', done: true, name: 'Modern shooter', line: 'Take a town at war, street by street.', alt: 'A soldier with a rifle in the streets of a ruined town.' },
  { id: 'car', kind: 'motorsport', done: true, name: 'Coast Lap', line: 'Eight fast cars and one long coast road, alone or together.', alt: 'A yellow and black race car on a coast road in the evening sun.' },
  { id: 'hunting', kind: 'hunt', done: true, name: 'Hunting', line: 'A deep forest, and a stag that has not heard you yet.', alt: 'A stag in a misty forest.' },
] as const

const isThere = (file: string) => !!statSync(path.join(process.cwd(), 'public', file), { throwIfNoEntry: false })?.size
/** Seconds into the footage. The same number stands in scripts/star-clips.mjs, which cuts the still there. */
const SCENE_AT = 2.5
/** Its sizes and its first picture. Sizes that are missing are left out, but one of them and the picture have to be there. */
const clipOf = (name: string, still: string) => { const steps = stepsOf(name); return steps.length && isThere(still) ? { steps, still } : null }

/**
 * Shows all three with a Play button, to look at the page before the games are there: PREVIEW_STARS=true with "next dev".
 * Next writes NODE_ENV into the files of a build, so no setting of a server can switch it on there. A site with real money never has it.
 */
export const starsPreview = () => process.env.NODE_ENV !== 'production' && process.env.PREVIEW_STARS === 'true' && env().CHAIN_MODE !== 'mainnet'

export function stars(games: Starter[] = starters()): Star[] {
  const preview = starsPreview()
  return STARS.map(({ id, kind, done, name, line, alt }) => {
    const real = games.find((g) => (g.id as string) === kind), file = `/brand/stars/star-${id}`, wide = clipOf(file, `${file}.webp`), tall = stepsOf(`${file}-tall`)
    const game = real ?? (preview ? { tryPath: `/try/${kind}`, createPath: `/create?start=${kind}` } : null)
    const has = (f: string) => (isThere(f) ? f : undefined), scene = has(`${file}-scene.webp`)
    const own = done ? clipOf(`/brand/clips/${kind}`, clipFiles(kind).still) : null
    return {
      id, line, alt, name: real?.name ?? name, game: game && { tryPath: game.tryPath, createPath: game.createPath }, making: !game && !done,
      clip: wide ? { ...wide, ...(tall.length && { tall }) } : own, scene: wide && scene ? { at: SCENE_AT, still: scene, tall: tall.length ? has(`${file}-tall-scene.webp`) : undefined } : null, still: `${file}.webp`,
    }
  })
}
