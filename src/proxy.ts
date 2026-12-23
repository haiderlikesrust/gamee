import { NextResponse, type NextRequest } from 'next/server'
import { findGame } from '@/lib/server/lookup'

/**
 * A page of a coin has exactly one address: the one of the coin. Everything else that means this coin is sent there,
 * with the rest of the path and the question behind it. The browser keeps the part after the # by itself.
 * It happens here and not in the pages, because a page that has started to answer can no longer send anybody away for good.
 */
export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone()
  const [, area, key = '', ...rest] = url.pathname.split('/')
  const game = findGame(key)
  // Not known: the page says so.
  if (!game?.mint || key === game.mint) return NextResponse.next()
  url.pathname = ['', area, game.mint, ...rest].join('/')
  // A short name always meant this coin. A mistyped address could still be the right one of a coin that comes later.
  const way = NextResponse.redirect(url, key.toLowerCase() === game.slug ? 308 : 307)
  // Browsers keep a permanent redirect forever unless they are told to ask again.
  way.headers.set('Cache-Control', 'no-cache')
  return way
}

export const config = { matcher: ['/g/:path+', '/play/:path+'] }
