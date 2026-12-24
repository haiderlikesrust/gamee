import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import * as esbuild from 'esbuild'
import { ENGINE_FILES, LOOKS, TESTER_ENGINE, type GameLook } from '../src/lib/types'

// Bundles the game engine with three.js into one file per look. Every game
// imports '@ploot/engine', and the look in its manifest decides which file that is.
//
// Every look is built twice. The files in public/ are what players get, and there is no
// test player in them. The ones in engine-test/ have it. Only our own tests open those
// (ai/stage.ts), and they must never lie in public/: whoever has the test player can let
// it play for prizes.
//
//   npm run engine               every look that is there, side by side
//   npm run engine -- blocky     only this one
//
// games/engine is the core and is the soft look by itself. The other two are
// layers on top of it: their index.ts gives out everything of the core and adds
// to it. scripts/adopt-engine.ts brings such a layer in.

const root = path.resolve(import.meta.dirname, '..')
const SOURCES: Record<GameLook, string> = { soft: 'games/engine', real: 'games/engine-real', blocky: 'games/engine-blocky' }
/** Set ENGINE_OUT to build somewhere else, for example public/engine-new, without disturbing the site. */
export const engineRoot = path.resolve(root, process.env.ENGINE_OUT ?? 'public/engine')
export const enginePath = (look: GameLook) => path.join(engineRoot, 'v1', ENGINE_FILES[look])
/** The engine with the test player. Never in public/, wherever the other one goes. */
export const testerRoot = path.join(root, process.env.ENGINE_OUT ? `${TESTER_ENGINE}-${path.basename(engineRoot)}` : TESTER_ENGINE)
export const testerPath = (look: GameLook) => path.join(testerRoot, 'v1', ENGINE_FILES[look])
/** The looks whose source is in games/ right now. */
export const looksHere = () => LOOKS.filter((l) => existsSync(path.join(root, SOURCES[l], 'index.ts')))

const core = path.join(root, SOURCES.soft)

/** three.js gives every object a random name. How many it makes depends on the graphics card, so it must not use up the chance of the run. */
const names: esbuild.Plugin = {
  name: 'names-of-their-own',
  setup(b) {
    b.onLoad({ filter: /three[\\/]build[\\/]three\.core\.js$/ }, (a) => {
      const all = readFileSync(a.path, 'utf8'), from = all.indexOf('function generateUUID'), to = all.indexOf('\n}', from), body = all.slice(from, to)
      if (from < 0 || !body.includes('Math.random()')) throw new Error('three.js makes its names in another way now. See names in scripts/build-engine.ts.')
      return { contents: `import { free as ownChance } from ${JSON.stringify(path.join(core, 'free.ts'))};\n${all.slice(0, from)}${body.replaceAll('Math.random()', 'ownChance()')}${all.slice(to)}`, loader: 'js', resolveDir: path.dirname(a.path) }
    })
  },
}

/** Math that is the same everywhere has to be there before three.js works anything out, so it stands in front of the whole file. */
async function sureMath(): Promise<string> {
  const r = await esbuild.build({ stdin: { contents: "import { makeSure } from './sure'; makeSure()", resolveDir: core, loader: 'ts' }, bundle: true, write: false, format: 'iife', minify: true, target: 'es2022' })
  return r.outputFiles[0]!.text
}

export async function buildEngine(look: GameLook = 'soft', tester = false) {
  const began = Date.now(), outfile = tester ? testerPath(look) : enginePath(look)
  if (!looksHere().includes(look)) throw new Error(`There is no engine for the look "${look}": ${SOURCES[look]}/index.ts is missing.`)
  mkdirSync(path.dirname(outfile), { recursive: true })
  const r = await esbuild.build({
    entryPoints: [path.join(root, SOURCES[look], 'index.ts')], outfile, bundle: true, format: 'esm', target: 'es2022', platform: 'browser',
    minify: true, keepNames: false, sourcemap: false, legalComments: 'none', charset: 'utf8', treeShaking: true, metafile: true, logLevel: 'warning', tsconfig: path.join(root, 'tsconfig.json'),
    banner: { js: `/*! Ploot engine v1, ${look} look. Includes three.js (MIT), https://threejs.org */\n${await sureMath()}` }, plugins: [names], supported: { 'exponent-operator': false },
    define: { 'process.env.NODE_ENV': '"production"', TESTER: String(tester) },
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
  const done = await Promise.allSettled(looks.map(async (l) => { const [r] = await Promise.all([buildEngine(l), buildEngine(l, true)]); return r }))
  done.forEach((d, i) => {
    if (d.status === 'rejected') { process.exitCode = 1; console.error(`${looks[i]}: not built. ${(d.reason as Error).message}`); return }
    const r = d.value
    console.log(`${r.look}: ${path.relative(root, r.file).replaceAll('\\', '/')}, ${Math.round(r.bytes / 1024)} KB, ${Math.round(gzipSync(readFileSync(r.file)).length / 1024)} KB compressed, ${r.exports.length} exports, ${r.ms} ms`)
  })
  if (done.some((d) => d.status === 'fulfilled')) console.log(`With the test player, only for our own tests: ${path.relative(root, testerRoot).replaceAll('\\', '/')}`)
  const without = LOOKS.filter((l) => !looksHere().includes(l))
  if (!wanted.length && without.length) console.log(`No source yet for: ${without.join(', ')}. Games with that look say so when they are opened.`)
}
