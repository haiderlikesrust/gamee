import type { ReactNode, Ref } from 'react'

/** Everything about the game besides its text, over the stage: at the right on a computer, the lower part of a phone. The text goes on beside it or waits behind it. */
export function StagePanel({ head, onClose, foot, children }: { head: Ref<HTMLHeadingElement>; onClose: () => void; foot: ReactNode; children: ReactNode }) {
  return (
    <aside aria-labelledby="stage-panel" onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) onClose() }} className="absolute inset-x-0 bottom-0 z-30 mx-auto flex h-[74%] animate-sheet-in flex-col overflow-hidden rounded-t-[28px] bg-surface text-ink shadow-float max-lg:max-w-[640px] lg:inset-x-auto lg:bottom-5 lg:right-5 lg:top-5 lg:h-auto lg:w-[460px] lg:rounded-[30px] [@media(max-height:620px)]:h-full lg:[@media(max-height:620px)]:h-auto">
      <div className="flex shrink-0 items-center justify-between gap-3 pb-2 pl-5 pr-3 pt-3.5 lg:pl-6 lg:pt-4.5">
        <h2 ref={head} id="stage-panel" tabIndex={-1} className="rounded-lg text-[26px] outline-none">Check your game</h2>
        <button type="button" onClick={onClose} aria-label="Back to the text" className="grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition hover:bg-sunken hover:text-ink dark:hover:bg-line/60">
          <svg viewBox="0 0 16 16" className="size-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="m3.5 3.5 9 9m0-9-9 9" /></svg>
        </button>
      </div>
      <div className="slim-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 pt-1 lg:px-5">{children}</div>
      <div className="shrink-0 border-t border-line px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 lg:px-4 lg:pb-3.5">{foot}</div>
    </aside>
  )
}
