import { CLIP, CLIP_CODEC, SHAPES, type ClipPiece, type ClipWords } from '@/lib/clip'
import { mp4, type Mp4Picture } from '@/lib/mp4'

// Makes the file out of the pieces of the recorder: every picture is taken apart, drawn on a canvas of ours with the words of
// this page over it, and written anew. So the file is ours, byte for byte, whatever the frame of the game has sent.

/** High looks better at the same size, and every phone of the last ten years plays it. Baseline is for browsers without it. */
const CODECS = ['avc1.640020', CLIP_CODEC]
const RATE = 9_000_000
export interface Made { file: File; width: number; height: number; /** Seconds. */ long: number }

/** Whether this browser can take videos apart and make them, and this is a computer. Phones wait for a later version. */
export const canClip = () => typeof window !== 'undefined' && 'VideoEncoder' in window && 'VideoDecoder' in window && 'OffscreenCanvas' in window && window.matchMedia('(any-pointer: fine)').matches && !/Android|iPhone|iPad|Mobile/.test(navigator.userAgent)

/** A picture that cannot be had leaves a clip without a logo. */
async function picture(src: string | null, signal: AbortSignal): Promise<ImageBitmap | null> {
  if (!src) return null
  try { const r = await fetch(src, { signal }); return r.ok ? await createImageBitmap(await r.blob()) : null } catch { return null }
}

type Pen = OffscreenCanvasRenderingContext2D
/** Cuts a name that is too long for its place. */
function fit(g: Pen, text: string, most: number) {
  if (g.measureText(text).width <= most) return text
  let t = [...text]
  while (t.length > 1 && g.measureText(`${t.join('')}…`).width > most) t = t.slice(0, -1)
  return `${t.join('').trimEnd()}…`
}

/** What lies over every picture, drawn once. */
function words(w: number, h: number, { title, player }: ClipWords, logo: ImageBitmap | null, font: string): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d')!, edge = 28, low = h - edge
  const shade = g.createLinearGradient(0, h - 150, 0, h)
  shade.addColorStop(0, 'rgb(0 0 0 / 0)'); shade.addColorStop(1, 'rgb(0 0 0 / 0.5)')
  g.fillStyle = shade; g.fillRect(0, h - 150, w, 150)
  g.fillStyle = '#fff'; g.shadowColor = 'rgb(0 0 0 / 0.55)'; g.shadowBlur = 8; g.shadowOffsetY = 1; g.textBaseline = 'middle'
  const site = 'ploot.games'
  g.font = `600 21px ${font}`; g.textAlign = 'right'
  const room = w - g.measureText(site).width - edge * 2
  g.fillText(site, w - edge, low - 26)
  g.textAlign = 'left'
  let x = edge
  if (logo) {
    const s = 52, k = Math.max(s / logo.width, s / logo.height)
    g.save(); g.shadowColor = 'transparent'; g.beginPath(); g.arc(x + s / 2, low - s / 2, s / 2, 0, 7); g.clip()
    g.drawImage(logo, x + (s - logo.width * k) / 2, low - s + (s - logo.height * k) / 2, logo.width * k, logo.height * k); g.restore()
    x += s + 14
  }
  g.font = `700 28px ${font}`
  g.fillText(fit(g, title, room - x), x, player ? low - 38 : low - 26)
  if (player) { g.font = `500 20px ${font}`; g.fillText(fit(g, player, room - x), x, low - 10) }
  return c
}

const soon = () => new Promise<void>((r) => setTimeout(r, 4))

/** Throws when it does not work out. onPart: 0 to 1. */
export async function makeClip({ config, pieces }: { config: ArrayBuffer; pieces: ClipPiece[] }, say: ClipWords, name: string, signal: AbortSignal, onPart: (part: number) => void): Promise<Made> {
  const logo = await picture(say.logo, signal)
  // The font of the site, loaded in the weights that are drawn, and never the serif one that a browser takes by itself.
  const own = getComputedStyle(document.body).fontFamily, font = own && !/^["']?times/i.test(own) ? `${own}, system-ui, sans-serif` : 'system-ui, sans-serif'
  await Promise.all([500, 600, 700].map((w) => document.fonts.load(`${w} 28px ${font}`, `${say.title}${say.player ?? ''}ploot.games`).catch(() => [])))
  let trouble: unknown = null, over: OffscreenCanvas | null = null, canvas: OffscreenCanvas | null = null, pen: Pen | null = null, enc: VideoEncoder | null = null, avcc: Uint8Array | null = null, n = 0
  const out: Mp4Picture[] = [], begin = pieces[0]!.at
  const codec = await (async () => {
    for (const c of CODECS) if ((await VideoEncoder.isConfigSupported({ codec: c, width: CLIP.width, height: CLIP.height, bitrate: RATE, framerate: CLIP.fps, avc: { format: 'avc' } })).supported) return c
    throw new Error('no encoder')
  })()
  const draw = (f: VideoFrame) => {
    const W = f.displayWidth, H = f.displayHeight
    if (!canvas) {
      const { width, height } = SHAPES[W >= H ? 'wide' : 'upright']
      canvas = new OffscreenCanvas(width, height); pen = canvas.getContext('2d', { alpha: false })!
      pen.imageSmoothingQuality = 'high'
      over = words(width, height, say, logo, font)
      enc = new VideoEncoder({
        output: (c, meta) => {
          const d = meta?.decoderConfig?.description
          if (d && !avcc) avcc = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d as ArrayBuffer).slice()
          const data = new Uint8Array(c.byteLength); c.copyTo(data)
          out.push({ key: c.type === 'key', at: c.timestamp, data })
          onPart(Math.min(1, out.length / pieces.length))
        },
        error: (e) => { trouble ??= e },
      })
      enc.configure({ codec, width, height, bitrate: RATE, framerate: CLIP.fps, latencyMode: 'quality', avc: { format: 'avc' } })
    }
    // Fills the picture and cuts off what is too much, a little at both sides.
    const k = Math.max(canvas.width / W, canvas.height / H)
    pen!.drawImage(f, (canvas.width - W * k) / 2, (canvas.height - H * k) / 2, W * k, H * k)
    pen!.drawImage(over!, 0, 0)
    const made = new VideoFrame(canvas, { timestamp: Math.max(0, f.timestamp - begin), alpha: 'discard' })
    enc!.encode(made, { keyFrame: n++ % 60 === 0 }); made.close()
  }
  const dec = new VideoDecoder({ output: (f) => { try { if (!trouble && !signal.aborted) draw(f) } catch (e) { trouble ??= e } finally { f.close() } }, error: (e) => { trouble ??= e } })
  try {
    dec.configure({ codec: CLIP_CODEC, description: config, optimizeForLatency: true })
    for (const p of pieces) {
      while (!trouble && !signal.aborted && (dec.decodeQueueSize > 6 || ((enc as VideoEncoder | null)?.encodeQueueSize ?? 0) > 6)) await soon()
      signal.throwIfAborted()
      if (trouble) throw trouble
      dec.decode(new EncodedVideoChunk({ type: p.key ? 'key' : 'delta', timestamp: p.at, data: p.data }))
    }
    await dec.flush()
    await (enc as VideoEncoder | null)?.flush()
    if (trouble) throw trouble
    if (!avcc || !canvas || out.length < CLIP.fps) throw new Error('no pictures')
    const { width, height } = canvas as OffscreenCanvas
    return { file: new File([mp4({ width, height, config: avcc, pictures: out })], name, { type: 'video/mp4' }), width, height, long: out.at(-1)!.at / 1e6 }
  } finally {
    if (dec.state !== 'closed') dec.close()
    const e = enc as VideoEncoder | null
    if (e && e.state !== 'closed') e.close()
    logo?.close()
  }
}
