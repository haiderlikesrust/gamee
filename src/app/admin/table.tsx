import type { ReactNode } from 'react'
import { cx } from '@/components/ui'

const TEXT_COLUMNS = ['Job', 'State', 'Working on', 'Why', 'Pack', 'Player', 'Order']

/** `left` is the row's name in the first column, `text` is any other column of words. Numbers line up on the right. */
export function Cell({ left, text, children }: { left?: boolean; text?: boolean; children: ReactNode }) {
  return <td className={cx('num whitespace-nowrap py-1.5 align-middle text-[15px]', left ? 'pr-6' : 'pl-6', left || text ? 'text-left' : 'text-right')}>{children}</td>
}

export function Table({ title, label, head, empty, children }: { title: string; label: string; head: string[]; empty: string | null; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-2xl">{title}</h2>
      {empty ? <p className="mt-2 text-ink-2">{empty}</p> : (
        <div className="mt-3 overflow-x-auto rounded-card bg-surface px-6 py-3 outline-offset-2" tabIndex={0} role="region" aria-label={label}>
          <table className="w-full border-collapse">
            <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={cx('whitespace-nowrap py-2.5 text-sm font-medium text-ink-3', i === 0 ? 'pr-6' : 'pl-6', i === 0 || TEXT_COLUMNS.includes(h) ? 'text-left' : 'text-right')}>{h}</th>)}</tr></thead>
            <tbody>{children}</tbody>
          </table>
        </div>
      )}
    </section>
  )
}
