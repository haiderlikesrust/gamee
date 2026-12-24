import { randomBytes } from 'node:crypto'
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { dataPath } from './env'
import { DAY } from './rate'

// Every build has scripts and styles with names of its own. A page that was opened before an update still asks for the old
// ones, and while the old and the new server run side by side, one may be asked for a file that only the other one has.
// So every build puts its files into the data folder before it answers anybody. What Next does not find in its own build
// comes from there, see "fallback" in next.config.ts.

/** The newest builds always stay, and every build for this long after the next one came. */
const KEEP_BUILDS = 3
const KEEP_FOR = 14 * DAY
/** Younger files than this may belong to a server that is just starting. */
const JUST_NOW = 60 * 60_000

const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
}

interface Build { id: string; /** When a server last started with it. */ at: number; files: string[] }

const folder = (...parts: string[]) => dataPath('static', ...parts)
/** Files below dir with / between the parts. None when there is no such folder. */
async function filesIn(dir: string): Promise<string[]> {
  const found = await readdir(/* turbopackIgnore: true */ dir, { recursive: true, withFileTypes: true }).catch(() => [])
  return found.filter((f) => f.isFile()).map((f) => path.relative(dir, path.join(f.parentPath, f.name)).replaceAll('\\', '/'))
}

const sizeOf = async (file: string) => (await stat(/* turbopackIgnore: true */ file).catch(() => null))?.size ?? -1

/** Writes aside first, so that nobody ever gets half a file. */
async function put(file: string, write: (part: string) => Promise<unknown>) {
  const part = `${file}.${randomBytes(4).toString('hex')}.part`
  await mkdir(/* turbopackIgnore: true */ path.dirname(file), { recursive: true })
  try {
    await write(part)
    await rename(/* turbopackIgnore: true */ part, file)
  } catch (e) {
    await rm(/* turbopackIgnore: true */ part, { force: true }).catch(() => {})
    throw e
  }
}

async function builds(): Promise<Build[]> {
  const read = await Promise.all((await filesIn(folder('builds'))).filter((f) => f.endsWith('.json')).map(async (f) => {
    try { return JSON.parse(await readFile(/* turbopackIgnore: true */ folder('builds', f), 'utf8')) as Build } catch { return null }
  }))
  return read.filter((b) => b !== null).sort((a, b) => b.at - a.at)
}

/** Puts the files of this build beside those of the builds before, and forgets builds that nobody has open any more. */
export async function keepFiles(dist: string, now = Date.now()): Promise<{ added: number; removed: number }> {
  const own = path.join(/* turbopackIgnore: true */ dist, 'static')
  const id = (await readFile(/* turbopackIgnore: true */ path.join(dist, 'BUILD_ID'), 'utf8')).trim()
  if (!/^[\w-]+$/.test(id)) throw new Error('This build has no usable name.')
  const files = await filesIn(own)
  // The list comes first. Another server that tidies up right now then leaves these files alone.
  await put(folder('builds', `${id}.json`), (part) => writeFile(/* turbopackIgnore: true */ part, JSON.stringify({ id, at: now, files } satisfies Build)))
  let added = 0
  for (const f of files) {
    const from = path.join(/* turbopackIgnore: true */ own, f)
    // The name says what is in it. Another size means that the power went while it was written.
    if (await sizeOf(folder('files', f)) === await sizeOf(from)) continue
    await put(folder('files', f), (part) => copyFile(/* turbopackIgnore: true */ from, part))
    added++
  }
  return { added, removed: await forget(id, now) }
}

async function forget(own: string, now: number): Promise<number> {
  const all = await builds()
  // Without our own list something is wrong with the folder, and then nothing is thrown away.
  if (!all.some((b) => b.id === own)) return 0
  const stays = all.filter((_, i) => i < KEEP_BUILDS || all[i - 1]!.at > now - KEEP_FOR)
  const wanted = new Set(stays.flatMap((b) => b.files))
  let removed = 0
  for (const f of await filesIn(folder('files'))) {
    if (wanted.has(f)) continue
    const s = await stat(/* turbopackIgnore: true */ folder('files', f)).catch(() => null)
    if (!s || Math.max(s.mtimeMs, s.ctimeMs) > now - JUST_NOW) continue
    await rm(/* turbopackIgnore: true */ folder('files', f), { force: true })
    removed++
  }
  for (const b of all) if (!stays.includes(b)) await rm(/* turbopackIgnore: true */ folder('builds', `${b.id}.json`), { force: true })
  return removed
}

/** A file of an older or a newer build, by the parts of its address. Null when there is none. */
export async function oldFile(parts: string[]): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string } | null> {
  if (!parts.length || parts.some((p) => p === '' || p.startsWith('.') || /[/\\:\0]/.test(p))) return null
  const type = TYPES[path.extname(parts.at(-1)!).toLowerCase()]
  if (!type) return null
  try { return { bytes: new Uint8Array(await readFile(/* turbopackIgnore: true */ folder('files', ...parts))), type } } catch { return null }
}
