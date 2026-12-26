'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { cx } from '@/components/ui'
import { DOCS, DOCS_FOR, docsPath, type DocsPage } from '@/lib/docs-pages'

const at = (path: string) => DOCS.findIndex((p) => docsPath(p.slug) === path)

/** The section somebody reads right now: the last one whose heading is above the upper third of the window. */
function useReading(page: DocsPage | undefined) {
  const [id, setId] = useState<string | null>(null)
  useEffect(() => {
    if (!page) return
    const look = () => setId(page.sections.findLast((s) => (document.getElementById(s.id)?.getBoundingClientRect().top ?? Infinity) < innerHeight / 3)?.id ?? null)
    look()
    addEventListener('scroll', look, { passive: true })
    return () => removeEventListener('scroll', look)
  }, [page])
  return id
}

function Links({ onGo }: { onGo?: () => void }) {
  const path = usePathname(), open = DOCS[at(path)], reading = useReading(open)
  return (
    <div className="space-y-6">
      {(['start', 'creator', 'player'] as const).map((who) => (
        <div key={who}>
          {who !== 'start' && <p className="px-3 pb-1 text-[14px] font-medium text-ink-3">{DOCS_FOR[who]}</p>}
          <ul>
            {DOCS.filter((p) => p.for === who).map((p) => (
              <li key={p.slug}>
                <Link href={docsPath(p.slug)} onClick={onGo} aria-current={p === open ? 'page' : undefined}
                  className="flex min-h-10 items-center rounded-xl px-3 text-[16px] font-medium text-ink-2 transition hover:text-ink aria-[current=page]:bg-surface aria-[current=page]:font-semibold aria-[current=page]:text-ink max-lg:min-h-11">{p.title}</Link>
                {p === open && (
                  <ul className="mb-2 ml-3 mt-1 border-l border-line">
                    {p.sections.map((s) => (
                      <li key={s.id}>
                        <a href={`#${s.id}`} onClick={onGo} aria-current={reading === s.id ? 'location' : undefined}
                          className="-ml-px flex min-h-8 items-center border-l-2 border-transparent py-1 pl-3.5 text-[15px] leading-snug text-ink-3 transition hover:text-ink aria-[current=location]:border-ink aria-[current=location]:text-ink max-lg:min-h-11">{s.title}</a>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** Beside the text on a wide screen, and one line above it that opens on a small one. */
export function DocsNav() {
  const path = usePathname(), box = useRef<HTMLDetailsElement>(null)
  const shut = () => { if (box.current) box.current.open = false }
  useEffect(shut, [path])
  return (
    <>
      <nav aria-label="Docs" className="slim-scroll sticky top-6 hidden max-h-[calc(100dvh-3rem)] self-start overflow-y-auto pb-6 lg:block"><Links /></nav>
      <details ref={box} className="group rounded-[24px] bg-sunken lg:hidden dark:bg-line/40">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between px-5 font-semibold [&::-webkit-details-marker]:hidden">
          All pages
          <svg viewBox="0 0 20 20" className="size-5 text-ink-3 transition group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 7.5 5 5 5-5" /></svg>
        </summary>
        <nav aria-label="All pages" className="px-2 pb-4"><Links onGo={shut} /></nav>
      </details>
    </>
  )
}

/** The pages before and after this one. */
export function DocsNext() {
  const i = at(usePathname())
  if (i < 0) return null
  const [before, after] = [DOCS[i - 1], DOCS[i + 1]]
  return (
    <nav aria-label="Next page" className="mt-20 grid gap-3 sm:grid-cols-2">
      {[{ p: before, text: 'Before this' }, { p: after, text: 'Next' }].map(({ p, text }, k) => p && (
        <Link key={text} href={docsPath(p.slug)} className={cx('rounded-[24px] bg-surface px-6 py-5 transition hover:-translate-y-0.5', k === 1 && 'sm:col-start-2 sm:text-right')}>
          <span className="block text-[14px] text-ink-3">{text}</span>
          <span className="block font-display text-xl font-semibold">{p.title}</span>
        </Link>
      ))}
    </nav>
  )
}
