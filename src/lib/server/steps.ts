import { closeSync, openSync, readSync, statSync } from 'node:fs'
import path from 'node:path'

/** One file of a clip. The same picture lies there in several sizes, and a window takes the one that fits it, see moving.tsx. */
export interface Step { src: string; w: number; h: number }

const ENDS = ['-mini', '-phone', '-small', '', '-xl']
/** The beginning of the file says how large the picture is, because our clips can start before they are loaded. */
const HEAD = 256 * 1024
const known = new Map<string, { at: string; step: Step | null }>()

function read(src: string): Step | null {
  const file = path.join(process.cwd(), 'public', src), s = statSync(file, { throwIfNoEntry: false })
  if (!s?.size) return null
  const at = `${s.size} ${s.mtimeMs}`, old = known.get(file)
  if (old?.at === at) return old.step
  const bytes = Buffer.alloc(Math.min(HEAD, s.size)), f = openSync(file, 'r')
  try { readSync(f, bytes, 0, bytes.length, 0) } finally { closeSync(f) }
  // Behind 'stsd', because the list of brands at the very beginning has the same word in it.
  const list = bytes.indexOf('stsd'), box = list < 0 ? -1 : bytes.indexOf('avc1', list)
  const step = box > 0 && box + 32 <= bytes.length ? { src, w: bytes.readUInt16BE(box + 28), h: bytes.readUInt16BE(box + 30) } : null
  known.set(file, { at, step })
  return step
}

/** Every size there is of this clip, smallest first: <name>-mini.mp4, -phone, -small, the plain one and -xl. What is missing is left out. */
export const stepsOf = (name: string): Step[] => ENDS.map((end) => read(`${name}${end}.mp4`)).filter((s) => !!s).sort((a, b) => a.w - b.w)
