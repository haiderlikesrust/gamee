'use client'

import { Pill } from '@/components/ui'
import { ago } from '@/lib/client'
import type { TemplateId } from '@/lib/types'

export interface BaseLine { id: TemplateId; name: string; /** unfinished: files are missing. waiting: nobody has tried this version of the files yet. */ state: 'opened' | 'built' | 'failed' | 'waiting' | 'unfinished'; why: string | null; at: number | null }

const PILL: Record<BaseLine['state'], { tone: 'up' | 'down' | 'plain'; text: string }> = {
  opened: { tone: 'up', text: 'Runs' }, built: { tone: 'plain', text: 'Builds, not opened' }, failed: { tone: 'down', text: 'Does not run' }, waiting: { tone: 'plain', text: 'Not tried yet' }, unfinished: { tone: 'down', text: 'Files missing' },
}

/** The finished games a coin can start from. One that does not run is not offered. */
export function BasesSection({ bases }: { bases: BaseLine[] }) {
  return (
    <section className="mt-10" aria-labelledby="bases">
      <h2 id="bases" className="text-2xl">Starting games</h2>
      <p className="mt-2 max-w-[80ch] text-ink-2">The worker builds and opens each of them once per version of its files. One that does not run is not offered on the create page, and no coin can start from it.</p>
      <ul className="mt-3 divide-y divide-line rounded-card bg-surface px-6 lg:px-8">
        {bases.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center gap-x-6 gap-y-1.5 py-3.5">
            <span className="w-44 font-semibold">{b.name}</span>
            <span className="min-w-0 flex-1 basis-60 text-[15px] text-ink-2 [overflow-wrap:anywhere]">{[b.why, b.at && `Tried ${ago(b.at)}.`, b.state === 'waiting' && 'The worker gets to it, one at a time.'].filter(Boolean).join(' ')}</span>
            <Pill tone={PILL[b.state].tone}>{PILL[b.state].text}</Pill>
          </li>
        ))}
      </ul>
    </section>
  )
}
