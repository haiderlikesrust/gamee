import { Button } from '@/components/ui'

// Somebody picked or typed a sentence on the home page. It is their description from then on.

/** On the first step, which asks for the coin: the sentence has not been lost. */
export function IdeaLine({ text }: { text: string }) {
  return (
    <div className="rounded-card bg-surface px-5 py-4 sm:px-8">
      <p className="text-[15px] text-ink-2">Your game</p>
      <p className="font-display text-xl font-semibold leading-snug tracking-[-0.015em] [overflow-wrap:anywhere]">“{text}”</p>
      <p className="mt-1 text-[15px] leading-snug text-ink-2">First its coin. You can say more about the game in the next step.</p>
    </div>
  )
}

/** Under the description, when the sentence took the place of one they wrote here before. */
export function EarlierText({ text, onBack }: { text: string; onBack: () => void }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[18px] bg-sunken px-4 py-3 dark:bg-line/50">
      <p className="min-w-0 flex-1 basis-60 text-[15px] leading-snug text-ink-2"><b className="font-semibold text-ink">What you wrote here before is kept.</b> <span className="line-clamp-2 [overflow-wrap:anywhere]">“{text}”</span></p>
      <Button size="sm" className="h-11! bg-surface!" onClick={onBack}>Put it back</Button>
    </div>
  )
}
