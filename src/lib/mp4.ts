// Puts H.264 pictures into an MP4 file, the smallest one that phones, chats and players take: one track, no sound.

export interface Mp4Picture { key: boolean; /** Microseconds, rising. */ at: number; data: Uint8Array }
export interface Mp4Video { width: number; height: number; /** The avcC of the encoder. */ config: Uint8Array; pictures: Mp4Picture[] }

/** Units in a second. */
const SCALE = 90_000
const u32 = (...n: number[]) => { const b = new Uint8Array(n.length * 4), v = new DataView(b.buffer); n.forEach((x, i) => v.setUint32(i * 4, x)); return b }
const u16 = (...n: number[]) => { const b = new Uint8Array(n.length * 2), v = new DataView(b.buffer); n.forEach((x, i) => v.setUint16(i * 2, x)); return b }
const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const join = (parts: Uint8Array[]) => { const b = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { b.set(p, at); at += p.length } return b }
const box = (name: string, ...parts: Uint8Array[]) => { const b = join(parts); return join([u32(b.length + 8), text(name), b]) }
/** 1.0 on the diagonal: not turned, not mirrored. */
const UPRIGHT = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)

export function mp4({ width, height, config, pictures }: Mp4Video): Blob {
  if (!pictures.length || !pictures[0]!.key) throw new Error('A film begins with a key picture.')
  const begin = pictures[0]!.at, units = pictures.map((p) => Math.round(((p.at - begin) * SCALE) / 1e6))
  const usual = units.length > 1 ? Math.round(units.at(-1)! / (units.length - 1)) : SCALE / 30
  const long = units.map((u, i) => (units[i + 1] ?? u + usual) - u)
  if (long.some((n) => n <= 0)) throw new Error('The pictures are not in order.')
  const total = long.reduce((a, b) => a + b, 0)
  // Pictures next to each other that last equally long share one row.
  const rows: [number, number][] = []
  for (const n of long) { const r = rows.at(-1); if (r && r[1] === n) r[0]++; else rows.push([1, n]) }
  const keys = pictures.flatMap((p, i) => (p.key ? [i + 1] : []))

  const head = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'))
  const avc1 = box('avc1', u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), box('avcC', config))
  // Where the pictures begin is only known once the size of this part is, and that does not depend on it.
  const moov = (offset: number) => box('moov',
    box('mvhd', u32(0, 0, 0, 1000, Math.round((total / SCALE) * 1000), 0x10000), u16(0x100, 0), u32(0, 0), UPRIGHT, new Uint8Array(24), u32(2)),
    box('trak',
      box('tkhd', u32(3, 0, 0, 1, 0, Math.round((total / SCALE) * 1000), 0, 0, 0, 0), UPRIGHT, u32(width * 65536, height * 65536)),
      box('mdia',
        box('mdhd', u32(0, 0, 0, SCALE, total), u16(0x55c4, 0)),
        box('hdlr', u32(0, 0), text('vide'), new Uint8Array(12), text('Video\0')),
        box('minf',
          box('vmhd', u32(1, 0, 0)),
          box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
          box('stbl',
            box('stsd', u32(0, 1), avc1),
            box('stts', u32(0, rows.length, ...rows.flat())),
            box('stss', u32(0, keys.length, ...keys)),
            box('stsc', u32(0, 1, 1, pictures.length, 1)),
            box('stsz', u32(0, 0, pictures.length, ...pictures.map((p) => p.data.length))),
            box('stco', u32(0, 1, offset)))))))
  const size = pictures.reduce((n, p) => n + p.data.length, 0)
  return new Blob([head, moov(head.length + moov(0).length + 8), u32(size + 8), text('mdat'), ...pictures.map((p) => p.data)] as BlobPart[], { type: 'video/mp4' })
}
