import { fail } from '@/lib/server/http'
import { oldFile } from '@/lib/server/old-files'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

// Scripts and styles of the builds before and after this one. A rewrite in next.config.ts sends /_next/static/<name> here
// when this build has no such file.
export const GET = route({ name: 'old', limits: [{ per: 'ip', max: 12_000, every: MINUTE }] }, async ({ params }) => {
  const file = await oldFile((params as unknown as { file: string[] }).file)
  if (!file) fail(404, 'not_found', 'That file is not here any more. Load the page again.')
  return new Response(file.bytes, { headers: { 'Content-Type': file.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } })
})
