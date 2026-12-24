import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, expect, test } from 'vitest'

// A page that was opened before an update asks for the scripts of its own build.

const DIR = mkdtempSync(path.join(tmpdir(), 'ploot-old-'))
Object.assign(process.env, { DATA_DIR: path.join(DIR, 'data'), CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3101' })
const { keepFiles, oldFile } = await import('../src/lib/server/old-files')
afterAll(() => rmSync(DIR, { recursive: true, force: true }))

const DAY = 86_400_000
/** A build folder as Next leaves it. */
function build(id: string, files: Record<string, string>) {
  const dist = path.join(DIR, id)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dist, 'static', name)), { recursive: true })
    writeFileSync(path.join(dist, 'static', name), text)
  }
  writeFileSync(path.join(dist, 'BUILD_ID'), id)
  return dist
}
const text = async (...parts: string[]) => { const f = await oldFile(parts); return f && new TextDecoder().decode(f.bytes) }
const kept = path.join(DIR, 'data', 'static', 'files')
const age = (name: string) => utimesSync(path.join(kept, name), new Date(0), new Date(0))

test('an old page and a new page both find their scripts, whoever is asked', async () => {
  expect(await keepFiles(build('one', { 'chunks/a-1.js': 'a1', 'chunks/same-1.js': 'same', 'one/_buildManifest.js': 'm1' }))).toEqual({ added: 3, removed: 0 })
  expect(await keepFiles(build('two', { 'chunks/a-2.js': 'a2', 'chunks/same-1.js': 'same', 'css/x.css': 'x{}' }))).toEqual({ added: 2, removed: 0 })
  expect(await text('chunks', 'a-1.js')).toBe('a1')
  expect(await text('chunks', 'a-2.js')).toBe('a2')
  expect((await oldFile(['css', 'x.css']))?.type).toContain('text/css')
  expect(await keepFiles(path.join(DIR, 'two'))).toEqual({ added: 0, removed: 0 })
})

test('a file that was cut off by a power cut is put there again, and nothing half written is left', async () => {
  writeFileSync(path.join(kept, 'chunks', 'a-2.js'), '')
  expect(await keepFiles(path.join(DIR, 'two'))).toMatchObject({ added: 1 })
  expect(await text('chunks', 'a-2.js')).toBe('a2')
  expect(readdirSync(DIR, { recursive: true }).filter((f) => String(f).endsWith('.part'))).toEqual([])
})

test('only files of a build are given out', async () => {
  writeFileSync(path.join(DIR, 'data', 'ploot.db'), 'secret')
  writeFileSync(path.join(DIR, 'data', 'static', 'secret.js'), 'secret')
  for (const parts of [[], ['..', 'secret.js'], ['..', '..', 'ploot.db'], ['../secret.js'], ['..\\secret.js'], ['chunks', '..', '..', 'secret.js'], ['chunks'], ['C:', 'x.js'], ['chunks', 'a-1.js\0'], ['chunks', 'nothing.js'], ['', 'chunks', 'a-1.js']]) {
    expect(await oldFile(parts), parts.join('/')).toBeNull()
  }
})

test('the last three builds stay, and any build for two weeks after the next one came', async () => {
  const from = Date.now()
  rmSync(path.join(DIR, 'data', 'static'), { recursive: true })
  for (const [i, id] of ['b1', 'b2', 'b3', 'b4', 'b5'].entries()) await keepFiles(build(id, { [`${id}.js`]: id, 'shared.js': 's' }), from + i * 1000)
  expect(existsSync(path.join(kept, 'b1.js'))).toBe(true)
  // Thirteen days later nothing is old enough, fifteen days later the first two are.
  expect(await keepFiles(path.join(DIR, 'b5'), from + 13 * DAY)).toEqual({ added: 0, removed: 0 })
  expect(await keepFiles(path.join(DIR, 'b5'), from + 15 * DAY)).toEqual({ added: 0, removed: 2 })
  expect(readdirSync(kept).sort()).toEqual(['b3.js', 'b4.js', 'b5.js', 'shared.js'])
  expect(readdirSync(path.join(DIR, 'data', 'static', 'builds')).sort()).toEqual(['b3.json', 'b4.json', 'b5.json'])
})

test('files that a server has only just put there stay, even when no list names them yet', async () => {
  writeFileSync(path.join(kept, 'starting.js'), 'new')
  expect(await keepFiles(path.join(DIR, 'b5'))).toEqual({ added: 0, removed: 0 })
  expect(existsSync(path.join(kept, 'starting.js'))).toBe(true)
  age('starting.js')
})

test('a data folder that takes nothing is an error for whoever starts, and no page falls over it', async () => {
  rmSync(path.join(DIR, 'data', 'static'), { recursive: true })
  writeFileSync(path.join(DIR, 'data', 'static'), 'not a folder')
  await expect(keepFiles(path.join(DIR, 'b5'))).rejects.toThrow()
  expect(await oldFile(['b5.js'])).toBeNull()
})
