import type { Metadata, Viewport } from 'next'
import { Figtree, Gabarito } from 'next/font/google'
import type { ReactNode } from 'react'
import { InlineScript } from '@/components/inline-script'
import { Shell } from '@/components/shell'
import { themeScript } from '@/components/theme'
import type { ChainMode } from '@/components/wallet'
import { env } from '@/lib/server/env'
import { BRAND } from '@/lib/types'
import './globals.css'

// The chain mode comes from settings that can change without a rebuild, and the
// "not real" notice must never be stale, so pages are rendered per request.
export const dynamic = 'force-dynamic'

const gabarito = Gabarito({ subsets: ['latin'], variable: '--font-gabarito', display: 'swap' })
const figtree = Figtree({ subsets: ['latin'], variable: '--font-figtree', display: 'swap' })

export function generateMetadata(): Metadata {
  const title = `${BRAND.name}: ${BRAND.tagline}`
  return {
    metadataBase: new URL(env().SITE_URL),
    title: { default: title, template: `%s · ${BRAND.name}` },
    description: BRAND.description,
    applicationName: BRAND.name,
    openGraph: { type: 'website', siteName: BRAND.name, title, description: BRAND.description, url: '/' },
    twitter: { card: 'summary_large_image', site: `@${BRAND.x}`, title, description: BRAND.description },
  }
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f3f5f8' },
    { media: '(prefers-color-scheme: dark)', color: '#121419' },
  ],
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${gabarito.variable} ${figtree.variable}`} suppressHydrationWarning>
      <head>
        <InlineScript code={themeScript} />
      </head>
      <body>
        <Shell mode={env().CHAIN_MODE as ChainMode}>{children}</Shell>
      </body>
    </html>
  )
}
