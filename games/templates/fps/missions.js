import { EXIT } from './place.js'

// The operation as plain data. A mission is a time of day and a list of stages.
// `mood` is its light, `plain` a name for when the creator picked another time of day.
//
// Stage kinds, the engine plays them and KINDS below adds your own:
//   take   everybody in `men` has to fall
//   clear  the same inside a house, room by room
//   hold   stay in `zone` for so many seconds while they come
//   reach  get to `at`
// `men` is a list of groups. The first group is there at once. The next one comes when at
// most `left` men stand (2 if left out) or when the player has passed `pass` metres on the
// way to the goal. In a group: who (a name from ENEMIES), and either `at` with places,
// `rooms` with the floor of a house, or `from` with a name of FROM.
// `ease` in a stage makes its men aim and hit softer: 0.55 is a first fight, 1 (left out) is
// very hard. The first stages are easy, so a beginner gets into the game.

/** Places out of sight where men come from: [x, z]. */
export const FROM = {
  alley: [[-14.8, 1], [-15.6, -1.2], [-18, 0.4]],
  westGate: [[-38.2, -24.6], [-38.4, -27.6]], eastGate: [[-17.8, -24.8], [-17.6, -28]],
  block: [[-2.4, -21.4], [2.6, -22]], laneWest: [[-43, -37], [-42.4, -39.4]], laneEast: [[-9, -37.2], [-8.4, -39]],
  north: [[3.4, -54], [-4.6, -52.4]], south: [[4.4, 41], [-4.8, 37.6]], street: [[3.4, 21], [-4.4, 24.6]],
}

/**
 * Kinds of goals of your own. done(s, g) says when the stage is over, label(s, g) what the line at the top reads,
 * share(s, g) how far it is, 0 to 1, step(s, g, dt) runs in every update. s is the stage with everything written
 * below, s.at is the goal, g.ctx the engine, g.left() the metres to the goal.
 */
export const KINDS = {}

export const MISSIONS = [
  {
    name: 'Last light', plain: 'Street by street', mood: 'dusk', side: 'desert', start: { at: [0.8, 45], turn: Math.PI }, par: 330, hard: 0,
    stages: [
      { kind: 'take', name: 'street', ease: 0.55, say: 'Take the street', done: 'The street is ours', at: [-1, -6], zone: 'street', par: 80, men: [
        { who: ['rifleman', 'rifleman'], at: [[-2.4, 27.2], [1.4, 30.4]], calm: 10, turn: 2.6 },
        { who: ['rifleman', 'runner', 'marksman'], at: [[-3, 19.8], [4.2, 16.4]], left: 1, pass: 14 },
        { who: ['runner', 'runner', 'rifleman'], from: 'alley', left: 1 },
        { who: ['rifleman', 'marksman', 'grenadier'], at: [[3.2, 5.2], [-3.4, 7.2]], left: 2 },
        { who: ['gunner', 'rifleman', 'breacher', 'runner'], at: [[0.4, -5.2], [-3.4, -8.6], [3.6, -7.4]], left: 2 },
      ] },
      { kind: 'take', name: 'yard', ease: 0.6, say: 'Take the market yard', done: 'The yard is ours', at: [-28, -8], zone: 'yard', par: 80, men: [
        { who: ['rifleman', 'rifleman', 'breacher'], at: [[-24.4, 3.4], [-32.6, 3.6], [-27, -8]], calm: 15, beat: [[-24, -3], [-32, 5.4], [-20.6, -6]] },
        { who: ['gunner', 'runner', 'rifleman'], from: 'westGate', left: 1 },
        { who: ['runner', 'rifleman', 'grenadier'], from: 'eastGate', left: 2 },
        { who: ['rifleman', 'breacher', 'runner'], from: 'westGate', left: 2 },
      ] },
      { kind: 'clear', name: 'house', ease: 0.7, say: 'Clear the house', done: 'The house is clear', house: 'house', par: 75, men: [
        { who: ['breacher', 'rifleman', 'runner', 'rifleman'], rooms: 0 },
        { who: ['rifleman', 'breacher', 'rifleman'], rooms: 1, left: 9 },
      ] },
      { kind: 'hold', name: 'counter', ease: 0.75, say: 'Hold the yard', done: 'They are falling back', zone: [-40, -34, -16, 12], at: [-28, -20], men: [
        { who: ['rifleman', 'runner', 'rifleman'], from: 'alley' },
        { who: ['heavy'], from: 'alley', after: 14 },
        { who: ['runner', 'rifleman'], from: 'eastGate', after: 20 },
        { who: ['grenadier', 'runner'], from: 'westGate', after: 32, left: 4 },
        { who: ['rifleman', 'rifleman', 'runner'], from: 'alley', after: 42, left: 4 },
      ] },
      { kind: 'reach', name: 'way out', ease: 0.8, say: 'Get to the pickup', done: 'You made it', at: EXIT.at, zone: 'north', par: 60, men: [
        { who: ['rifleman', 'breacher'], at: [[-13.6, -39.4], [-9.4, -37]] },
        { who: ['rifleman', 'gunner', 'runner'], at: [[-2.4, -45.6], [3.6, -46.4], [3.2, -38]], pass: 16, left: 1 },
      ] },
    ],
  },
  {
    name: 'No moon', plain: 'The way back', mood: 'night', side: 'night', start: { at: [-0.6, -48], turn: 0 }, par: 340, hard: 1,
    stages: [
      { kind: 'take', name: 'lane', ease: 0.85, say: 'Take the back lane', done: 'The lane is ours', at: [-24, -38], zone: 'lane', par: 65, men: [
        { who: ['rifleman', 'breacher', 'rifleman'], at: [[-11.6, -38.4], [-17, -39.6], [-20.6, -36.6]], calm: 18, turn: 1.4 },
        { who: ['gunner', 'runner', 'grenadier'], from: 'laneWest', left: 1 },
      ] },
      { kind: 'clear', name: 'house', ease: 0.75, say: 'Clear the house', done: 'The house is clear', house: 'house', par: 80, men: [
        { who: ['breacher', 'runner', 'breacher'], rooms: 0 },
        { who: ['rifleman', 'breacher', 'gunner'], rooms: 1, left: 9 },
      ] },
      { kind: 'take', name: 'yard', ease: 0.68, say: 'Take the market yard', done: 'The yard is ours', at: [-24, 1], zone: 'yard', par: 95, men: [
        { who: ['rifleman', 'marksman', 'runner'], at: [[-28.6, 2.6], [-22, -9.4], [-35, 2.4]] },
        { who: ['heavy', 'rifleman'], from: 'alley', left: 2 },
        { who: ['runner', 'runner', 'grenadier'], from: 'westGate', left: 2 },
      ] },
      { kind: 'hold', name: 'crossing', ease: 0.6, say: 'Hold the crossing', done: 'The road is open', zone: 'street', at: [0, 2], men: [
        { who: ['rifleman', 'runner', 'rifleman'], from: 'south' },
        { who: ['gunner', 'runner'], from: 'block', after: 13 },
        { who: ['heavy'], from: 'south', after: 22 },
        { who: ['grenadier', 'rifleman'], from: 'alley', after: 36, left: 3 },
        { who: ['rifleman', 'runner', 'breacher'], from: 'south', after: 46, left: 3 },
      ] },
      { kind: 'reach', name: 'way home', ease: 0.85, say: 'Get back to the tent', done: 'Operation complete', at: [-1.6, 44], zone: 'south', par: 55, men: [
        { who: ['rifleman', 'gunner'], at: [[-3, 23], [3.8, 26]] },
        { who: ['rifleman', 'rifleman', 'runner'], at: [[2.6, 38], [-2.8, 33.6], [4.6, 34]], pass: 14, left: 1 },
      ] },
    ],
  },
]
