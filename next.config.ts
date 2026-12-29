import type { NextConfig } from 'next'
import { share } from './src/lib/share'

// Games run inside a sandboxed iframe with an opaque origin, so every file a
// game loads (engine, textures) is a cross-origin request and needs CORS.
const openToGames = [
  { key: 'Access-Control-Allow-Origin', value: '*' },
  { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
]

/** Pages that look the same to everybody who is not signed in: nothing on the server asks who it is. With a page that does, take it out here. */
const same = [...['/', '/how', '/stats', '/create', '/building', '/try/:kind', '/g/:slug', '/play/:slug'].map((source) => ({ source, ...share(2) })), { source: '/explore', ...share(2, 'ploot-explore') }]
  .map(({ source, ...h }) => ({ source, headers: Object.entries(h).map(([key, value]) => ({ key, value })) }))

const config: NextConfig = {
  // Lets several dev servers run side by side (each needs its own build folder).
  distDir: process.env.NEXT_DIST_DIR || '.next',
  poweredByHeader: false,
  serverExternalPackages: ['playwright-core', 'esbuild', 'sharp'],
  outputFileTracingExcludes: { '*': ['data/**'] },
  // Pictures arrive while the site is running. Next only serves files that were in public/ when it started.
  async rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [{ source: '/uploads/:file', destination: '/api/uploads/:file' }, { source: '/covers/:file', destination: '/api/covers/:file' }],
      // Pages that were opened before an update ask for the scripts of their own build. See old-files.ts.
      fallback: [{ source: '/_next/static/:path*', destination: '/api/old/:path*' }],
    }
  },
  async headers() {
    return [
      // web/files.ts has the same rules. On a server the files come from there.
      { source: '/engine/:path*', headers: openToGames },
      { source: '/engine/:path*', has: [{ type: 'query', key: 'v' }], headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // The pictures of a game keep their names. After an update a visitor may see an old one for an hour.
      { source: '/game-assets/:path*', headers: [...openToGames, { key: 'Cache-Control', value: 'public, max-age=3600' }] },
      ...same,
      // A clip keeps its name when a game changes, so a visitor may see the old one for a day more.
      { source: '/brand/clips/:file', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
      { source: '/brand/players/:file', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
      { source: '/brand/stars/:file', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
      { source: '/brand/stage/:file', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
      {
        source: '/((?!api/play|engine|game-assets).*)',
        headers: [
          // frame-src 'self' is what stops a generated game from navigating its
          // own frame to a phishing page. Do not widen it.
          { key: 'Content-Security-Policy', value: "frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // After the first visit a browser never asks over plain http again. It ignores this line on http, so localhost stays as it is.
          { key: 'Strict-Transport-Security', value: 'max-age=15552000' },
        ],
      },
    ]
  },
}

export default config
