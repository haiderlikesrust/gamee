'use client'

import Image from 'next/image'
import { useEffect } from 'react'
import { Page } from '@/components/shell'
import { Button, ButtonLink } from '@/components/ui'

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error])
  const code = error instanceof Error && 'digest' in error && typeof error.digest === 'string' ? error.digest : null
  return (
    <Page className="flex flex-col items-center py-16 text-center">
      <Image src="/brand/empty.png" alt="" width={550} height={616} className="h-64 w-auto" />
      <h1 className="mt-8 text-4xl">This page stopped working</h1>
      <p className="mt-3 max-w-md text-lg text-ink-2">Your coins and wallet are not affected. Try the page again, and if it keeps failing, come back in a few minutes.</p>
      {code && <p className="num mt-2 text-sm text-ink-3">Error code {code}</p>}
      <div className="mt-7 flex gap-2">
        <Button tone="ink" onClick={() => retry()}>Try again</Button>
        <ButtonLink href="/">Home</ButtonLink>
      </div>
    </Page>
  )
}
