import { coverComing } from '@/lib/server/ai/cover-orders'
import { coverOf, findGame } from '@/lib/server/games'
import { shareImage } from '@/lib/server/share'

export const dynamic = 'force-dynamic'

/**
 * The picture that chats and X show for a link. A route of our own, and not one of Next's opengraph-image files: those
 * answer only at their newest address, and a chat may have read the page before the cover changed. This one always
 * sends the newest picture, whatever stands behind the question mark, see sharePicture().
 */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const row = findGame((await params).slug)
  if (!row) return new Response('Not found', { status: 404 })
  const seconds = coverComing(row) ? 60 : 3600
  return new Response(await shareImage(row, coverOf(row)), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': `public, max-age=${seconds}` } })
}
