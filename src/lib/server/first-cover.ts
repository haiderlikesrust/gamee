import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Manifest, TemplateId } from '../types'
import { seeded, themeFor } from './ai/flavor'
import { readManifest } from './ai/policy'
import { templateDir } from './ai/templates'
import type { GameRow } from './db'
import { dataPath } from './env'
import { liveManifest } from './lookup'
import { imageFile, writeOnce } from './uploads'

// The picture a coin starts with: its logo on soft shapes in the colours of its game. We draw it ourselves when somebody
// first asks for it, without an AI, a browser or the worker, so no page ever has to show the picture of a template under
// the name of a coin. Every coin has its own shapes. As soon as the game's title view or a painted picture is there,
// that one is shown instead, see ai/cover.ts and ai/cover-queue.ts.

/** Counts up when the drawing changes, because browsers keep these pictures. */
const STYLE = 1
export const COVER_SIZE = { width: 1200, height: 800 }
const LOGO = 208

/** A new version can have new colours, so it has a new address. */
export const firstCover = (g: Pick<GameRow, 'id' | 'version_n'>) => `/covers/${g.id}-${STYLE}.${g.version_n ?? 0}.webp`
export const isFirstCover = (image: string) => image.startsWith('/covers/')

function baseManifest(g: GameRow): Manifest | undefined {
  const base = readManifest(templateDir(g.template as TemplateId))
  return 'error' in base ? undefined : base.manifest
}
/** The colours of a game. Before its first version is out, the ones it will have. */
export const themeOf = (g: GameRow): Manifest['theme'] => liveManifest(g)?.theme ?? themeFor(`${g.name}. ${g.description} ${g.prompt}`, g.id, baseManifest(g)?.theme)
export const lookOf = (g: GameRow): Manifest['look'] => (liveManifest(g) ?? baseManifest(g))?.look ?? 'soft'

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const css = (c: Rgb) => `rgb(${c.map(Math.round).join(' ')})`
const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => v + (b[i]! - v) * t) as Rgb

/** Neither glaring on a dark page nor a black hole on a light one. */
function calm(c: Rgb): Rgb {
  const light = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255
  return light < 0.34 ? mix(c, [255, 255, 255], 0.34 - light) : light > 0.8 ? mix(c, [70, 74, 86], light - 0.72) : c
}

/** The shapes behind the logo. Drawn small and enlarged, which is what makes them soft. */
function shapes(g: Pick<GameRow, 'id'>, theme: Manifest['theme']): Buffer {
  const r = seeded(`first-cover:${g.id}`)
  const [primary, secondary, accent, sky, ground] = [theme.primary, theme.secondary, theme.accent, theme.sky, theme.ground].map((hex) => calm(rgb(hex))) as [Rgb, Rgb, Rgb, Rgb, Rgb]
  const between = (from: number, to: number) => from + r.next() * (to - from)
  const angle = between(0, Math.PI * 2)
  const [dx, dy] = [Math.cos(angle) / 2, Math.sin(angle) / 2]
  // One light in every third of the width, so no two lie on top of each other.
  const order = r.pick([[0, 1, 2, 3], [2, 0, 3, 1], [1, 3, 0, 2], [3, 2, 1, 0], [0, 2, 1, 3], [3, 1, 2, 0]])
  const lights = [primary, accent, secondary, mix(sky, [255, 255, 255], 0.35)].map((c, i) => ({
    c: mix(c, mix(sky, ground, 0.5), 0.16), x: 20 + order[i]! * 86 + between(-26, 26), y: between(5, 195), rx: between(96, 165), ry: between(78, 126), turn: between(0, 180), strength: i === 1 ? 0.6 : 0.8,
  }))
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><defs>
    <linearGradient id="base" x1="${0.5 - dx}" y1="${0.5 - dy}" x2="${0.5 + dx}" y2="${0.5 + dy}"><stop offset="0" stop-color="${css(sky)}"/><stop offset="1" stop-color="${css(mix(ground, primary, 0.35))}"/></linearGradient>
    ${lights.map((l, i) => `<radialGradient id="l${i}"><stop offset="0" stop-color="${css(l.c)}" stop-opacity="${l.strength}"/><stop offset=".35" stop-color="${css(l.c)}" stop-opacity="${l.strength * 0.68}"/><stop offset=".7" stop-color="${css(l.c)}" stop-opacity="${l.strength * 0.2}"/><stop offset="1" stop-color="${css(l.c)}" stop-opacity="0"/></radialGradient>`).join('')}
    </defs><rect width="300" height="200" fill="url(#base)"/>
    ${lights.map((l, i) => `<ellipse cx="${l.x}" cy="${l.y}" rx="${l.rx}" ry="${l.ry}" fill="url(#l${i})" transform="rotate(${l.turn} ${l.x} ${l.y})"/>`).join('')}</svg>`)
}

/** A fine grain, always the same. Without it a soft picture falls into visible squares when it is packed. */
function grain(width: number, height: number): Buffer {
  const r = seeded('grain')
  return Buffer.from(Array.from({ length: width * height }, () => 128 + Math.round((r.next() + r.next() - 1) * 11)))
}

const circle = (size: number, inside: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${inside}</svg>`)

async function draw(g: GameRow, withLogo: boolean): Promise<Buffer> {
  const { default: sharp } = await import('sharp')
  const { width, height } = COVER_SIZE
  const file = withLogo ? imageFile(g.logo) : null
  const logo = file && await sharp(await readFile(/* turbopackIgnore: true */ file)).resize(LOGO, LOGO, { fit: 'cover' }).ensureAlpha()
    .composite([{ input: circle(LOGO, `<circle cx="${LOGO / 2}" cy="${LOGO / 2}" r="${LOGO / 2}"/>`), blend: 'dest-in' }]).png().toBuffer().catch(() => null)
  const glow = 560
  const at = (size: number) => ({ left: Math.round((width - size) / 2), top: Math.round((height - size) / 2) })
  const dust = await sharp(grain(300, 200), { raw: { width: 300, height: 200, channels: 1 } }).toColourspace('srgb').png().toBuffer()
  const back = await sharp(shapes(g, themeOf(g))).resize(width, height, { kernel: 'cubic' }).removeAlpha().composite([{ input: dust, tile: true, blend: 'soft-light' }]).png().toBuffer()
  return sharp(back).composite(logo ? [
    { input: circle(glow, `<defs><radialGradient id="g"><stop offset=".3" stop-color="#fff" stop-opacity=".3"/><stop offset=".6" stop-color="#fff" stop-opacity=".11"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="${glow / 2}" cy="${glow / 2}" r="${glow / 2}" fill="url(#g)"/>`), ...at(glow) },
    { input: circle(LOGO + 20, `<circle cx="${LOGO / 2 + 10}" cy="${LOGO / 2 + 10}" r="${LOGO / 2 + 10}" fill="#fff" fill-opacity=".9"/>`), ...at(LOGO + 20) },
    { input: logo, ...at(LOGO) },
  ] : []).webp({ quality: 90 }).toBuffer()
}

/** The drawn picture of a coin as a file. Made on the first request and kept, because every page asks for it. */
export async function firstCoverFile(g: GameRow, withLogo = true): Promise<string> {
  const file = dataPath('cache', 'covers', `${withLogo ? '' : 'plain-'}${path.basename(firstCover(g))}`)
  if (!existsSync(/* turbopackIgnore: true */ file)) await writeOnce(file, await draw(g, withLogo))
  return file
}
