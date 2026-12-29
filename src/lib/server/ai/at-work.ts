import type { BuildStep } from '../../building'
import { kvGet, kvSet } from '../db'

// How far a build is, for the page "Building now". The builder writes it down where it goes from one step to the next, so
// the page never has to guess it from sentences. Nothing else is in here: no words of the AI, of the creator or of a test.

export interface AtWork {
  step: BuildStep
  at: number
  /** After a test: whether the build held. */
  held?: boolean
}

/** Longer builds keep the newest ones. first: how many are gone before them, so each one keeps its number. */
interface Log { first: number; steps: AtWork[] }
const MOST = 40

export const atWorkKey = (jobId: string) => `build.step:${jobId}`
export const atWork = (jobId: string): Log => kvGet<Log>(atWorkKey(jobId)) ?? { first: 0, steps: [] }

/** Never in the way of the build: a page that knows less is no reason to stop it. */
export function noteStep(jobId: string, step: BuildStep, held?: boolean): void {
  try {
    const { first, steps } = atWork(jobId)
    if (step === steps.at(-1)?.step && held === undefined) return
    const all = [...steps, { step, at: Date.now(), ...(held !== undefined && { held }) }], over = Math.max(0, all.length - MOST)
    kvSet(atWorkKey(jobId), { first: first + over, steps: all.slice(over) } satisfies Log)
  } catch (e) {
    console.error(`[builder] the step of ${jobId} was not written down: ${e instanceof Error ? e.message : String(e)}`)
  }
}
