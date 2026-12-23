import sharp from 'sharp'
import { parseGameMessage, type HostToGame } from '../../bridge'
import { all, get, kvGet, kvSet, run, type GameRow } from '../db'
import { settingsOf } from '../lookup'
import { imageFile, saveImage } from '../uploads'
import { seeded } from './flavor'
import { onStage, PlaytestUnavailable, sleep } from './stage'
import { versionDir } from './versions'

// The picture of a game that nobody has painted one for: its own title view,
// without the menu. Costs nothing, so every game gets one, also before its
// first build is paid. A picture made by an AI always goes first.
// Games from the same template can look the same in their first days. Then the
// second one shows a moment of somebody playing it instead.

const SIZE = { width: 1280, height: 720 }
const READY_MS = 20_000
/** The camera of a title view moves. The first seconds are still loading textures. */
const MOMENTS = [1800, 1400, 1400]

const key = (gameId: string) => `cover.shot.${gameId}`
/** version: the last one that was tried. image: what came out, so that it can be told from an AI's picture. */
interface Shot { version: number; image: string | null }

/** Whether the picture of this game may be replaced: it has none, or only one of ours. */
export const mayPaint = (g: Pick<GameRow, 'id' | 'cover'>) => g.cover === null || g.cover === kvGet<Shot>(key(g.id))?.image

/** How much there is to see. A plain sky or a wall right in front of the camera has little. */
async function detail(png: Buffer) {
  const { channels } = await sharp(png).resize(160, 90, { fit: 'fill' }).stats()
  return channels.slice(0, 3).reduce((n, c) => n + c.stdev, 0)
}

const small = (image: Buffer | string) => sharp(image).resize(24, 14, { fit: 'fill' }).removeAlpha().raw().toBuffer()
/** How far apart two pictures may be, per color, and still look the same on a small card. */
const ALIKE = 11

/** Another game already has about this picture. */
async function hasTwin(g: GameRow, png: Buffer): Promise<boolean> {
  const mine = await small(png)
  for (const other of all<{ cover: string }>(`SELECT cover FROM games WHERE status = 'live' AND template = ? AND id <> ? AND cover IS NOT NULL`, g.template, g.id)) {
    const file = imageFile(other.cover)
    const theirs = file && (await small(file))
    if (theirs && mine.reduce((sum, c, i) => sum + Math.abs(c - theirs[i]!), 0) / mine.length < ALIKE) return true
  }
  return false
}

/**
 * Opens a published version like a visitor does and takes pictures of its title view, or of a run after
 * `playFor` seconds. Returns the one with the most to see.
 */
export function pictureOf(g: GameRow, n: number, playFor: number, signal?: AbortSignal): Promise<Buffer> {
  return onStage(g.id, versionDir(g.id, n), { viewport: SIZE, deviceScaleFactor: 1.5 }, signal, async ({ context, url }) => {
    const { dials, look, minutes } = settingsOf(g)
    const page = await context.newPage()
    const post = (m: HostToGame) => page.evaluate((x) => (window as unknown as { send(m: unknown): void }).send(x), m as unknown)
    await page.goto(url(playFor > 0), { waitUntil: 'commit' })
    for (let ready = false, end = Date.now() + READY_MS; !ready; await sleep(60)) {
      if (Date.now() > end) throw new Error('The game did not start.')
      for (const raw of JSON.parse(await page.evaluate(() => (window as unknown as { take(): string }).take())) as unknown[]) {
        const m = parseGameMessage(raw)
        if (m?.t === 'hello') await post({ t: 'setup', dials, look, minutes })
        if (m?.t === 'ready') ready = true
      }
    }
    await page.frames().find((f) => f !== page.mainFrame())!.addStyleTag({ content: '.cg>:not(canvas){visibility:hidden!important}.cg>:not(canvas) *{visibility:hidden!important}' })
    await sleep(playFor * 1000)
    let best: { png: Buffer; detail: number } | null = null
    for (const ms of MOMENTS) {
      await sleep(ms)
      const png = await page.screenshot({ type: 'png', timeout: 10_000 })
      const seen = await detail(png)
      if (!best || seen > best.detail) best = { png, detail: seen }
    }
    if (best!.detail < 24) throw new Error('There is nothing to see in this game yet.')
    return best!.png
  })
}

/** Makes the picture of one game. Returns its path, or null when the game has a better one or shows nothing. */
export async function paintCover(gameId: string, signal?: AbortSignal): Promise<string | null> {
  const g = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId)
  if (!g?.version_n || !mayPaint(g)) return null
  let image: string | null = null
  try {
    let png = await pictureOf(g, g.version_n, 0, signal)
    if (await hasTwin(g, png)) png = await pictureOf(g, g.version_n, 4 + Math.floor(seeded(g.id).next() * 12), signal)
    image = await saveImage(png, SIZE)
  } catch (e) {
    if (signal?.aborted || e instanceof PlaytestUnavailable) throw e
    console.error(`[cover] ${g.slug}: ${(e as Error).message.split('\n')[0]}`)
  }
  // An AI may have painted one in the meantime.
  if (image) run('UPDATE games SET cover = ? WHERE id = ? AND cover IS ?', image, g.id, g.cover)
  kvSet(key(g.id), { version: g.version_n, image: image ?? g.cover } satisfies Shot)
  return image
}

/** Games whose picture is missing or shows an older version. again: also those that have one of ours already. */
export const withoutCover = (again = false) => all<GameRow>(`SELECT * FROM games WHERE status = 'live' AND version_n IS NOT NULL ORDER BY launched_at`)
  .filter((g) => mayPaint(g) && (again || kvGet<Shot>(key(g.id))?.version !== g.version_n))

/** For the worker: one picture per look, so that a build never waits long for the browser. */
export async function coverSweep(signal?: AbortSignal): Promise<void> {
  const next = withoutCover()[0]
  if (next) await paintCover(next.id, signal)
}
