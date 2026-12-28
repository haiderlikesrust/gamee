import type { ReactNode } from 'react'
import { cx } from '../cx'

/** The home page uses the whole screen. Its text begins where the header of the page begins, see shell.tsx. */
export const EDGE = 'mx-auto w-full max-w-[1920px] px-5 sm:px-8 lg:px-10'
/** The room between two parts of the page. */
export const GAP = 'mt-24 sm:mt-28 xl:mt-34'

/** What stands on a moving picture stands on a solid ground of its own, so it can be read on every frame. */
export const PILL = 'inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full bg-surface font-semibold leading-none text-ink'
/** Whoever uses the keyboard sees the ring around the whole window. */
export const RING = 'outline-ink outline-offset-2 has-[a:focus-visible]:outline-[3px]'
export const INK = 'inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-ink font-semibold text-bg transition duration-200 ease-soft hover:opacity-88 active:scale-[0.98]'

/** The head of a part: a few very large words, and one short text beside them. */
export function Head({ id, title, children }: { id: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-x-14 gap-y-5 lg:flex-row lg:items-end lg:justify-between">
      <h2 id={id} className="loud max-w-[9.5em] text-[clamp(44px,7.4vw,136px)]">{title}</h2>
      {children && <div className="max-w-[460px] text-lg text-ink-2 lg:mb-[0.6em] lg:w-[36%] lg:shrink-0">{children}</div>}
    </div>
  )
}
