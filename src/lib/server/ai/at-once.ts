import { copyFileSync } from 'node:fs'
import path from 'node:path'
import { checklistFor, strayIn, type CheckState } from './brief-part'
import type { BuildContext } from './builder'
import { MOVE_KEY, moveHolds, planOfGame } from './design'
import { askTests, lostTests, openTests, overLocks } from './order-part'
import { isFull, type PlaytestReport } from './playtest'
import { bundle, manifestText, readManifest } from './policy'
import { describeSame } from './same'
import { SECOND_ID, secondMissing } from './second'
import { signsGone } from './signs-part'
import { copySource, removeDir, snapshot, versionDir } from './versions'

// Somebody who has just launched a coin waits for minutes and not for hours. So the first version of its own goes to the
// players with the first test it passes, and what could still be nicer comes with the next step. Nothing is left out for
// that: here stands everything that finish asks for as well, and publish() and runJob() look once more.

/**
 * Whether the work of this job goes live with the first test that it passes. A creator who pays for a second look gets it.
 * A version that crashed is only repaired when the AI says so, and only the AI knows whether it has done what its creator
 * said when it was sent back.
 */
export const goesAtOnce = (c: Pick<BuildContext, 'job' | 'redo' | 'guard' | 'ws' | 'orders'>): boolean => c.ws.editOnly && c.redo === null && !c.guard && c.job.care !== 'careful' && c.orders.remarks === null

/** What the AI has read before in the same job. finish says each of these once and then takes the build without it, because the AI has said that it is done. A test alone says nothing like that, so it never gives anything up. */
export interface Told { /** Tests that our computer looks at, and those in the words of the creator. */ tests: boolean; asked: boolean; second: boolean; same: boolean }
export const nothingTold = (): Told => ({ tests: false, asked: false, second: false, same: false })

/** What players would notice of the work so far. nothing: they get the same files, for example because main.js does not use the new one. words: only texts and colours are others. */
export async function changesOf(c: BuildContext): Promise<'nothing' | 'words' | 'game'> {
  // The test says what is wrong with it.
  if ('error' in readManifest(c.ws.root)) return 'game'
  const src = path.join(versionDir(c.game.id, c.from), 'src'), was = c.orders.before, now = snapshot(c.ws.root), [a, b] = [was.manifest.params, now.manifest.params]
  if (Object.keys({ ...a, ...b }).some((k) => a[k] !== b[k]) || Object.keys(was.files).some((f) => f.startsWith('assets/') && was.files[f] !== now.files[f])) return 'game'
  const text = (dir: string) => { const m = readManifest(dir); return 'manifest' in m ? manifestText(m.manifest) : '' }, half = `${c.ws.root}-same`
  try {
    // Many games read their own manifest, so its texts stand in their code. With the old one only the code itself is compared.
    copySource(c.ws.root, half)
    copyFileSync(path.join(src, 'manifest.json'), path.join(half, 'manifest.json'))
    const [old, code] = [await bundle(src), await bundle(half)]
    return !('code' in old) || !('code' in code) || old.code !== code.code ? 'game' : text(src) === text(c.ws.root) ? 'nothing' : 'words'
  } finally { removeDir(half) }
}
export const NOTHING = 'Nothing that players get has changed yet. A new file counts only when main.js uses it.'

/** Why a build that has passed its test does not go to the players yet, for the AI. Null: nothing speaks against it. */
export function notYet(c: BuildContext, r: PlaytestReport, state: CheckState, told: Told): string | null {
  const over = overLocks(c.orders, snapshot(c.ws.root)), lost = lostTests(c.orders, r), signs = signsGone(c, c.ws.root), stray = strayIn(c, state), half = isFull(r) || told.second ? secondMissing(c, r) : null
  if (over) return over
  if (stray) return `This must never be in the game: ${stray}. Take it out.`
  if (lost) return `The creator wants this to stay true, and it was before your changes: ${lost}`
  if (signs) return signs
  if (half) { told.second = true; return `${half.why}${half.wall ? '' : OR_NOT}` }
  if (r.again?.same === false) { told.same = true; return `${describeSame(r.again)}${OR_NOT}` }
  if (moveLacks(c)) return `The special move of the plan is not in the game yet, and without it this is still the starting game. Build it now, small and whole.${OR_NOT}`
  const open = openTests(c.orders, r)
  if (open) { told.tests = true; return `This is what the creator wants, and it is not so yet: ${open}${OR_NOT}` }
  // Nobody but the AI can say these.
  const { due, never } = checklistFor(c), list = [...due.map((m) => m.id).filter((id) => id !== SECOND_ID), ...askTests(c.orders, [])]
  if (never.length || list.length) return 'Everything that our computer can check holds. Call finish now, with notes and the checklist, and players get this version at once. Only when something of the checklist is not so yet, build that first. Do not polish, the next step does that.'
  return null
}

/** Only finish may leave these out. */
const OR_NOT = ' If it cannot be done with what is left of the budget, call finish.'

function moveLacks(c: BuildContext): boolean {
  const plan = planOfGame(c.game.id), m = readManifest(c.ws.root)
  return plan !== null && moveHolds(c.game, plan) && 'manifest' in m && !m.manifest.moments.some((x) => x.key === MOVE_KEY)
}

/** For the task. */
export const atOncePart = `# Players get this version with its first passed test
They are waiting, so this counts more than testing early and often. Put the idea in whole and connected, in few turns, without a test in between. In the turn of your last edits call finish with notes and the checklist: it plays the game itself, and when that passes, players have it at once. Otherwise repair only what it says. Do not polish, the next step does.`
