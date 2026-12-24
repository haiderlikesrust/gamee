import type { NextConfig } from 'next'

// Games run inside a sandboxed iframe with an opaque origin, so every file a
// game loads (engine, textures) is a cross-origin request and needs CORS.
const openToGames = [
  { key: 'Access-Control-Allow-Origin', value: '*' },
  { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
]

const config: NextConfig = {
  // Lets several dev servers run side by side (each needs its own build folder).
  distDir: process.env.NEXT_DIST_DIR || '.next',
  poweredByHeader: false,
  serverExternalPackages: ['playwright-core', 'esbuild', 'sharp', '@meteora-ag/dynamic-bonding-curve-sdk', '@meteora-ag/cp-amm-sdk'],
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
      { source: '/engine/:path*', headers: openToGames },
      { source: '/game-assets/:path*', headers: openToGames },
      // A clip keeps its name when a game changes, so a visitor may see the old one for a day more.
      { source: '/brand/clips/:file', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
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
