import { cx } from '@/components/ui'
import type { GamePlan } from '@/lib/types'

/** Under the line about a mix, and only when the description asks for building blocks: what is ready, what does not work in this game, and what the AI has to build. Nobody has to press anything. */
export function PartsLine({ parts, busy }: { parts: GamePlan['parts']; busy?: boolean }) {
  if (!parts) return null
  const { ready, no, build } = parts
  return (
    <section aria-label="Building blocks" aria-live="polite" aria-busy={busy} className={cx('mt-2 grid animate-unfold gap-2 rounded-[22px] bg-sunken px-4 py-3.5 text-pretty text-[15px] leading-snug transition-opacity [overflow-wrap:anywhere] dark:bg-line/50', busy && 'opacity-60')}>
      {ready && <p className="font-medium">{ready}</p>}
      {no.map((says) => <p key={says} className="text-ink-2">{says}</p>)}
      {build && <p className="text-ink-2">{build}</p>}
    </section>
  )
}
