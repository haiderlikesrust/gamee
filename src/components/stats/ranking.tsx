import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { coins, gamePath, sol, usd } from '@/lib/client'
import type { Ranked } from '@/lib/server/stats'
import { GoldLine, GoldPlate } from '../gold'
import { cx } from '../ui'
import { count, many } from './words'

type Kind = 'traded' | 'earned' | 'played'

/** The first five by one number. The site's own coin wears its gold here too, but it stands where its number puts it. */
export function Ranking({ title, how, kind, rows, solUsd, empty }: { title: string; how: ReactNode; kind: Kind; rows: Ranked[]; solUsd: number; empty: string }) {
  const value = (r: Ranked) => (kind === 'played' ? many(r.value, 'player') : usd(r.value))
  const more = (r: Ranked) => (kind === 'played' ? many(Number(r.more), 'run') : kind === 'earned' ? `${coins(r.more)} ${r.symbol}` : solUsd > 0 ? `${sol(String(Math.round((r.value / solUsd) * 1e9)))} SOL` : '')
  return (
    <section aria-labelledby={`top-${kind}`} className="min-w-0">
      <h3 id={`top-${kind}`} className="text-2xl">{title}</h3>
      <p className="mt-1.5 min-h-6 text-[15px] text-ink-3">{how}</p>
      {rows.length === 0 ? <p className="mt-5 rounded-2xl bg-sunken px-5 py-4 text-[15px] text-ink-2">{empty}</p> : (
        <ol className="mt-3">
          {rows.map((r, i) => (
            <li key={r.mint} className={cx('group relative flex items-center gap-3 py-3', i > 0 && !r.platform && !rows[i - 1]!.platform && 'border-t border-line', r.platform && 'on-gold my-1')}>
              {r.platform && <GoldPlate className="-inset-x-3 inset-y-0 rounded-[20px]" />}
              <span className="num w-4 shrink-0 text-center text-[15px] text-ink-3">{count(i + 1)}</span>
              <Image src={r.logo} alt="" width={40} height={40} className="size-10 shrink-0 rounded-full bg-sunken object-cover" />
              <span className="min-w-0 flex-1">
                <Link href={gamePath(r.mint)} className="block truncate font-semibold after:absolute after:inset-0 after:rounded-[20px] group-hover:underline group-hover:decoration-line group-hover:decoration-2 group-hover:underline-offset-4">{r.name}</Link>
                {r.platform ? <GoldLine /> : <span className="block truncate text-[13px] text-ink-3">${r.symbol}</span>}
              </span>
              <span className="num shrink-0 text-right">
                <span className="block font-semibold">{value(r)}</span>
                <span className="block text-[13px] text-ink-2">{more(r)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
