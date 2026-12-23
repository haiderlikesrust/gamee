import type { Metadata } from 'next'
import Image from 'next/image'
import { Page } from '@/components/shell'
import { ButtonLink } from '@/components/ui'

export const metadata: Metadata = { title: 'Page not found' }

export default function NotFound() {
  return (
    <Page className="flex flex-col items-center py-16 text-center">
      <Image src="/brand/empty.png" alt="" width={550} height={616} preload className="h-64 w-auto" />
      <h1 className="mt-8 text-4xl">This page is not here</h1>
      <p className="mt-3 max-w-md text-lg text-ink-2">The link may be old, or the game was never launched. Search for it by name on the home page.</p>
      <ButtonLink href="/" tone="ink" className="mt-7">See all games</ButtonLink>
    </Page>
  )
}
