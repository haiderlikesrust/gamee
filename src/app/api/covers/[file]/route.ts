import { readFile } from 'node:fs/promises'
import { firstCover, firstCoverFile } from '@/lib/server/first-cover'
import { fail } from '@/lib/server/http'
import { gameById } from '@/lib/server/lookup'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

// The picture a coin starts with. It is drawn here, so it is there in the first second and also when no worker runs.
// A rewrite in next.config.ts sends /covers/<name> here.
export const GET = route({ name: 'covers', limits: [{ per: 'ip', max: 6_000, every: MINUTE }] }, async ({ params }) => {
  const id = /^([\w-]{1,64})-\d+\.\d+\.webp$/.exec(params.file!)?.[1]
  const row = id && gameById(id)
  if (!row || row.off_at !== null) fail(404, 'not_found', 'That picture does not exist.')
  // The address of an older version shows today's colours, but nobody may keep that.
  const current = firstCover(row) === `/covers/${params.file}`
  return new Response(new Uint8Array(await readFile(/* turbopackIgnore: true */ await firstCoverFile(row))), {
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': current ? 'public, max-age=31536000, immutable' : 'public, max-age=60', 'X-Content-Type-Options': 'nosniff' },
  })
})
