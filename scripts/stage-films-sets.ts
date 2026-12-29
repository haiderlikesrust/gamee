import type { StageTime, StageWeather } from '../src/lib/stage'
import type { Manifest, TemplateId } from '../src/lib/types'

// Where the camera, the billboard and the moment of every film of the stage are. See stage-films.ts.

type Spot = [x: number, y: number, z: number]
export interface View { from: Spot; look: Spot; fov: number; /** false: what the player holds is not in the picture. */ hands?: boolean; /** The player stays between these, so nobody fights outside of the picture: x from, to, z from, to. */ keep?: [number, number, number, number] }
export interface FilmSet {
  game: TemplateId; time: StageTime; weather: StageWeather
  /** What the game calls its own light, when that one is filmed and nobody picks another. */
  own?: 'dusk' | 'night'
  /** Colours that belong to this light. Left out: those of the game. */
  theme?: Partial<Manifest['theme']>; params?: Record<string, number>
  /** Seconds that the bot plays before the recording. */
  after: number
  /** Then it waits for this, p is where the player stands. */
  when?: string
  /** Seconds that are recorded on top, to find a better seam. */
  spare?: number; /** Seconds between the pictures of `try`. */ spread?: number
  /** Where a billboard is put for the film, with the call every game has for it. own: the one that stands there in the game. */
  board?: 'own' | { at: Spot; turn: number; width: number; posts: number }
  /** null: the camera of the game, which follows the player. Then no billboard stays in the picture. */
  view: View | null; tall: View | null
  /** The film begins with the recording, because that is where most happens. */
  start?: boolean
  /** Changes in the copy that is filmed: file, from, to. */
  edit?: [file: string, from: string, to: string][]
}
type Place = Omit<FilmSet, 'time' | 'weather' | 'theme'> & { /** Colours for a game whose own ones are those of an evening. */ day?: FilmSet['theme'] }

const PLACES: Partial<Record<TemplateId, Place>> = {
  // The long bend on the hill. The field comes in on the left and leaves on the right.
  racer: {
    game: 'racer', day: { sky: '#5f9ce6', fog: '#d3e6f6' }, after: 12.8, board: { at: [-88, 21, -119], turn: 0.3, width: 10, posts: 9.5 },
    view: { from: [-78, 30, -88.5], look: [-85, 29.6, -108], fov: 58 }, tall: { from: [-78, 30.4, -87.5], look: [-84, 29.8, -108], fov: 74 },
  },
  // The street of the first mission, over the gun.
  fps: {
    game: 'fps', after: 3, board: { at: [-2.35, 0, 33], turn: 0.1, width: 4, posts: 2.9 },
    view: { from: [-0.5, 1.6, 44.9], look: [0.75, 1.95, 36], fov: 46 }, tall: { from: [-0.2, 1.6, 46.4], look: [-0.7, 1.1, 36], fov: 60 },
  },
  // A night match under floodlights, whatever the sky is: its lamps outshine a picked time of day. So this one has its own light only.
  football: {
    game: 'football', own: 'dusk', after: 5, when: 'p.z > 6 && p.z < 15', board: { at: [17.4, 0, 10.5], turn: -Math.PI / 2, width: 8, posts: 2 },
    view: { from: [-24, 10.4, 11], look: [2, 2.3, 11], fov: 34 }, tall: { from: [-24, 11, 12], look: [4, 2.6, 12], fov: 46 },
    edit: [['main.js', "look.write([written, ctx.manifest.title, written, 'Cup night'])", "look.write([' '])"]],
  },
  blocks: {
    game: 'blocks', after: 2.4, start: true, board: 'own',
    view: { from: [1.5, 31, 0.6], look: [12, 31, 2.5], fov: 60 }, tall: { from: [0.5, 31, 0], look: [12, 31, 3.3], fov: 70 },
  },
  // Whoever runs is gone from any place in two seconds, so this camera runs along and there is no billboard.
  runner: {
    game: 'runner', after: 4, view: null, tall: null,
  },
  slasher: {
    game: 'slasher', day: { sky: '#5f93dc', fog: '#d6e4f2' }, after: 3, board: { at: [4.6, 0, 10.6], turn: Math.PI + 0.25, width: 4.6, posts: 2.5 },
    view: { from: [-0.4, 2.3, -9], look: [0.4, 1.75, 4], fov: 44, keep: [-3.6, 3.6, -2.5, 6] }, tall: { from: [0.6, 2.6, -10], look: [1.6, 2.1, 4], fov: 56, keep: [-1, 3.4, -2.5, 6] },
  },
}

type Light = Pick<FilmSet, 'time' | 'weather' | 'theme'>
const LIGHTS: Record<string, Light> = {
  day: { time: 'day', weather: 'clear' },
  night: { time: 'night', weather: 'clear', theme: { sky: '#1c2a55', fog: '#3a4a78' } },
  snow: { time: 'day', weather: 'snow', theme: { sky: '#a9c4dc', ground: '#eef3f7', fog: '#dfe9f1' } },
  'night-snow': { time: 'night', weather: 'snow', theme: { sky: '#1c2a55', ground: '#dfe8f2', fog: '#465a86' } },
  rain: { time: 'day', weather: 'rain', theme: { sky: '#7d8b9a', fog: '#a3adb6' } },
}
/** A game with a light of its own has no other. Its snow is left out too: under those warm lamps it looks like sand. */
const lightsOf = (p: Place) => Object.entries(p.own ? { night: { time: 'night', weather: 'clear' }, 'night-rain': { time: 'night', weather: 'rain' } } satisfies Record<string, Light> : LIGHTS)
/** By name, as racer-night-snow. */
export const SETS: Record<string, FilmSet> = Object.fromEntries(Object.values(PLACES).flatMap((p) => lightsOf(p).map(([k, light]: [string, Light]) => [`${p.game}-${k}`, { ...p, ...light, theme: k === 'day' ? p.day : light.theme }])))
