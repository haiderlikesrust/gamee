import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { all } from '../db'
import { isPlain } from './plain-picture'
import { playtest } from './playtest'
import { GaveWay } from './stage'
import { versionDir, versionFile } from './versions'

// The game a coin starts with goes live without a test of its own, so there is no picture of it. The page "Building now"
// needs one, because it is what the first version of the AI is compared with. It is taken while the AI already works, which
// mostly means that it writes and the browser is free, and it gives its browser away when a build wants it.

/** After so many tries, or so many pictures of nothing but a wall, a game simply has none. Counted again after a restart. */
const TRIES = 2
const tried = new Map<string, number>()
const SECONDS = 8

/** Versions that a build begins from, or just began from, newest build first. */
const wanted = () => all<{ id: string; n: number }>(
  `SELECT g.id, CASE WHEN j.status = 'passed' THEN (SELECT MAX(p.n) FROM versions p JOIN versions v ON v.job_id = j.id AND v.game_id = p.game_id WHERE p.game_id = g.id AND p.n < v.n AND p.status IN ('live','archived')) ELSE g.version_n END n
   FROM (SELECT * FROM jobs WHERE status IN ('running','queued') OR (status = 'passed' AND finished_at > ?) ORDER BY status = 'running' DESC, created_at DESC LIMIT 40) j
   JOIN games g ON g.id = j.game_id WHERE g.status = 'live' AND g.off_at IS NULL`, Date.now() - 3_600_000).filter((v) => v.n !== null)

/** Takes one that is missing. Says which, or null when there is nothing to do. */
export async function beforePicture(signal?: AbortSignal): Promise<string | null> {
  const next = wanted().find((v) => (tried.get(`${v.id} ${v.n}`) ?? 0) < TRIES && !versionFile(v.id, v.n, 'screenshot.jpg'))
  if (!next) return null
  const key = `${next.id} ${next.n}`, dir = versionDir(next.id, next.n), before = tried.get(key) ?? 0
  try {
    const { screenshot } = await playtest(next.id, dir, { signal, seconds: SECONDS * (1 + before) })
    if (screenshot && !(await isPlain(screenshot)) && versionFile(next.id, next.n, 'manifest.json')) { writeFileSync(path.join(dir, 'screenshot.jpg'), screenshot); return `${next.id}, version ${next.n}` }
    tried.set(key, (tried.get(key) ?? 0) + 1)
  } catch (e) {
    // Its browser was needed for a first version, so it comes back. A machine that is too slow is not asked for ever.
    if (!(e instanceof GaveWay) && !signal?.aborted) tried.set(key, (tried.get(key) ?? 0) + 1)
    throw e
  }
  return null
}
