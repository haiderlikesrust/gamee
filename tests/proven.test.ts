import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, expect, test, vi } from 'vitest'
import { baseHash, PROVEN_FILE, provenHash } from '../src/lib/server/ai/base-state'
import { readManifest } from '../src/lib/server/ai/policy'
import { folderProblem, templateDir } from '../src/lib/server/ai/templates'
import { ENGINE_FILES, LOOKS, TEMPLATE_IDS } from '../src/lib/types'

// games/proven.json tells a server without a graphics card which starting games were already played. No browser is needed to
// see whether it still fits. Needs the engine: npm run engine.

const temp = mkdtempSync(path.join(tmpdir(), 'ploot-proven-'))
afterAll(() => { vi.restoreAllMocks(); rmSync(temp, { recursive: true, force: true }) })
const lookOf = (id: (typeof TEMPLATE_IDS)[number]) => { const m = readManifest(templateDir(id)); if ('error' in m) throw new Error(m.error); return m.manifest.look }

test('every starting game was played as it is now, with the engine as it is now', () => {
  for (const look of LOOKS) expect(existsSync(path.resolve('public/engine/v1', ENGINE_FILES[look])), 'Run "npm run engine" first').toBe(true)
  const games = TEMPLATE_IDS.filter((id) => !folderProblem(id))
  expect(games.length).toBeGreaterThan(8)
  const changed = games.filter((id) => provenHash(id) !== baseHash(templateDir(id), lookOf(id), true))
  expect(changed, 'These games or their engine have changed since they were last played. On a computer with a graphics card run "npm run engine" and "npm run templates:prove", and commit games/proven.json').toEqual([])
  expect(Object.keys(JSON.parse(readFileSync(PROVEN_FILE, 'utf8')) as object)).toEqual(games)
})

test('a hash only depends on the names and the bytes of the files, and on the engine', () => {
  const write = (dir: string, files: string[]) => { for (const f of files) { mkdirSync(path.dirname(path.join(temp, dir, f)), { recursive: true }); writeFileSync(path.join(temp, dir, f), `// ${f}\n`) } return path.join(temp, dir) }
  vi.spyOn(process, 'cwd').mockReturnValue(temp)
  mkdirSync(path.join(temp, 'public/engine/v1'), { recursive: true })
  writeFileSync(path.join(temp, 'public/engine/v1', ENGINE_FILES.soft), 'engine')
  // "ä" and "Z" change places from one language to the next.
  const files = ['main.js', 'Zebra.js', 'ähre.js', 'assets/a.webp', 'assets-b.js', 'B.js', 'a.js']
  const one = baseHash(write('one', files), 'soft'), two = baseHash(write('elsewhere/two', [...files].reverse()), 'soft')
  expect(one).toBe(two)
  // Written down once. When this changes, every list in the world is out of date.
  expect(one).toBe('2772ed795b7ebdc46fe916d6fedbd4a4c5ad85216926bffbc6403969f4b8e5a9')
  // An editor on Windows can leave its own line ends behind, and git gives everybody else the usual ones. Pictures are left alone.
  writeFileSync(path.join(temp, 'one/a.js'), '// a.js\r\n')
  expect(baseHash(path.join(temp, 'one'), 'soft', true)).toBe(one)
  writeFileSync(path.join(temp, 'one/assets/a.webp'), '// assets/a.webp\r\n')
  expect(baseHash(path.join(temp, 'one'), 'soft', true)).not.toBe(one)
  writeFileSync(path.join(temp, 'one/assets/a.webp'), '// assets/a.webp\n')
  writeFileSync(path.join(temp, 'one/a.js'), '// a.js\n ')
  expect(baseHash(path.join(temp, 'one'), 'soft', true)).not.toBe(two)
  expect(provenHash('fps')).toBeNull()
  mkdirSync(path.join(temp, 'games'))
  // Half a file, another kind of file, and an old list that knows this game with other bytes: none of them proves anything.
  for (const [i, text] of ['{ half a file', 'null', '[]', '"fps"', '{"fps":true}', '{"fps":{"hash":"x"}}', ''].entries()) {
    writeFileSync(path.join(temp, PROVEN_FILE), text)
    utimesSync(path.join(temp, PROVEN_FILE), i + 1, i + 1)
    expect(provenHash('fps'), text).toBeNull()
  }
  writeFileSync(path.join(temp, PROVEN_FILE), JSON.stringify({ fps: 'an older one' }))
  expect(provenHash('fps')).not.toBe(two)
  // Another engine under the same game is another game.
  writeFileSync(path.join(temp, 'public/engine/v1', ENGINE_FILES.soft), 'engine 2')
  expect(baseHash(path.join(temp, 'elsewhere/two'), 'soft', true)).not.toBe(two)
})
