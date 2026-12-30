import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { build } from 'esbuild'

// The template speaks of @ploot/engine, as every game does. Here it is bundled with the real engine and runs without a picture.
const root = fileURLToPath(new URL('..', import.meta.url))
export async function stage() {
  const dir = mkdtempSync(path.join(tmpdir(), 'planerace-')), file = path.join(dir, 'stage.mjs')
  try {
    await build({ entryPoints: [path.join(root, 'tests/planerace-stage.js')], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'error', define: { TESTER: 'false' }, alias: { '@ploot/engine': path.join(root, 'tests/planerace-engine.ts') } })
    const s = await import(/* @vite-ignore */ pathToFileURL(file).href)
    const bytes = (n: string) => inflateRawSync(readFileSync(path.join(root, 'public/game-assets/real/race', n))); s.useLand(bytes('land.bin'), bytes('far.bin')); return s as any
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
