import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import * as esbuild from 'esbuild'
import { ENGINE_FILES, LOOKS, type GameLook } from '../src/lib/types'

// Bundles the game engine with three.js into one file per look. Every game
// imports '@coinop/engine', and the look in its manifest decides which file that is.
//
//   npm run engine               every look that is there, side by side
//   npm run engine -- blocky     only this one
//
// games/engine is the core and is the soft look by itself. The other two are
// layers on top of it: their index.ts gives out everything of the core and adds
// to it. scripts/adopt-engine.ts brings such a layer in.

const root = path.resolve(import.meta.dirname, '..')
const SOURCES: Record<GameLook, string> = { soft: 'games/engine', real: 'games/engine-real', blocky: 'games/engine-blocky' }
/** Set ENGINE_OUT to build somewhere else, for example public/engine-test, without disturbing the site. */
export const engineRoot = path.resolve(root, process.env.ENGINE_OUT ?? 'public/engine')
export const enginePath = (look: GameLook) => path.join(engineRoot, 'v1', ENGINE_FILES[look])
/** The looks whose source is in games/ right now. */
export const looksHere = () => LOOKS.filter((l) => existsSync(path.join(root, SOURCES[l], 'index.ts')))

export async function buildEngine(look: GameLook = 'soft') {
  const began = Date.now(), outfile = enginePath(look)
  if (!looksHere().includes(look)) throw new Error(`There is no engine for the look "${look}": ${SOURCES[look]}/index.ts is missing.`)
  mkdirSync(path.dirname(outfile), { recursive: true })
  const r = await esbuild.build({
    entryPoints: [path.join(root, SOURCES[look], 'index.ts')], outfile, bundle: true, format: 'esm', target: 'es2022', platform: 'browser',
    minify: true, keepNames: false, sourcemap: false, legalComments: 'none', charset: 'utf8', treeShaking: true, metafile: true, logLevel: 'warning', tsconfig: path.join(root, 'tsconfig.json'),
    banner: { js: `/*! Coinop engine v1, ${look} look. Includes three.js (MIT), https://threejs.org */` },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const info = Object.values(r.metafile!.outputs)[0]!
  // Games may only import the engine by name, so it must not import anything itself.
  if (info.imports.length) throw new Error(`The ${look} engine still imports ${info.imports.map((i) => i.path).join(', ')}`)
  // Two copies of the core in one file would be two worlds that do not know each other.
  const cores = new Set(Object.keys(r.metafile!.inputs).flatMap((f) => /games\/(engine[\w-]*)\/boot\.ts$/.exec(f)?.[1] ?? []))
  if (cores.size !== 1) throw new Error(`The ${look} engine contains ${cores.size} cores (${[...cores].join(', ')}). It has to import games/engine only. Run: npx tsx scripts/adopt-engine.ts ${SOURCES[look]}`)
  return { look, file: outfile, bytes: statSync(outfile).size, exports: info.exports, ms: Date.now() - began }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const wanted = process.argv.slice(2), unknown = wanted.filter((w) => !(LOOKS as readonly string[]).includes(w))
  if (unknown.length) { console.error(`There is no look "${unknown[0]}". The looks are ${LOOKS.join(', ')}.`); process.exit(1) }
  const looks = wanted.length ? (wanted as GameLook[]) : looksHere()
  // One broken look does not keep the others from being built.
  const done = await Promise.allSettled(looks.map((l) => buildEngine(l)))
  done.forEach((d, i) => {
    if (d.status === 'rejected') { process.exitCode = 1; console.error(`${looks[i]}: not built. ${(d.reason as Error).message}`); return }
    const r = d.value
    console.log(`${r.look}: ${path.relative(root, r.file).replaceAll('\\', '/')}, ${Math.round(r.bytes / 1024)} KB, ${Math.round(gzipSync(readFileSync(r.file)).length / 1024)} KB compressed, ${r.exports.length} exports, ${r.ms} ms`)
  })
  const without = LOOKS.filter((l) => !looksHere().includes(l))
  if (!wanted.length && without.length) console.log(`No source yet for: ${without.join(', ')}. Games with that look say so when they are opened.`)
}
