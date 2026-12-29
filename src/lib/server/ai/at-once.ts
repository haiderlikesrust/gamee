import { checklistFor, strayIn, type CheckState } from './brief-part'
import type { BuildContext } from './builder'
import { MOVE_KEY, moveHolds, planOfGame } from './design'
import { askTests, lostTests, openTests, overLocks } from './order-part'
import { isFull, type PlaytestReport } from './playtest'
import { readManifest } from './policy'
import { describeSame } from './same'
import { SECOND_ID, secondMissing } from './second'
import { signsGone } from './signs-part'
import { snapshot } from './versions'

// Somebody who has just launched a coin waits for minutes and not for hours. So the first version of its own goes to the
// players with the first test it passes, and what could still be nicer comes with the next step. Nothing is left out for
// that: here stands everything that finish asks for as well, and publish() and runJob() look once more.

/**
 * Whether the work of this job goes live with the first test that it passes. A creator who pays for a second look gets it,
 * and a version that crashed is only repaired when the AI says so.
 */
export const goesAtOnce = (c: Pick<BuildContext, 'job' | 'redo' | 'guard' | 'ws'>): boolean => c.ws.editOnly && c.redo === null && !c.guard && c.job.care !== 'careful'

/** What was said before in the same job. Each of these is said once, and then the version goes out without it, as with a second finish. */
export interface Told { move: boolean; tests: boolean; second: boolean; list: boolean }
export const nothingTold = (): Told => ({ move: false, tests: false, second: false, list: false })

/** Why a build that has passed its test does not go to the players yet, for the AI. Null: nothing speaks against it. */
export function notYet(c: BuildContext, r: PlaytestReport, state: CheckState, told: Told): string | null {
  const over = overLocks(c.orders, snapshot(c.ws.root)), lost = lostTests(c.orders, r), signs = signsGone(c, c.ws.root), stray = strayIn(c, state), half = isFull(r) ? secondMissing(c, r) : null
  if (over) return over
  if (stray) return `This must never be in the game: ${stray}. Take it out.`
  if (lost) return `The creator wants this to stay true, and it was before your changes: ${lost}`
  if (signs) return signs
  if (half && (half.wall || !told.second)) { told.second = true; return half.why }
  if (r.again?.same === false) return describeSame(r.again)
  if (!told.move && moveLacks(c)) { told.move = true; return 'The special move of the plan is not in the game yet, and without it this is still the starting game. Build it now, small and whole.' }
  const open = openTests(c.orders, r)
  if (open && !told.tests) { told.tests = true; return `This is what the creator wants, and it is not so yet: ${open}` }
  // Nobody but the AI can say these. When it has nothing to say about what must be in, that stays open and is due again in the next step.
  const { due, never } = checklistFor(c), list = [...due.map((m) => m.id).filter((id) => id !== SECOND_ID), ...askTests(c.orders, [])]
  if (never.length || (list.length && !told.list)) { told.list = true; return 'Everything that our computer can check holds. Call finish now, with notes and the checklist, and players get this version at once. Only when something of the checklist is not so yet, build that first. Do not polish, the next step does that.' }
  return null
}

function moveLacks(c: BuildContext): boolean {
  const plan = planOfGame(c.game.id), m = readManifest(c.ws.root)
  return plan !== null && moveHolds(c.game, plan) && 'manifest' in m && !m.manifest.moments.some((x) => x.key === MOVE_KEY)
}

/** For the task. */
export const atOncePart = `# Players get this version with its first passed test
They are waiting now, so this counts more than testing early and often. Put the idea in whole and connected, in as few turns as you can, without a test in between. In the turn of your last edits call finish with notes and the checklist: it plays the game itself, and when that passes, players have it at once. Otherwise you hear why, and repair only that. Do not polish, the next step does.`
