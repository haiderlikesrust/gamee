import { WIDE } from '@/components/game/wide'
import { Page } from '@/components/shell'

/** Same boxes as the real page, so nothing jumps when it arrives. */
export default function Loading() {
  return (
    <Page className={WIDE}>
      <div role="status" className="sr-only">Loading the game</div>
      <div aria-hidden className="animate-pulse">
        <div className="flex items-center gap-4 pb-4 pt-1">
          <div className="size-14 rounded-[18px] bg-sunken" />
          <div className="space-y-2.5"><div className="h-7 w-52 rounded-lg bg-sunken" /><div className="h-4 w-36 rounded-lg bg-sunken" /></div>
        </div>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_352px]">
          <div className="aspect-[4/3] w-full rounded-card bg-sunken sm:aspect-[16/10] lg:max-h-[calc(100dvh-13rem)] lg:min-h-[520px]" />
          <div className="rounded-card bg-sunken max-lg:hidden" />
        </div>
      </div>
    </Page>
  )
}
