import { readFile } from 'node:fs/promises'
import { fail } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { onlyOff } from '@/lib/server/off'
import { imageFile } from '@/lib/server/uploads'
import { route } from '../../handler'

// Pictures live in the data folder, outside public/. A rewrite in next.config.ts
// sends /uploads/<name> here.
export const GET = route({ name: 'uploads', limits: [{ per: 'ip', max: 600, every: MINUTE }] }, async ({ params }) => {
  const file = /^[a-f0-9]{24}\.webp$/.test(params.file!) ? imageFile(`/uploads/${params.file}`) : null
  if (!file || onlyOff(`/uploads/${params.file}`)) fail(404, 'not_found', 'That picture does not exist.')
  return new Response(new Uint8Array(await readFile(/* turbopackIgnore: true */ file)), {
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  })
})
