import path from 'node:path'
import { ImageResponse } from 'next/og'
import { faceUrl } from '@/lib/faces'
import { profilePath } from '@/lib/profile'
import { playerPage } from '@/lib/server/profile'
import { SHARE_SIZE } from '@/lib/server/share'

export const dynamic = 'force-dynamic'

/** The same rounding as usd() in lib/client.ts, which only works in the browser part. */
const dollars = (n: number) => `$${n.toLocaleString('en-US', n >= 1_000_000 ? { notation: 'compact', maximumFractionDigits: 2 } : { maximumFractionDigits: n >= 1000 ? 0 : 2 })}`

/**
 * Only letters that the font of the picture has. For others the renderer would fetch a font or an emoji from the internet
 * and tell somebody else whose page is being shared. Then the address stands there alone.
 */
const drawable = (name: string) => (/^[\x20-\x7e\u00a1-\u017f]+$/.test(name) ? name : null)

/** The renderer cannot read WebP and must not ask the network, so it gets the picture as a PNG. */
async function faceInside(n: number): Promise<string> {
  const { default: sharp } = await import('sharp')
  const png = await sharp(path.join(process.cwd(), 'public', faceUrl(n))).resize(200, 200).png().toBuffer()
  return `data:image/png;base64,${png.toString('base64')}`
}

/** The picture that chats and X show for a link to a player. Hidden with the page, and never kept by anybody on the way. */
export async function GET(_: Request, { params }: { params: Promise<{ who: string }> }) {
  const known = playerPage((await params).who)
  if (!known) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
  const { page, found } = known, path = `ploot.games${profilePath(page.handle)}`, name = drawable(page.name) ?? page.handle
  const tiles: [string, string][] = [[page.wins.rounds.toLocaleString('en-US'), 'first places'], [page.wins.matches.toLocaleString('en-US'), 'matches won'], [page.games.length.toLocaleString('en-US'), 'games played'], ...(page.earned ? [[dollars(page.earned.usd), 'earned'] as [string, string]] : [])]
  const face = await faceInside(page.face)
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#f3f5f8', color: '#17191f', padding: 64 }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- this is drawn into a picture */}
        <img src={face} width={200} height={200} style={{ borderRadius: 56 }} />
        <div style={{ display: 'flex', flexDirection: 'column', marginLeft: 44, flex: 1 }}>
          <div style={{ display: 'flex', fontSize: name.length > 14 ? 60 : 84, lineHeight: 1.1, letterSpacing: '-0.02em' }}>{name}</div>
          <div style={{ display: 'flex', fontSize: 34, color: '#505866', marginTop: 12 }}>{path}</div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 20 }}>
        {tiles.map(([value, label]) => (
          <div key={label} style={{ display: 'flex', flexDirection: 'column', flex: 1, background: '#ffffff', borderRadius: 32, padding: '28px 30px' }}>
            <div style={{ display: 'flex', fontSize: 54, lineHeight: 1.1, letterSpacing: '-0.02em' }}>{value}</div>
            <div style={{ display: 'flex', fontSize: 26, color: '#505866', marginTop: 8 }}>{label}</div>
          </div>
        ))}
      </div>
    </div>,
    { ...SHARE_SIZE, headers: { 'Cache-Control': 'no-store', ...(found ? {} : { 'X-Robots-Tag': 'noindex' }) } },
  )
}
