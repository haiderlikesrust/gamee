import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { GameRow } from './db'
import { dataPath } from './env'
import { firstCoverFile, isFirstCover } from './first-cover'
import { fail } from './http'
import { imageFile } from './uploads'

export const SHARE_SIZE = { width: 1200, height: 630 }
const LOGO = 148, RING = 8, EDGE = 48

/**
 * What a page says about its picture for chats. The address changes with the cover and the logo, because chats and X
 * keep what they once fetched from an address.
 */
export const sharePicture = (page: string, { cover, logo }: { cover: string; logo: string }) => ({
  url: `${page}/opengraph-image?v=${createHash('sha256').update(`${cover} ${logo}`).digest('hex').slice(0, 10)}`,
  ...SHARE_SIZE, type: 'image/jpeg', alt: 'A picture from the game, with its coin and a play button',
})

const svg = (width: number, height: number, inside: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${inside}</svg>`)

/**
 * What a link to a game shows in a chat: the newest picture of the game, a play button and the coin. Kept on disk after
 * the first request. A JPEG, because several apps do not show WebP previews.
 */
export async function shareImage(row: GameRow, cover: string): Promise<Uint8Array<ArrayBuffer>> {
  // The coin is in the corner already, and the middle belongs to the play button.
  const picture = isFirstCover(cover) ? await firstCoverFile(row, false) : imageFile(cover)
  if (!picture) fail(404, 'no_picture', 'This game has no picture yet.')
  const coin = imageFile(row.logo)
  const dir = dataPath('cache', 'share')
  // Uploaded pictures are named after their content, so what is made from them never goes stale.
  const file = path.join(dir, `${path.parse(picture).name}-${coin ? path.parse(coin).name : 'plain'}.jpg`)
  try {
    return new Uint8Array(await readFile(/* turbopackIgnore: true */ file))
  } catch {
    const { default: sharp } = await import('sharp')
    const { width, height } = SHARE_SIZE
    const round = coin && await sharp(await readFile(/* turbopackIgnore: true */ coin)).resize(LOGO, LOGO, { fit: 'cover' })
      .composite([{ input: svg(LOGO, LOGO, `<circle cx="${LOGO / 2}" cy="${LOGO / 2}" r="${LOGO / 2}"/>`), blend: 'dest-in' }]).png().toBuffer()
    const jpg = await sharp(await readFile(/* turbopackIgnore: true */ picture)).resize(width, height, { fit: 'cover' }).composite([
      { input: svg(width, height, `
          <circle cx="${width / 2}" cy="${height / 2}" r="74" fill="#fff"/>
          <path d="M${width / 2 - 20} ${height / 2 - 31}v62l52-31z" fill="#171a21" stroke="#171a21" stroke-width="8" stroke-linejoin="round"/>
          ${round ? `<circle cx="${EDGE + LOGO / 2}" cy="${height - EDGE - LOGO / 2}" r="${LOGO / 2 + RING}" fill="#fff"/>` : ''}`), left: 0, top: 0 },
      ...(round ? [{ input: round, left: EDGE, top: height - EDGE - LOGO }] : []),
    ]).jpeg({ quality: 84, mozjpeg: true }).toBuffer()
    await mkdir(/* turbopackIgnore: true */ dir, { recursive: true })
    await writeFile(/* turbopackIgnore: true */ file, jpg)
    return new Uint8Array(jpg)
  }
}
