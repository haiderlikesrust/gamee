import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'
import { packedDir, packedName } from './files'

// Packs scripts, styles and engines as small as they get, once, after "next build": npm run pack. That takes half a minute, far
// too long for somebody who waits. An engine is 990 KB for a browser when the site packs it while it is asked, and 750 KB after this.
// Without this step everything works the same and is only larger.

const [br, gz] = [promisify(brotliCompress), promisify(gzip)]
const PACKS = /\.(js|css|json|map|txt|svg|glb|hdr|wasm|bin)$/
/** Below this the headers around it are larger than what is saved. */
const LEAST = 1000

async function main() {
  const root = process.cwd(), dist = path.resolve(root, process.env.NEXT_DIST_DIR || '.next'), out = packedDir(dist), began = Date.now()
  await mkdir(out, { recursive: true })
  const files = (await Promise.all([path.join(root, 'public'), path.join(dist, 'static')].map((d) => readdir(d, { recursive: true, withFileTypes: true }))))
    .flat().filter((e) => e.isFile() && PACKS.test(e.name)).map((e) => path.join(e.parentPath, e.name))
  let before = 0, after = 0, next = 0
  // Two at a time, because the build may only use two cores of the server.
  await Promise.all([0, 1].map(async () => {
    for (let f = files[next++]; f; f = files[next++]) {
      const body = await readFile(f), name = path.join(out, packedName(body))
      if (body.length < LEAST || existsSync(`${name}.br`)) continue
      const [b, g] = await Promise.all([br(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 22, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }), gz(body, { level: 9 })])
      await Promise.all([writeFile(`${name}.br`, b), writeFile(`${name}.gz`, g)])
      before += g.length; after += b.length
    }
  }))
  console.log(`${files.length} files packed in ${((Date.now() - began) / 1000).toFixed(0)} s: ${(before / 2 ** 20).toFixed(1)} MB with gzip, ${(after / 2 ** 20).toFixed(1)} MB with brotli.`)
}

main().catch((e: unknown) => { console.error((e as Error).message); process.exit(1) })
