import { readFileSync } from 'node:fs'
import path from 'node:path'
import { get } from '../db'
import type { BuildContext } from './builder'
import type { ContentPart } from './openrouter'
import { describeReport, type PlaytestReport } from './playtest'
import { hashSource, versionDir, versionFile } from './versions'

// How the version plays that a job begins with. It passed our test before it went live, and what the test said is kept. So
// nobody tests it once more: the builder reads it with its task, and gets it again when it asks for a test without a change.

export interface PlaysNow { /** The files it is about. */ hash: string; text: string; shot: Buffer | null }

/** Null: nothing is known, or it is no help. A repair looks for what the test has not seen, and work that goes on is not that version any more. */
export function playsNow(c: BuildContext): PlaysNow | null {
  if (c.job.kind === 'autofix' || c.redo !== null || c.resumed) return null
  // The second try at a missing part goes on with the files of the first, and those are not what the picture shows.
  if (c.part && hashSource(c.ws.root) !== hashSource(path.join(versionDir(c.game.id, c.from), 'src'))) return null
  const kept = get<{ playtest: string | null }>(`SELECT playtest FROM versions WHERE game_id = ? AND n = ?`, c.game.id, c.from)?.playtest
  try {
    const r = kept ? (JSON.parse(kept) as PlaytestReport) : null
    // The first version is one of our starting games, and what is known about those is not a report.
    if (!r?.ok || r.readyMs == null) return null
    const shot = versionFile(c.game.id, c.from, 'screenshot.jpg')
    // The rules can be others by now, and the task says what they need.
    return { hash: hashSource(path.join(versionDir(c.game.id, c.from), 'src')), text: describeReport({ ...r, rules: [], waiting: [] }), shot: shot ? readFileSync(shot) : null }
  } catch (e) {
    // Written by an older program. Then it is tested, as before.
    console.warn(`[builder] ${c.game.slug}: the report of version ${c.from} cannot be read: ${(e as Error).message}`)
    return null
  }
}

/** For the task. */
export const playsNowPart = (p: PlaysNow) => `# How it plays now\nThis is our test of the version that is live, with exactly the files below${p.shot ? ', and the picture above was taken in it' : ''}. It has passed, so do not test it again. Begin with your changes.\n${p.text}`
/** For a test that was asked for before anything was changed. */
export const sameAsLive = (p: PlaysNow) => `Nothing has changed yet, so this is the test that the live version has passed. Make your changes first, then test.\n${p.text}`
/** The task with the picture of that test in front, so that the mark for the memory of the provider stays at the end. */
export const withPicture = (task: ContentPart, shot: ContentPart | null): ContentPart[] => (shot ? [shot, task] : [task])
