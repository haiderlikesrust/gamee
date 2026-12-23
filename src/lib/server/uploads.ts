import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { dataPath } from './env'
import { fail, HttpError } from './http'

// Pictures people upload and pictures the builder makes. They live in the data
// folder next to the database, so one backup holds everything.

/**
 * Writes a file whose name says what is in it. It is written aside first: browsers keep these for a year, so nobody may
 * ever get half of one. Two can make the same file at once. Windows then refuses the second, which finds what it wanted.
 */
export async function writeOnce(file: string, bytes: Uint8Array): Promise<void> {
  if (existsSync(/* turbopackIgnore: true */ file)) return
  await mkdir(/* turbopackIgnore: true */ path.dirname(file), { recursive: true })
  const part = `${file}.${randomBytes(4).toString('hex')}.part`
  await writeFile(/* turbopackIgnore: true */ part, bytes)
  try { await rename(/* turbopackIgnore: true */ part, file) } catch (e) {
    await rm(/* turbopackIgnore: true */ part, { force: true })
    if (!existsSync(/* turbopackIgnore: true */ file)) throw e
  }
}

interface Shape { width: number; height: number; /** Smaller pictures than this are refused. */ minSide?: number }

/** Decodes the picture, crops it to exactly this size and writes only its pixels. Returns its public path. */
export async function saveImage(bytes: Uint8Array, { width, height, minSide = 1 }: Shape): Promise<string> {
  const { default: sharp } = await import('sharp')
  let out: Buffer
  try {
    const image = sharp(bytes, { limitInputPixels: 50_000_000, failOn: 'error' })
    const seen = await image.metadata()
    if (seen.format !== 'png' && seen.format !== 'jpeg' && seen.format !== 'webp') fail(415, 'bad_image', 'Use a PNG, JPG or WebP picture.')
    if (Math.min(seen.width, seen.height) < minSide) fail(400, 'small_image', `That picture is ${seen.width} x ${seen.height} pixels. Use one that is at least ${minSide} x ${minSide}.`)
    out = await image.rotate().resize({ width, height, fit: 'cover' }).webp({ quality: 88 }).toBuffer()
  } catch (e) {
    if (e instanceof HttpError) throw e
    fail(415, 'bad_image', 'That file could not be read as a picture. Use a PNG, JPG or WebP up to 50 megapixels.')
  }
  const name = `${createHash('sha256').update(out).digest('hex').slice(0, 24)}.webp`
  await writeOnce(dataPath('uploads', name), out)
  return `/uploads/${name}`
}

/** Where a picture lives on disk. Null when the path is not one of ours or the file is gone. */
export function imageFile(image: string): string | null {
  const upload = /^\/uploads\/([A-Za-z0-9_-]+\.webp)$/.exec(image)?.[1]
  const file = upload ? dataPath('uploads', upload)
    : /^\/brand(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+$/.test(image) ? path.join(/* turbopackIgnore: true */ process.cwd(), 'public', image)
      : null
  return file && existsSync(/* turbopackIgnore: true */ file) ? file : null
}
