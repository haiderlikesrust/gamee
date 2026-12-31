import type { StageShot } from './stage'

// The footage of the stage on the create page. All of it is real play of our games, recorded by scripts/stage-films.ts,
// with the night, the snow and the rain of the game itself. The camera stands still, so a billboard stays where `sign` says,
// and its empty face can carry the coin. Only in runner the camera runs along, and there no billboard stays in the picture. Every line says what can be SEEN, so a light that is not here must not be promised:
//
// - football is a match under floodlights and has no daylight. The lamps outshine every time of day.
//   Its snow is not here, because under those warm lamps it looks like sand.
// - puzzle has no time of day and no weather, cards have no weather. Both are tables in a room with a lamp, so they never say night.
// - slasher is a ruin in the snow. Snow lies there on a clear day too.
// - The games without films of their own show their clip of public/brand/clips: one light, and no billboard to write on.

const files = (name: string) => ({ film: `/brand/stage/${name}.mp4`, small: `/brand/stage/${name}-small.mp4`, tall: `/brand/stage/${name}-tall.mp4`, picture: `/brand/stage/${name}.webp`, tallPicture: `/brand/stage/${name}-tall.webp` })
const clip = (template: StageShot['template'], time: StageShot['time'] = 'day', weather: StageShot['weather'] = 'clear'): StageShot => ({
  template, time, weather, film: `/brand/clips/${template}.mp4`, small: `/brand/clips/${template}-small.mp4`, tall: `/brand/clips/${template}-small.mp4`, picture: `/brand/clips/${template}.webp`, sign: null,
})

/** The three games that lead the home page have large footage there already, also out of our engine. */
const star = (template: StageShot['template'], id: string, time: StageShot['time']): StageShot => {
  const f = `/brand/stars/star-${id}`
  return { template, time, weather: 'clear', film: `${f}.mp4`, small: `${f}-small.mp4`, tall: `${f}-tall-small.mp4`, picture: `${f}.webp`, tallPicture: `${f}-tall.webp`, sign: null, tallSign: null }
}

/** The lines between the two marks are written by: npx tsx scripts/stage-films.ts list */
export const STAGE_SHOTS: readonly StageShot[] = [
  // films
  { template: 'racer', time: 'day', weather: 'clear', ...files('racer-day'), sign: [[0.435, 0.32615], [0.59439, 0.32394], [0.5941, 0.46666], [0.4352, 0.46688]], tallSign: [[0.29256, 0.37655], [0.65279, 0.37703], [0.65214, 0.47814], [0.29345, 0.47813]] },
  { template: 'racer', time: 'night', weather: 'clear', ...files('racer-night'), sign: [[0.435, 0.32615], [0.59439, 0.32394], [0.5941, 0.46666], [0.4352, 0.46688]], tallSign: [[0.29256, 0.37655], [0.65279, 0.37703], [0.65214, 0.47814], [0.29345, 0.47813]] },
  { template: 'racer', time: 'day', weather: 'snow', ...files('racer-snow'), sign: [[0.435, 0.32615], [0.59439, 0.32394], [0.5941, 0.46666], [0.4352, 0.46688]], tallSign: [[0.29256, 0.37655], [0.65279, 0.37703], [0.65214, 0.47814], [0.29345, 0.47813]] },
  { template: 'racer', time: 'night', weather: 'snow', ...files('racer-night-snow'), sign: [[0.435, 0.32615], [0.59439, 0.32394], [0.5941, 0.46666], [0.4352, 0.46688]], tallSign: [[0.29256, 0.37655], [0.65279, 0.37703], [0.65214, 0.47814], [0.29345, 0.47813]] },
  { template: 'fps', time: 'day', weather: 'clear', ...files('fps-day'), sign: [[0.1769, 0.1889], [0.41611, 0.21701], [0.41557, 0.41189], [0.17462, 0.40036]], tallSign: [[0.08981, 0.23647], [0.55745, 0.23992], [0.55704, 0.37061], [0.09279, 0.36923]] },
  { template: 'fps', time: 'night', weather: 'clear', ...files('fps-night'), sign: [[0.1769, 0.1889], [0.41611, 0.21701], [0.41557, 0.41189], [0.17462, 0.40036]], tallSign: [[0.08981, 0.23647], [0.55745, 0.23992], [0.55704, 0.37061], [0.09279, 0.36923]] },
  { template: 'fps', time: 'day', weather: 'snow', ...files('fps-snow'), sign: [[0.1769, 0.1889], [0.41611, 0.21701], [0.41557, 0.41189], [0.17462, 0.40036]], tallSign: [[0.08981, 0.23647], [0.55745, 0.23992], [0.55704, 0.37061], [0.09279, 0.36923]] },
  { template: 'fps', time: 'night', weather: 'snow', ...files('fps-night-snow'), sign: [[0.1769, 0.1889], [0.41611, 0.21701], [0.41557, 0.41189], [0.17462, 0.40036]], tallSign: [[0.08981, 0.23647], [0.55745, 0.23992], [0.55704, 0.37061], [0.09279, 0.36923]] },
  { template: 'football', time: 'night', weather: 'clear', ...files('football-night'), sign: [[0.39831, 0.17313], [0.5791, 0.17313], [0.57685, 0.33148], [0.40119, 0.33148]], tallSign: [[0.21883, 0.29493], [0.6278, 0.29493], [0.62432, 0.40769], [0.22651, 0.40769]] },
  { template: 'football', time: 'night', weather: 'rain', ...files('football-night-rain'), sign: [[0.39831, 0.17313], [0.5791, 0.17313], [0.57685, 0.33148], [0.40119, 0.33148]], tallSign: [[0.21883, 0.29493], [0.6278, 0.29493], [0.62432, 0.40769], [0.22651, 0.40769]] },
  { template: 'blocks', time: 'day', weather: 'clear', ...files('blocks-day'), sign: [[0.42231, 0.31075], [0.63045, 0.31042], [0.63045, 0.49556], [0.42231, 0.49556]], tallSign: [[0.22459, 0.35486], [0.71788, 0.3602], [0.71788, 0.49672], [0.22459, 0.4966]] },
  { template: 'blocks', time: 'night', weather: 'clear', ...files('blocks-night'), sign: [[0.42231, 0.31075], [0.63045, 0.31042], [0.63045, 0.49556], [0.42231, 0.49556]], tallSign: [[0.22459, 0.35486], [0.71788, 0.3602], [0.71788, 0.49672], [0.22459, 0.4966]] },
  { template: 'blocks', time: 'day', weather: 'snow', ...files('blocks-snow'), sign: [[0.42231, 0.31075], [0.63045, 0.31042], [0.63045, 0.49556], [0.42231, 0.49556]], tallSign: [[0.22459, 0.35486], [0.71788, 0.3602], [0.71788, 0.49672], [0.22459, 0.4966]] },
  { template: 'blocks', time: 'night', weather: 'snow', ...files('blocks-night-snow'), sign: [[0.42231, 0.31075], [0.63045, 0.31042], [0.63045, 0.49556], [0.42231, 0.49556]], tallSign: [[0.29964, 0.35641], [0.79332, 0.35859], [0.79332, 0.49669], [0.29964, 0.49663]] },
  { template: 'runner', time: 'day', weather: 'clear', ...files('runner-day'), sign: null, tallSign: null },
  { template: 'runner', time: 'night', weather: 'clear', ...files('runner-night'), sign: null, tallSign: null },
  { template: 'runner', time: 'day', weather: 'snow', ...files('runner-snow'), sign: null, tallSign: null },
  { template: 'runner', time: 'night', weather: 'snow', ...files('runner-night-snow'), sign: null, tallSign: null },
  { template: 'slasher', time: 'day', weather: 'clear', ...files('slasher-day'), sign: [[0.28171, 0.28283], [0.44764, 0.2899], [0.44789, 0.43179], [0.2828, 0.43108]], tallSign: [[0.1061, 0.36146], [0.4807, 0.36553], [0.48077, 0.46828], [0.10769, 0.46835]] },
  { template: 'slasher', time: 'night', weather: 'clear', ...files('slasher-night'), sign: [[0.28171, 0.28283], [0.44764, 0.2899], [0.44789, 0.43179], [0.2828, 0.43108]], tallSign: [[0.1061, 0.36146], [0.4807, 0.36553], [0.48077, 0.46828], [0.10769, 0.46835]] },
  { template: 'slasher', time: 'day', weather: 'snow', ...files('slasher-snow'), sign: [[0.28171, 0.28283], [0.44764, 0.2899], [0.44789, 0.43179], [0.2828, 0.43108]], tallSign: [[0.1061, 0.36146], [0.4807, 0.36553], [0.48077, 0.46828], [0.10769, 0.46835]] },
  { template: 'slasher', time: 'night', weather: 'snow', ...files('slasher-night-snow'), sign: [[0.28171, 0.28283], [0.44764, 0.2899], [0.44789, 0.43179], [0.2828, 0.43108]], tallSign: [[0.1061, 0.36146], [0.4807, 0.36553], [0.48077, 0.46828], [0.10769, 0.46835]] },
  // end of films
  // The armed race has the same road and the same cars. Its guns are not in this film, so no line says that they are.
  star('motorsport', 'car', 'dusk'), star('gunrace', 'car', 'dusk'), clip('boatrace', 'dusk'), clip('planerace', 'dusk'), clip('bikerace', 'dusk'), star('hunt', 'hunting', 'day'), clip('royale'), clip('towers'), clip('dash', 'night', 'rain'), clip('carball', 'night'), clip('cards'), clip('puzzle'),
]
