import type { ReactNode } from 'react'
import { DocsNav, DocsNext } from '@/components/docs/nav'
import { Page } from '@/components/shell'

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <Page className="grid gap-x-14 gap-y-8 pt-4 sm:pt-6 lg:grid-cols-[230px_minmax(0,1fr)]">
      <DocsNav />
      <article className="min-w-0 max-w-[820px]">
        {children}
        <DocsNext />
      </article>
    </Page>
  )
}
