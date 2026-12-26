import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { CheckIcon } from '@/components/game/icons'
import { docsPage, docsPath, type DocsSlug } from '@/lib/docs-pages'
import SHOTS from '@/lib/docs-shots.json'
import { CopyButton } from './copy'

// What the pages of /docs are made of. The words stand in src/app/docs, the examples in src/lib/server/docs-examples.ts.

/** The top of a page. Title and line come from the table of contents. */
export function Top({ slug, children }: { slug: DocsSlug; children: ReactNode }) {
  return (
    <header>
      <h1 className="text-[40px] leading-[1.04] tracking-[-0.03em] sm:text-[56px]">{docsPage(slug).title}</h1>
      <div className="mt-5 max-w-[62ch] text-lg text-ink-2 sm:text-xl">{children}</div>
    </header>
  )
}

export function Section({ page, id, children }: { page: DocsSlug; id: string; children: ReactNode }) {
  const title = docsPage(page).sections.find((s) => s.id === id)?.title
  if (!title) throw new Error(`/docs/${page} has no section ${id}`)
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-16 scroll-mt-6 sm:mt-20">
      <h2 id={`${id}-title`} className="group text-[28px] sm:text-4xl">
        <a href={`#${id}`} className="decoration-ink-3/45 underline-offset-[0.18em] hover:underline">{title}</a>
      </h2>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  )
}

export const P = ({ children }: { children: ReactNode }) => <p className="max-w-[68ch] text-[17px] leading-relaxed text-ink-2">{children}</p>
export const B = ({ children }: { children: ReactNode }) => <b className="font-semibold text-ink">{children}</b>
export const H = ({ children }: { children: ReactNode }) => <h3 className="pt-4 text-xl sm:text-2xl">{children}</h3>
/** Leads to another page of the docs, or anywhere else on the site. */
export const To = ({ page, section, href, children }: { page?: DocsSlug; section?: string; href?: string; children: ReactNode }) =>
  <Link href={href ?? docsPath(page!, section)} className="font-semibold text-ink underline decoration-ink-3/45 underline-offset-4 hover:decoration-ink">{children}</Link>

export function List({ children, steps }: { children: ReactNode; /** One after the other. */ steps?: boolean }) {
  const Tag = steps ? 'ol' : 'ul'
  return <Tag className={cx('max-w-[68ch] space-y-2.5 pl-6 text-[17px] leading-relaxed text-ink-2 marker:font-semibold marker:text-ink-3', steps ? 'list-decimal' : 'list-disc')}>{children}</Tag>
}

export function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="max-w-[72ch] rounded-[24px] bg-surface px-5 py-4 sm:px-6 sm:py-5">
      <p className="font-display text-lg font-semibold">{title}</p>
      <div className="mt-1 text-[16px] leading-relaxed text-ink-2">{children}</div>
    </aside>
  )
}

/** On a phone every row stands on its own, with the head of the column above each value, so nothing is cut off. The roles are written out because a table that is laid out as blocks loses them. */
export function Table({ label, head, rows }: { label: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="rounded-[24px] bg-surface px-5 py-2 sm:px-6">
      <table role="table" aria-label={label} className="num w-full border-collapse text-left text-[16px] max-sm:block">
        <thead role="rowgroup" className="max-sm:sr-only"><tr role="row">{head.map((h) => <th key={h} role="columnheader" scope="col" className="py-3 pr-6 align-bottom text-[14px] font-medium text-ink-3">{h}</th>)}</tr></thead>
        <tbody role="rowgroup" className="max-sm:block">
          {rows.map((r, i) => (
            <tr key={i} role="row" className="border-line max-sm:block max-sm:py-3.5 max-sm:not-first:border-t sm:border-t">
              {r.map((c, j) => j
                ? <td key={j} role="cell" className="align-top text-ink-2 max-sm:mt-1.5 max-sm:block sm:py-3 sm:pr-6"><span aria-hidden className="block text-[13px] text-ink-3 sm:hidden">{head[j]}</span>{c}</td>
                : <th key={j} role="rowheader" scope="row" className="align-top font-semibold max-sm:block sm:py-3 sm:pr-6">{c}</th>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Words to copy into the site. */
export function Prompt({ children, label }: { children: string; label?: string }) {
  return (
    <figure className="flex items-start gap-3 rounded-[24px] bg-surface py-4 pl-5 pr-3 sm:pl-6">
      <blockquote className="min-w-0 flex-1 py-1.5 text-[17px] leading-relaxed">{label && <span className="mb-1 block text-[14px] font-medium text-ink-3">{label}</span>}{children}</blockquote>
      <CopyButton text={children} />
    </figure>
  )
}

/** What a creator writes, and what the site makes of it. The second line comes from the code that reads such sentences. */
export function Turns({ said, into, note }: { said: string; into: ReactNode; note?: ReactNode }) {
  return (
    <li className="rounded-[24px] bg-surface p-5 sm:px-6">
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 py-1.5 text-[16px] leading-relaxed text-ink-2"><span className="block text-[14px] font-medium text-ink-3">You write</span>{said}</p>
        <CopyButton text={said} />
      </div>
      <div className="mt-3 border-t border-line pt-4">
        <p className="flex items-center gap-2 text-[14px] font-medium text-ink-3"><CheckIcon className="size-4 text-up" />The site makes of it</p>
        <p className="mt-1 font-display text-lg font-semibold leading-snug sm:text-xl">{into}</p>
        {note && <p className="mt-2 text-[15px] text-ink-2">{note}</p>}
      </div>
    </li>
  )
}

/** The one of ui.tsx only works in the browser. */
const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

export type ShotName = keyof typeof SHOTS
/** A picture of the site, in the theme the reader has. Only that one is loaded. Never larger than it is on the site. A press opens it alone, because on a phone it is small. */
export function Shot({ name, alt, children }: { name: ShotName; alt: string; children?: ReactNode }) {
  const { w, h } = SHOTS[name]
  return (
    <figure>
      {(['light', 'dark'] as const).map((theme) => (
        <a key={theme} href={`/docs/${name}-${theme}.webp`} target="_blank" rel="noreferrer" title="Open the picture" className={theme === 'light' ? 'block dark:hidden' : 'hidden dark:block'} style={{ maxWidth: w }}>
          <Image src={`/docs/${name}-${theme}.webp`} alt={alt} width={w} height={h} loading="lazy" sizes={`(min-width: 1024px) ${Math.min(w, 820)}px, 100vw`} className="h-auto w-full rounded-[24px] outline outline-line" />
        </a>
      ))}
      {children && <figcaption className="mt-3 max-w-[68ch] text-[15px] text-ink-3">{children}</figcaption>}
    </figure>
  )
}

export function Question({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="group rounded-[24px] bg-surface px-5 open:pb-5 sm:px-6">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-display text-lg font-semibold [&::-webkit-details-marker]:hidden">
        {q}
        <svg viewBox="0 0 20 20" className="size-5 shrink-0 text-ink-3 transition group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 7.5 5 5 5-5" /></svg>
      </summary>
      <div className="max-w-[68ch] space-y-3 text-[16px] leading-relaxed text-ink-2">{children}</div>
    </details>
  )
}
