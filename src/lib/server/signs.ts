import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { SIGN_PICTURE, signsOf, type Signs } from '../signs'
import type { Settings } from '../types'
import { dataPath } from './env'
import { imageFile, writeOnce } from './uploads'

// The small square picture of a logo that a game puts on its posters and flags, see src/lib/signs.ts.
// It is made from the logo we already have, once, and kept. The name of a logo says what is in it, so
// this one never goes stale either.

/** Many come to a new game at once, and one of them is enough to make it. */
const making = new Map<string, Promise<unknown>>()
/** Logos that show nothing at all. They are not looked at again. */
const bare = new Set<string>()
class NothingToSee extends Error {}

/** Where the small picture of a logo lies on disk. Made when it is asked for the first time. Null when the logo is gone. */
export async function signFile(logo: string): Promise<string | null> {
  const source = imageFile(logo)
  if (!source) return null
  const file = dataPath('cache', 'signs', `${path.basename(source).replace(/\.\w+$/, '')}.webp`)
  if (existsSync(/* turbopackIgnore: true */ file)) return file
  if (bare.has(file)) return null
  if (!making.has(file)) making.set(file, readFile(/* turbopackIgnore: true */ source).then(shrink).then((small) => writeOnce(file, small)).finally(() => making.delete(file)))
  try { await making.get(file) } catch (e) { if (!(e instanceof NothingToSee)) throw e; bare.add(file); return null }
  return file
}

/** What a logo with see-through parts is printed on: paper, or a dark ground when paper would swallow it, as it does with white letters on nothing. */
const PAPER = '#f7f5ef', GROUND = '#14161c'
/** 256 pixels with nothing see-through left, so that a logo looks the same on a poster, on a lit band and in the menus. */
async function onGround(rgba: Buffer): Promise<string> {
  const { default: sharp } = await import('sharp')
  const { data } = await sharp(rgba).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let seen = 0, clear = 0, pale = 0, dark = 0
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]! / 255, light = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!
    seen += a; if (a < 0.5) clear++; if (light > 205) pale += a; else if (light < 60) dark += a
  }
  if (seen < data.length / 4 / 400) throw new NothingToSee('This logo shows nothing.')
  return clear > data.length / 4 / 50 && pale - dark > seen * 0.12 ? GROUND : PAPER
}

/** 256 pixels square and nothing but pixels. The quality goes down until it is small enough to be handed over with the first message. */
export async function shrink(bytes: Uint8Array): Promise<Buffer> {
  const { default: sharp } = await import('sharp'), { px, bytes: most } = SIGN_PICTURE
  const whole = await sharp(bytes, { limitInputPixels: 50_000_000 }).resize(px, px, { fit: 'cover' }).png().toBuffer()
  const small = await sharp(whole).flatten({ background: await onGround(whole) }).png().toBuffer()
  let out = Buffer.alloc(0)
  for (const quality of [84, 72, 58, 42, 25, 10]) { out = await sharp(small).webp({ quality, effort: 5 }).toBuffer(); if (out.length <= most) break }
  return out
}

/** The same as text. */
export const signData = (webp: Uint8Array) => `data:image/webp;base64,${Buffer.from(webp).toString('base64')}`

/** What stands on the signs when our own side opens the game of a coin. Without the logo when that cannot be read. */
export async function signsWithLogo(g: { name: string; symbol: string; logo: string; settings: Pick<Settings, 'signs'> }): Promise<Signs | null> {
  const signs = signsOf(g)
  if (!signs) return null
  try { const file = await signFile(g.logo); if (file) return { ...signs, logo: signData(await readFile(/* turbopackIgnore: true */ file)) } } catch { /* The ticker stands there. */ }
  return signs
}

/** A drawn emblem in the place of a logo, for tests of a game that has no coin. */
const EMBLEM = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" fill="#2c4f8f"/><path d="M128 34 L212 82 V174 L128 222 L44 174 V82 Z" fill="#f2c14e"/><path d="M128 74 L172 100 V156 L128 182 L84 156 V100 Z" fill="#2c4f8f"/></svg>'
let standIn_: Promise<Signs> | undefined
/** So a game is always tested with signs that show something, as players see them. */
export const standIn = (): Promise<Signs> => (standIn_ ??= shrink(Buffer.from(EMBLEM)).then((b) => ({ name: 'Test coin', ticker: 'TEST', line: '', logo: signData(b) }), () => ({ name: 'Test coin', ticker: 'TEST', line: '' })))
