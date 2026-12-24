import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { parseGameMessage, type HostToGame } from '../../bridge'
import { all, get, kvGet, kvSet, run, type GameRow } from '../db'
import { dataPath, env } from '../env'
import { settingsOf } from '../lookup'
import { MINUTE } from '../rate'
import { signsWithLogo } from '../signs'
import { imageFile, saveImage } from '../uploads'
import { isOrdered, mayPaint, shotKey, type Shot } from './cover-orders'
import { seeded } from './flavor'
import { GaveWay, onStage, PlaytestUnavailable, sleep } from './stage'
import { readyMsOf } from './playtest'
import { versionDir } from './versions'

// The picture of a game that nobody has painted one for: its own title view,
// without the menu. Costs nothing, so every game gets one, also before its
// first build is paid. A picture made by an AI always goes first, and this view
// is what it goes by, see cover-queue.ts.
// Games from the same template can look the same in their first days. Then the
// second one shows a moment of somebody playing it instead, and if that looks
// the same too, it keeps the picture it started with, see first-cover.ts. While an
// AI is about to paint a picture for it, there is no second look.

const SIZE = { width: 1280, height: 720 }
/** The camera of a title view moves. The first seconds are still loading textures. */
const MOMENTS = [1800, 1400, 1400]

/** How much there is to see. A plain sky or a wall right in front of the camera has little. */
async function detail(png: Buffer) {
  const { channels } = await sharp(png).resize(160, 90, { fit: 'fill' }).stats()
  return channels.slice(0, 3).reduce((n, c) => n + c.stdev, 0)
}

const small = (image: Buffer | string) => sharp(image).resize(24, 14, { fit: 'fill' }).removeAlpha().raw().toBuffer()
/** The covers of other coins, made small once. The name of a file changes with what is in it. */
const known = new Map<string, Buffer>()
async function smallCover(cover: string): Promise<Buffer | null> {
  const file = known.has(cover) ? null : imageFile(cover)
  if (file) known.set(cover, await small(file))
  return known.get(cover) ?? null
}
/** How far apart two pictures may be, per color, and still look the same on a small card. */
const ALIKE = 11

/** Nothing but one colour, or almost. */
export const isEmpty = async (image: Buffer) => (await detail(image)) < 6

/** Another game already has about this picture. */
export async function hasTwin(g: GameRow, png: Buffer): Promise<boolean> {
  const mine = await small(png)
  for (const other of all<{ cover: string }>(`SELECT cover FROM games WHERE status = 'live' AND template = ? AND id <> ? AND cover IS NOT NULL`, g.template, g.id)) {
    const theirs = await smallCover(other.cover)
    if (theirs && mine.reduce((sum, c, i) => sum + Math.abs(c - theirs[i]!), 0) / mine.length < ALIKE) return true
  }
  return false
}

/**
 * Opens a published version like a visitor does and takes pictures of its title view, or of a run after
 * `playFor` seconds. Returns the one with the most to see.
 */
export async function pictureOf(g: GameRow, n: number, playFor: number, signal?: AbortSignal): Promise<Buffer> {
  try {
    return await pictureIn(g, n, playFor, true, signal)
  } catch (e) {
    // Only where the processor draws. The plain look of the engine is ready much sooner.
    if (!(e instanceof NotInTime) || signal?.aborted) throw e
    return pictureIn(g, n, playFor, false, signal)
  }
}

class NotInTime extends Error {}

function pictureIn(g: GameRow, n: number, playFor: number, full: boolean, signal?: AbortSignal): Promise<Buffer> {
  return onStage(g.id, versionDir(g.id, n), { viewport: SIZE, deviceScaleFactor: 1.5 }, signal, async ({ context, url, manifest, software }) => {
    // All of the realistic look takes minutes and gigabytes there.
    if (full && software && (manifest.look === 'real' || playFor)) throw new NotInTime()
    const { dials, look, minutes } = settingsOf(g), signs = await signsWithLogo({ ...g, settings: settingsOf(g) })
    const page = await context.newPage()
    const post = (m: HostToGame) => page.evaluate((x) => (window as unknown as { send(m: unknown): void }).send(x), m as unknown)
    await page.goto(url(playFor > 0 ? 'bot' : full ? 'full' : undefined), { waitUntil: 'commit' })
    for (let ready = false, end = Date.now() + (readyMsOf(manifest.look) + 5000) * (software ? 3 : 1); !ready; await sleep(60)) {
      if (Date.now() > end) throw new (full && software ? NotInTime : Error)('The game did not start.')
      for (const raw of JSON.parse(await page.evaluate(() => (window as unknown as { take(): string }).take())) as unknown[]) {
        const m = parseGameMessage(raw)
        if (m?.t === 'hello') await post({ t: 'setup', dials, look, minutes, signs })
        if (m?.t === 'ready') ready = true
      }
    }
    await page.frames().find((f) => f !== page.mainFrame())!.addStyleTag({ content: '.cg>:not(canvas){visibility:hidden!important}.cg>:not(canvas) *{visibility:hidden!important}' })
    await sleep(playFor * 1000)
    let best: { png: Buffer; detail: number } | null = null
    for (const ms of MOMENTS) {
      await sleep(ms)
      const png = await page.screenshot({ type: 'png', timeout: 40_000 })
      const seen = await detail(png)
      if (!best || seen > best.detail) best = { png, detail: seen }
    }
    if (best!.detail < 24) throw new Error('There is nothing to see in this game yet.')
    return best!.png
  })
}

// ---- For the painter -----------------------------------------------------------

/** One small file per game, only until its picture is painted. */
const viewFile = (gameId: string) => dataPath('cache', 'titles', `${gameId}.jpg`)
/** Set while this machine cannot open a browser. Then nobody waits for a title view. */
let noStageUntil = 0

async function keepView(gameId: string, png: Buffer) {
  if (env().AI_MODE !== 'openrouter') return
  await mkdir(path.dirname(viewFile(gameId)), { recursive: true })
  await writeFile(viewFile(gameId), await sharp(png).resize(1024, 576, { fit: 'cover' }).jpeg({ quality: 88 }).toBuffer())
}

/** The title view of a game as a JPEG, for whoever paints its picture. Null when there is none. */
export async function titleView(g: GameRow): Promise<Buffer | null> {
  if (existsSync(viewFile(g.id))) return readFile(viewFile(g.id))
  const own = imageFile(kvGet<Shot>(shotKey(g.id))?.image ?? '')
  return own ? sharp(own).resize(1024, 576, { fit: 'cover' }).jpeg({ quality: 88 }).toBuffer() : null
}

/** Whether a title view of the present version can still be expected. */
export const viewIsNear = (g: GameRow) => Date.now() > noStageUntil && !existsSync(viewFile(g.id)) && (!g.version_n || kvGet<Shot>(shotKey(g.id))?.version !== g.version_n)

export const dropView = (gameId: string) => rm(viewFile(gameId), { force: true })

// ---- One picture ---------------------------------------------------------------

/** Makes the picture of one game. Returns its path, or null when the game has a better one or shows nothing. */
export async function paintCover(gameId: string, signal?: AbortSignal): Promise<string | null> {
  const g = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId)
  if (!g?.version_n || !mayPaint(g)) return null
  let image: string | null = null
  try {
    let png = await pictureOf(g, g.version_n, 0, signal)
    noStageUntil = 0
    await keepView(g.id, png)
    const alike = await hasTwin(g, png), ordered = isOrdered(g.id)
    if (alike && !ordered) {
      png = await pictureOf(g, g.version_n, 4 + Math.floor(seeded(g.id).next() * 12), signal)
      if (await hasTwin(g, png)) throw new Error('It looks like another game, so it keeps the picture it started with.')
    }
    // The painted one will be different, and the next coin waits for this browser.
    if (!alike || !ordered) image = await saveImage(png, SIZE)
  } catch (e) {
    if (e instanceof PlaytestUnavailable && !(e instanceof GaveWay)) noStageUntil = Date.now() + 10 * MINUTE
    if (signal?.aborted || e instanceof PlaytestUnavailable) throw e
    console.error(`[cover] ${g.slug}: ${(e as Error).message.split('\n')[0]}`)
  }
  // An AI may have painted one in the meantime.
  if (image) run('UPDATE games SET cover = ? WHERE id = ? AND cover IS ?', image, g.id, g.cover)
  kvSet(shotKey(g.id), { version: g.version_n, image: image ?? g.cover } satisfies Shot)
  return image
}

/**
 * Games whose picture is missing or shows an older version, the newest coin first, because people are looking at that one.
 * again: also those that have one of ours already.
 */
export const withoutCover = (again = false, most = -1) => all<GameRow>(`SELECT g.* FROM games g LEFT JOIN kv s ON s.key = 'cover.shot.' || g.id
  WHERE g.status = 'live' AND g.version_n IS NOT NULL AND (g.cover IS NULL OR g.cover = json_extract(s.value, '$.image'))
  ${again ? '' : `AND g.version_n IS NOT json_extract(s.value, '$.version')`} ORDER BY g.launched_at DESC LIMIT ?`, most)

/** For the worker: one picture per look, so that a build never waits long for the browser. */
export async function coverSweep(signal?: AbortSignal): Promise<void> {
  const next = Date.now() > noStageUntil && withoutCover(false, 1)[0]
  if (next) await paintCover(next.id, signal)
}
