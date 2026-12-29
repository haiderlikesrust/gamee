import { readFileSync, statSync } from 'node:fs'
import sharp from 'sharp'

// A picture of a game is taken at a moment that nobody chose. Sometimes the camera stands inside a wall then, and the picture
// is one grey surface. That says nothing about the game, so it is not shown.

const W = 96, H = 54
const kept = new Map<string, boolean>()

/** Whether most of a picture is one smooth surface of one colour. Skies and snow are softer than that and pass. */
export async function isPlain(picture: Buffer): Promise<boolean> {
  try {
    const d = await sharp(picture).removeAlpha().toColourspace('srgb').resize(W, H, { fit: 'fill' }).raw().toBuffer()
    const far = (a: number, b: number) => Math.max(Math.abs(d[a]! - d[b]!), Math.abs(d[a + 1]! - d[b + 1]!), Math.abs(d[a + 2]! - d[b + 2]!))
    const of = new Map<number, number>()
    let smooth = 0
    for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
      const i = (y * W + x) * 3
      if (far(i, i + 3) >= 5 || far(i, i + W * 3) >= 5) continue
      smooth++
      const colour = ((d[i]! >> 5) << 6) | ((d[i + 1]! >> 5) << 3) | (d[i + 2]! >> 5)
      of.set(colour, (of.get(colour) ?? 0) + 1)
    }
    const all = (W - 1) * (H - 1)
    return smooth / all > 0.55 && Math.max(0, ...of.values()) / all > 0.25
  } catch { return false }
}

/** The same for a file, looked at once. */
export async function isPlainFile(file: string): Promise<boolean> {
  let key: string
  try { key = `${file} ${statSync(file).mtimeMs}` } catch { return false }
  const had = kept.get(key)
  if (had !== undefined) return had
  // Read here, because the picture library keeps files open.
  const plain = await isPlain(readFileSync(file))
  if (kept.size > 2000) kept.clear()
  kept.set(key, plain)
  return plain
}
