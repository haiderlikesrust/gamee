import { tape } from '../engine/tape'

/**
 * Chance for what is only seen and heard: smoke, dust, sparks, sounds, the way a body moves. How much of that there is
 * depends on the computer and on where the player looks, so it must never take a number from Math.random(): a run is
 * played again on our side to check a winner, and there every number has to be the same.
 */
export const luck = () => tape.luck()
/** The clock of the browser, to measure how long something took. performance.now() is the clock of the run. */
export const watch = () => tape.real()
/** setTimeout for work on pictures. The timers of the run are counted, and a run that is played again draws nothing. */
export const soon = (fn: () => void, ms = 0) => { tape.aside(() => setTimeout(fn, ms)) }
