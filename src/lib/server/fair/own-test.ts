import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { sameTwice } from '../ai/playtest'
import { NOT_SAME, notSameDetail, type SameTest } from '../ai/same'
import { fileBug } from '../ai/scheduler'
import { GaveWay, PlaytestUnavailable } from '../ai/stage'
import { renewedAt, versionDir } from '../ai/versions'
import { get, run } from '../db'
import { logError } from '../http'
import { publishedManifest } from '../lookup'
import { HOUR } from '../rate'
import { engineNow, fairOn } from './seeds'

// Do the runs of every live version come out the same when we play them again? The playtest of a build has asked that
// already, and then its answer is only taken over. Older versions and those of templates nobody has tried are tried here.
// One that does not come out the same stays live, because it can still be fun. Its winners are looked at by hand then,
// everybody who has to know reads that, and the AI gets it as a bug.

/** Longest run, for games with a clock. Nobody waits for this, so it is longer than in a playtest. */
const SECONDS = 15

interface Version { id: string; slug: string; n: number }
/** The newest version of a live game that nobody tested. One that could not be tested is tried again now and then. */
const untested = (now: number) => get<Version>(
  `SELECT g.id, g.slug, g.version_n n FROM games g LEFT JOIN fair_versions v ON v.game_id = g.id AND v.n = g.version_n
   WHERE g.status = 'live' AND g.version_n IS NOT NULL AND (v.n IS NULL OR (v.same IS NULL AND v.tries < 3 AND v.at < ?)) ORDER BY v.n IS NOT NULL, g.launched_at DESC LIMIT 1`, now - HOUR)

/** The same files with the same engine give the same answer. Most coins start from one of a few templates. */
function codeOf(v: Version): string {
  const m = publishedManifest(v.id, v.n)
  return createHash('sha256').update(readFileSync(path.join(versionDir(v.id, v.n), 'main.js'))).update(engineNow(m.look)).digest('hex').slice(0, 40)
}

type Result = Pick<SameTest, 'same' | 'why'>
/** Null when the playtest did not ask, or could not find out. */
function fromPlaytest(v: Version): Result | null {
  // That was with another file.
  if (renewedAt(v.id, v.n)) return null
  try {
    const a = (JSON.parse(get<{ playtest: string | null }>('SELECT playtest FROM versions WHERE game_id = ? AND n = ?', v.id, v.n)?.playtest ?? 'null') as { again?: SameTest } | null)?.again
    return typeof a?.same === 'boolean' ? a : null
  } catch { return null }
}

/** Tests one version, if there is one. Returns a line for the log. */
export async function testVersions(signal?: AbortSignal, test: (gameId: string, dir: string, signal?: AbortSignal) => Promise<Result> = (id, dir, s) => sameTwice(id, dir, SECONDS, s)): Promise<string | null> {
  if (!fairOn()) return null
  const v = untested(Date.now())
  if (!v) return null
  let code = '', result: Result
  try {
    code = codeOf(v)
    const known = get<{ same: number; why: string | null }>('SELECT same, why FROM fair_versions WHERE code = ? AND same IS NOT NULL ORDER BY at DESC LIMIT 1', code)
    result = fromPlaytest(v) ?? (known ? { same: known.same === 1, why: known.why ?? '' } : await test(v.id, versionDir(v.id, v.n), signal))
  } catch (e) {
    if (signal?.aborted || e instanceof GaveWay) return null
    // Without a browser nothing can be said about a game. Later there may be one.
    if (!(e instanceof PlaytestUnavailable)) logError(`own test of ${v.slug}`, e)
    result = { same: null, why: (e as Error).message.split('\n')[0]! }
  }
  if (signal?.aborted) return null
  const { same } = result, why = same ? null : (result.why ?? '').slice(0, 300)
  run(`INSERT INTO fair_versions(game_id, n, code, same, why, at) VALUES(?,?,?,?,?,?) ON CONFLICT(game_id, n) DO UPDATE SET code = excluded.code, same = excluded.same, why = excluded.why, at = excluded.at, tries = tries + 1`,
    v.id, v.n, code, same === null ? null : same ? 1 : 0, why, Date.now())
  // Whoever built this version may have filed it already.
  if (same === false && !get(`SELECT 1 FROM bugs WHERE game_id = ? AND version_n = ? AND message = ?`, v.id, v.n, NOT_SAME)) fileBug(v.id, v.n, NOT_SAME, notSameDetail(why!))
  return `${v.slug}: version ${v.n} ${same ? 'comes out the same when it is played again' : same === false ? `does not come out the same. ${why}` : `could not be tested. ${why}`}`
}
