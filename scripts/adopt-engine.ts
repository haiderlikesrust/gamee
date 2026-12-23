import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

// Brings an engine layer in. Layers used to be written against a staging copy of
// the core called engine-next. This points them at games/engine.
//
//   npx tsx scripts/adopt-engine.ts                          every layer in games/
//   npx tsx scripts/adopt-engine.ts games/engine-real        one layer that is already here
//   npx tsx scripts/adopt-engine.ts C:/other/games/engine-real   copies it to games/engine-real first
//   options: --replace   the copy may take the place of the layer that is here
//
// Run it as often as you like: a layer that is in order stays as it is.

const root = path.resolve(import.meta.dirname, '..'), games = path.join(root, 'games')
const OLD = /\bengine-next\b/g
const IMPORT = /\b(?:from|import)\s*\(?\s*['"](\.\.?\/[^'"]+)['"]/g

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name)) : e.isFile() ? [path.join(dir, e.name)] : [])

/** Turns the text of one file of a layer to games/engine. */
export const adopt = (text: string) => text.replace(OLD, 'engine')

function bring(from: string, replace: boolean): string {
  const name = path.basename(from)
  if (!/^engine-[a-z]+$/.test(name)) throw new Error(`"${name}" is not the name of an engine layer. It has to be like engine-real.`)
  if (!existsSync(path.join(from, 'index.ts'))) throw new Error(`${from} has no index.ts.`)
  if (path.dirname(from) === games) return from
  const to = path.join(games, name)
  if (existsSync(to)) {
    if (!replace) throw new Error(`games/${name} is already here. Add --replace to put the other one in its place.`)
    rmSync(to, { recursive: true })
  }
  cpSync(from, to, { recursive: true })
  console.log(`Copied ${from} to games/${name}`)
  return to
}

function main() {
  const args = process.argv.slice(2), named = args.filter((a) => !a.startsWith('--')).map((a) => path.resolve(root, a))
  const dirs = named.length ? named.map((d) => bring(d, args.includes('--replace'))) : readdirSync(games).filter((n) => /^engine-(?!next$)[a-z]+$/.test(n)).map((n) => path.join(games, n))
  let lost = 0
  for (const dir of dirs) {
    let changed = 0
    for (const f of files(dir).filter((f) => /\.(ts|md|json)$/.test(f))) {
      const old = readFileSync(f, 'utf8'), now = adopt(old)
      if (now !== old) { writeFileSync(f, now); changed++ }
      if (!f.endsWith('.ts')) continue
      for (const [, to] of now.matchAll(IMPORT)) {
        const at = path.resolve(path.dirname(f), to!)
        if (!existsSync(`${at}.ts`) && !existsSync(path.join(at, 'index.ts')) && !existsSync(at)) { lost++; console.error(`${path.relative(root, f).replaceAll('\\', '/')} imports ${to}, which does not exist.`) }
      }
    }
    console.log(`${path.relative(root, dir).replaceAll('\\', '/')}: ${changed ? `${changed} files now point to games/engine` : 'already points to games/engine'}`)
  }
  if (lost) process.exitCode = 1
  else console.log('Next: npm run typecheck, npm run engine')
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try { main() } catch (e) { console.error((e as Error).message); process.exit(1) }
}
