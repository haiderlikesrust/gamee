import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

// The painted pictures of the demo coins, so that the preview looks the way the site will
// look with a key. They were made with the words of src/lib/server/ai/cover-prompt.ts and
// belong to exactly these coins. Nothing in src/ knows them.

const HERE = import.meta.dirname

/** Slugs that have a picture. */
export const DEMO_COVERS = readdirSync(HERE).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5))

/** Gives every demo coin that is in this database its picture. Returns how many got one. */
export async function hangCovers(): Promise<number> {
  const { env } = await import('../../src/lib/server/env')
  if (env().CHAIN_MODE !== 'demo' || env().AI_MODE !== 'demo') throw new Error('These pictures are only for demo mode.')
  const { run } = await import('../../src/lib/server/db')
  const { saveImage } = await import('../../src/lib/server/uploads')
  let hung = 0
  for (const slug of DEMO_COVERS) {
    const cover = await saveImage(readFileSync(path.join(HERE, `${slug}.webp`)), { width: 1200, height: 800 })
    hung += Number(run('UPDATE games SET cover = ? WHERE slug = ?', cover, slug).changes)
  }
  return hung
}
