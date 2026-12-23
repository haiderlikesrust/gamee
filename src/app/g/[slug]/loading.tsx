import { Page } from '@/components/shell'

/** Same boxes as the real page, so nothing jumps when it arrives. */
export default function Loading() {
  return (
    <Page className="pb-6">
      <div role="status" className="sr-only">Loading the game</div>
      <div aria-hidden className="animate-pulse">
        <div className="flex items-center gap-4 pb-5 pt-2">
          <div className="size-14 rounded-[18px] bg-sunken" />
          <div className="space-y-2.5"><div className="h-7 w-52 rounded-lg bg-sunken" /><div className="h-4 w-36 rounded-lg bg-sunken" /></div>
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_352px]">
          <div className="aspect-[4/5] max-h-[68dvh] w-full rounded-card bg-sunken sm:aspect-[16/10] sm:max-h-none" />
          <div className="h-96 rounded-card bg-sunken lg:h-full" />
        </div>
      </div>
    </Page>
  )
}
