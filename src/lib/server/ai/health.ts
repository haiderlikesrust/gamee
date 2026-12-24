import path from 'node:path'
import { TEMPLATE_IDS, type TemplateId } from '../../types'
import { dataPath } from '../env'
import { logError } from '../http'
import { baseHash, baseState, noteBase, type BaseState } from './base-state'
import { playtest } from './playtest'
import { readManifest } from './policy'
import { PlaytestUnavailable } from './stage'
import { folderProblem, templateDir } from './templates'
import { build, copySource, removeDir } from './versions'

// Every finished game is built and opened once per version of its files, before many coins start from it. One that does
// not run is not offered and starts no coin until its files change or a later try works. Only the worker does this.

/** Long enough for a run to start and for the bot to play a little. */
const SECONDS = 10
/** After a failure, and where no browser could be started. */
const AGAIN_MS = 60 * 60_000

/** Drawn without a graphics card, a good game can look frozen. A failure there says something about the machine and nothing about the game. */
const CANNOT_TELL = 'This machine has no graphics card, so nobody can tell here whether it runs.'
/** Trying again on the same machine would end the same way and keep the browser busy for hours. */
const isDue = (s: BaseState | null, hash: string) => !s || s.hash !== hash || (s.state !== 'opened' && !s.why?.startsWith(CANNOT_TELL) && Date.now() - s.at > AGAIN_MS)

/** Builds and plays one base in a folder of its own that is gone afterwards. */
export async function tryBase(id: TemplateId, signal?: AbortSignal): Promise<Omit<BaseState, 'at' | 'hash'>> {
  const dir = dataPath('bases', id), src = path.join(dir, 'src'), out = path.join(dir, 'out')
  try {
    // The same way a launch does it.
    copySource(templateDir(id), src)
    const built = await build(src, out, `base-${id}`)
    if ('problems' in built) return { state: 'failed', why: `It does not build. ${built.problems.split('\n')[0]!.slice(0, 200)}` }
    try {
      const play = () => playtest(`base-${id}`, out, { seconds: SECONDS, signal })
      let { report } = await play()
      if (!report.ok && report.software) return { state: 'built', why: `${CANNOT_TELL} ${report.reasons.join(' ')}`.slice(0, 300) }
      // A machine that was busy for a moment must not take a game off the list.
      if (!report.ok) report = (await play()).report
      if (report.ok) return { state: 'opened' }
      const why = report.reasons.join(' ').slice(0, 300)
      // It started, it was played and nothing went wrong, only slowly. That is about this machine, and players have their own.
      const onlySlow = report.reasons.length > 0 && report.reasons.every((r) => /frames per second/.test(r))
      return { state: onlySlow ? 'opened' : 'failed', why }
    } catch (e) {
      // Nobody can open it here. A clean build is enough then, and the admin page says so.
      if (e instanceof PlaytestUnavailable) return { state: 'built', why: e.message.slice(0, 300) }
      throw e
    }
  } finally {
    try { removeDir(dir) } catch (e) { logError(`test folder of ${id}`, e) }
  }
}

/** Looks at the first base that nobody has tried in this version. One at a time, because a browser is heavy. Returns a line for the log. */
export async function checkBases(signal?: AbortSignal): Promise<string | null> {
  for (const id of TEMPLATE_IDS) {
    // Half a folder is somebody still writing it.
    if (folderProblem(id)) continue
    const m = readManifest(templateDir(id))
    if ('error' in m) continue
    const hash = baseHash(templateDir(id), m.manifest.look, true)
    const before = baseState(id)
    if (!isDue(before, hash)) continue
    const now = await tryBase(id, signal)
    if (signal?.aborted) return null
    // The files may have changed while they were played.
    if (baseHash(templateDir(id), m.manifest.look, true) !== hash) return null
    noteBase(id, { hash, ...now })
    return now.state === 'opened' ? `${id} was built and opened, and runs` : now.state === 'built' ? `${id} builds. Nobody has seen it run here. ${now.why}` : `${id} does not run and is not offered. ${now.why}`
  }
  return null
}
