import { readFile } from 'node:fs/promises'
import { fail } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { onlyOff } from '@/lib/server/off'
import { signFile } from '@/lib/server/signs'
import { imageFile } from '@/lib/server/uploads'
import { route } from '../../handler'

// Pictures live in the data folder, outside public/. A rewrite in next.config.ts
// sends /uploads/<name> here. <name>-sign.webp is the same picture, small enough for the posters in a game.
export const GET = route({ name: 'uploads', limits: [{ per: 'ip', max: 6_000, every: MINUTE }] }, async ({ params }) => {
  const [, name, sign] = /^([a-f0-9]{24})(-sign)?\.webp$/.exec(params.file!) ?? [], picture = `/uploads/${name}.webp`
  const file = !name || onlyOff(picture) ? null : sign ? await signFile(picture).catch(() => null) : imageFile(picture)
  if (!file) fail(404, 'not_found', 'That picture does not exist.')
  return new Response(new Uint8Array(await readFile(/* turbopackIgnore: true */ file)), {
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  })
})
