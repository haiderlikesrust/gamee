import path from 'node:path'
import { TEMPLATE_IDS, type TemplateId } from '../../types'
import { dataPath } from '../env'
import { logError } from '../http'
import { baseHash, baseState, noteBase, provenHash, wantedBase, type BaseState } from './base-state'
import { playtest } from './playtest'
import { readManifest } from './policy'
import { PlaytestUnavailable, TooSlowHere } from './stage'
import { folderProblem, isHidden, templateDir } from './templates'
import { build, copySource, removeDir } from './versions'

// Every finished game is built and opened once per version of its files, before many coins start from it. One that does
// not run is not offered and starts no coin until its files change or a later try works. Only the worker does this.
// Those that were played before the release (npm run templates:prove) are only built here, which takes a second, unless a
// game that was made from one fails its check later.

/** Long enough for a run to start and for the bot to play a little. */
const SECONDS = 10
/** After a failure, and where no browser could be started. */
const AGAIN_MS = 60 * 60_000

const isDue = (s: BaseState | null, hash: string) => !s || s.hash !== hash || (s.state !== 'opened' && Date.now() - s.at > AGAIN_MS)

/** Builds and plays one base in a folder of its own that is gone afterwards. With play: false it only builds it. */
export async function tryBase(id: TemplateId, signal?: AbortSignal, before: BaseState | null = null, o = { play: true }): Promise<Omit<BaseState, 'at' | 'hash'>> {
  const dir = dataPath('bases', id), src = path.join(dir, 'src'), out = path.join(dir, 'out')
  try {
    // The same way a launch does it.
    copySource(templateDir(id), src)
    const built = await build(src, out, `base-${id}`)
    if ('problems' in built) return { state: 'failed', why: `It does not build. ${built.problems.split('\n')[0]!.slice(0, 200)}` }
    if (!o.play) return { state: 'opened' }
    try {
      const play = () => playtest(`base-${id}`, out, { seconds: SECONDS, twice: true, signal })
      let { report } = await play()
      // A machine that was busy for a moment must not take a game off the list.
      if (!report.ok) report = (await play()).report
      if (report.ok) return { state: 'opened', ...(report.again && { again: report.again }) }
      const why = report.reasons.join(' ').slice(0, 300)
      // It started, it was played and nothing went wrong, only slowly. That is about this machine, and players have their own.
      const onlySlow = report.reasons.length > 0 && report.reasons.every((r) => /frames per second/.test(r))
      return { state: onlySlow ? 'opened' : 'failed', why }
    } catch (e) {
      // A machine that is only slow today does not take back what it has seen on a better day.
      if (e instanceof TooSlowHere && before?.state === 'failed') return { state: 'failed', why: before.why }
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
  const taken: string[] = [], first = wantedBase()
  for (const id of [...TEMPLATE_IDS].sort((a, b) => Number(b === first) - Number(a === first))) {
    // Half a folder is somebody still writing it.
    if (isHidden(id) || folderProblem(id)) continue
    const m = readManifest(templateDir(id))
    if ('error' in m) continue
    const hash = baseHash(templateDir(id), m.manifest.look, true)
    const before = baseState(id)
    // The list says that it runs, and this machine has no reason of its own to think otherwise.
    const proven = hash === provenHash(id), doubted = before?.hash === hash && before.own === true
    if (proven && !doubted) {
      if (before?.hash === hash && before.state === 'opened') continue
      const now = await tryBase(id, signal, null, { play: false })
      if (baseHash(templateDir(id), m.manifest.look, true) !== hash) return null
      noteBase(id, { hash, ...now, ...(now.state === 'failed' && { own: true }) })
      if (now.state === 'opened') { taken.push(id); continue }
      return `${id} does not run and is not offered. ${now.why}`
    }
    // A doubt is a reason to look at once.
    if (!isDue(before, hash) && !(doubted && before.state === 'built')) continue
    // Say this first. The next look goes on with the others.
    if (taken.length) break
    const tried = await tryBase(id, signal, before?.hash === hash ? before : null)
    if (signal?.aborted) return null
    // The files may have changed while they were played.
    if (baseHash(templateDir(id), m.manifest.look, true) !== hash) return null
    // Where nobody can say, the list is still right.
    const now: typeof tried = proven && tried.state === 'built' ? { state: 'opened' } : tried
    noteBase(id, { hash, ...now, ...(doubted && now.state !== 'built' && { own: true }) })
    return now.state === 'opened' ? `${id} was built and opened, and runs${now.again?.same === false ? `. The same run does not come out the same twice. ${now.again.why ?? ''}` : ''}` : now.state === 'built' ? `${id} builds. Nobody could play it here. ${now.why}` : `${id} does not run and is not offered. ${now.why}`
  }
  return taken.length ? `${taken.join(', ')}: played before this release, so not again here` : null
}
