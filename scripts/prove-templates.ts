import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { constants, setPriority, tmpdir } from 'node:os'
import path from 'node:path'
import { TEMPLATE_IDS, type TemplateId } from '../src/lib/types'

// Plays the starting games on this computer, which needs a graphics card, and writes down which files were played:
// games/proven.json. A server that finds the same files does not play them again, see src/lib/server/ai/base-state.ts.
// Run it before a release whenever a game or the engine has changed. tests/proven.test.ts says when that is.
//
//   npm run templates:prove            every game that has changed since it was last played
//   npm run templates:prove -- fps     only this one
//   npm run templates:prove -- --all   all of them

const root = path.resolve(import.meta.dirname, '..')
const args = process.argv.slice(2), named = args.filter((a) => !a.startsWith('--'))
const run = (what: string, ...more: string[]) => spawnSync(process.execPath, ['--import', 'tsx', path.join('scripts', what), ...more], { cwd: root, stdio: 'inherit' }).status === 0

async function main(data: string): Promise<string> {
  // The browser inherits this. Whoever works on this machine comes first.
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL)
  process.chdir(root)
  // Nothing here may touch the games of this computer.
  Object.assign(process.env, { DATA_DIR: data, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3000' })
  if (!run('build-engine.ts')) throw new Error('The engine could not be built.')
  const { baseHash, provenHash, PROVEN_FILE } = await import('../src/lib/server/ai/base-state')
  const { tryBase } = await import('../src/lib/server/ai/health')
  const { readManifest } = await import('../src/lib/server/ai/policy')
  const { drawsInSoftware } = await import('../src/lib/server/ai/stage')
  const { folderProblem, isHidden, templateDir } = await import('../src/lib/server/ai/templates')
  const games = TEMPLATE_IDS.filter((id) => !isHidden(id) && !folderProblem(id)), unknown = named.find((n) => !games.some((id) => id === n))
  if (unknown) throw new Error(`There is no starting game ${unknown}.`)
  if (await drawsInSoftware()) throw new Error('This computer has no graphics card that the browser can use. A game that looks right here proves nothing about the full look.')

  const hashOf = (id: TemplateId) => { const m = readManifest(templateDir(id)); if ('error' in m) throw new Error(`${id}: ${m.error}`); return baseHash(templateDir(id), m.manifest.look, true) }
  const before = Object.fromEntries(games.map((id) => [id, hashOf(id)])) as Record<TemplateId, string>
  const due = games.filter((id) => (named.length ? named.includes(id) : args.includes('--all') || provenHash(id) !== before[id]))
  if (!due.length) return `All ${games.length} starting games were played as they are. Nothing to do.`

  // First like a visitor, on a desktop and a phone, then exactly the way a server would do it.
  if (!run('check-templates.ts', '--no-build', ...due)) throw new Error('Nothing was written down, because a game has a problem.')
  const played: TemplateId[] = []
  for (const id of due) {
    const { state, why, again } = await tryBase(id)
    if (state !== 'opened' || why) throw new Error(`${id} does not count as played. ${why ?? ''}`)
    // The servers do not try that either, and winners are paid without a look by hand because of it.
    if (again?.same !== true) throw new Error(`${id} does not count as played: the same run does not come out the same twice. ${again?.why ?? ''}`)
    if (hashOf(id) !== before[id]) throw new Error(`${id} was changed while it was played. Run this again.`)
    console.log(`${id}: proven`)
    played.push(id)
  }
  // Always in the same order, so that a change shows only what has changed.
  const list = Object.fromEntries(games.map((id) => [id, played.includes(id) ? before[id] : provenHash(id)]).filter(([, hash]) => hash))
  writeFileSync(path.join(root, PROVEN_FILE), `${JSON.stringify(list, null, 2)}\n`)
  JSON.parse(readFileSync(path.join(root, PROVEN_FILE), 'utf8'))
  return `${played.length} of ${games.length} starting games were played and written to ${PROVEN_FILE}. Commit that file.`
}

const data = mkdtempSync(path.join(tmpdir(), 'ploot-prove-'))
main(data).then((said) => { console.log(said); return 0 }, (e: Error) => { console.error(e.message); return 1 }).then(async (code) => {
  const { db } = await import('../src/lib/server/db')
  try { db().close() } catch { /* It was never opened. */ }
  rmSync(data, { recursive: true, force: true, maxRetries: 5 })
  process.exit(code)
})
