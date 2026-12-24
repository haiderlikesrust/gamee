import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { listFiles } from './policy'

// A build on its way to a test program: one head in JSON, and the files behind each other. Only what a browser can ask for.

export interface Head { game: string; /** Sharpness of the screen. */ sharp: number; /** More words for the browser when it starts. */ args: string[]; files: { path: string; bytes: number }[] }
export type About = Omit<Head, 'files'>

const wanted = (p: string) => !p.startsWith('src/') && !p.endsWith('.map') && p !== 'screenshot.jpg'
/** Our largest game has 3 MB of its own. The engine and the photos are on the other side already. */
export const MOST_BYTES = 200 * 2 ** 20

export function pack(dir: string, about: About): Buffer {
  const files = listFiles(dir).filter((f) => wanted(f.path)).map((f) => ({ path: f.path, body: readFileSync(path.join(dir, f.path)) }))
  const head = Buffer.from(JSON.stringify({ ...about, files: files.map((f) => ({ path: f.path, bytes: f.body.length })) } satisfies Head)), size = Buffer.alloc(4)
  size.writeUInt32LE(head.length)
  return Buffer.concat([size, head, ...files.map((f) => f.body)])
}

/** Puts the files into a folder. Throws when it is not a parcel of ours, and nothing ever lands outside of that folder. */
export function unpack(parcel: Buffer, to: string): About {
  const wrong = () => new Error('This is not a build.')
  if (parcel.length < 6 || parcel.length > MOST_BYTES) throw wrong()
  const from = 4 + parcel.readUInt32LE(0)
  if (from > parcel.length) throw wrong()
  const h = JSON.parse(parcel.subarray(4, from).toString('utf8')) as Head
  if (typeof h.game !== 'string' || !/^[\w-]{1,64}$/.test(h.game) || typeof h.sharp !== 'number' || !Array.isArray(h.args) || !h.args.every((a) => typeof a === 'string') || !Array.isArray(h.files)) throw wrong()
  let at = from
  for (const f of h.files) {
    if (typeof f.path !== 'string' || !/^[\w-][\w./ -]*$/.test(f.path) || f.path.split('/').some((p) => p === '..' || p === '') || !Number.isSafeInteger(f.bytes) || f.bytes < 0 || at + f.bytes > parcel.length) throw wrong()
    const file = path.join(to, f.path)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, parcel.subarray(at, at += f.bytes))
  }
  return { game: h.game, sharp: h.sharp, args: h.args }
}
