import { mkdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import * as esbuild from 'esbuild'

// Bundles the game engine with three.js into one file that every game imports.
// Run it with: npm run engine

const root = path.resolve(import.meta.dirname, '..')
// A copy of the engine can be worked on without disturbing the live one:
// ENGINE_DIR=games/engine-next ENGINE_OUT=public/engine-next npm run engine
const source = path.resolve(root, process.env.ENGINE_DIR ?? 'games/engine')
export const engineRoot = path.resolve(root, process.env.ENGINE_OUT ?? 'public/engine')
const out = path.join(engineRoot, 'v1/engine.js')

export async function buildEngine(outfile = out) {
  mkdirSync(path.dirname(outfile), { recursive: true })
  const r = await esbuild.build({
    entryPoints: [path.join(source, 'index.ts')], outfile, bundle: true, format: 'esm', target: 'es2022', platform: 'browser',
    minify: true, keepNames: false, sourcemap: false, legalComments: 'none', charset: 'utf8', treeShaking: true, metafile: true, logLevel: 'warning', tsconfig: path.join(root, 'tsconfig.json'),
    banner: { js: '/*! Coinop engine v1. Includes three.js (MIT), https://threejs.org */' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const code = r.metafile!.outputs
  const info = Object.values(code)[0]!
  // Games may only import the engine by name, so it must not import anything itself.
  if (info.imports.length) throw new Error(`The engine bundle still imports ${info.imports.map((i) => i.path).join(', ')}`)
  return { file: outfile, bytes: statSync(outfile).size, exports: info.exports }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const t = Date.now()
  const r = await buildEngine()
  const { readFileSync } = await import('node:fs')
  console.log(`Built ${path.relative(root, r.file).replaceAll('\\', '/')}: ${Math.round(r.bytes / 1024)} KB, ${Math.round(gzipSync(readFileSync(r.file)).length / 1024)} KB compressed, ${r.exports.length} exports, ${Date.now() - t} ms`)
}
