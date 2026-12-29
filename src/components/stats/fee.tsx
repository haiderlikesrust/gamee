import type { SiteStats } from '@/lib/server/stats'
import { sol } from '@/lib/client'
import { cx } from '../ui'
import { exactUsd } from './words'

/** Everything that traders ever paid in fees, to scale. The colours are those of "How it works". */
export function FeeParts({ fee, solUsd }: { fee: SiteStats['fee']; solUsd: number }) {
  const parts = [
    { id: 'treasury', lamports: fee.treasury, name: 'The games’ treasuries', text: 'For prizes, events, building and buybacks, as each creator has decided.', fill: 'bg-coin text-coin-ink' },
    { id: 'building', lamports: fee.building, name: 'Building and fixing', text: 'Pays the AI that makes the games and repairs them.', fill: 'bg-pot-build text-white' },
    { id: 'pump', lamports: fee.pump, name: 'pump.fun', text: 'Where all coins trade. Ploot takes nothing from a trade for itself.', fill: 'bg-line text-ink' },
    {
      id: 'waiting', lamports: fee.waiting, ...(fee.partly
        ? { name: 'Not in our books', text: 'Still at pump.fun, or collected before some of our records were lost. What waits at pump.fun is divided when it is fetched.' }
        : { name: 'Not collected yet', text: 'Still at pump.fun. It is fetched when it is worth the network fee. Then it goes to building, and from the first version on half of it to the treasury.' }),
      fill: 'bg-surface text-ink inset-ring-2 inset-ring-line dark:inset-ring-ink-3/60',
    },
  ].filter((p) => p.id !== 'waiting' || BigInt(p.lamports) > 0n).map((p) => ({ ...p, usd: (Number(p.lamports) / 1e9) * solUsd }))
  const all = parts.reduce((n, p) => n + p.usd, 0)
  const share = (n: number) => (all > 0 ? n / all : 0)
  const percent = (n: number) => `${(share(n) * 100).toLocaleString('en-US', { maximumFractionDigits: share(n) < 0.01 ? 1 : 0 })}%`
  return (
    <div>
      {all > 0 && (
        <div aria-hidden className="num flex h-20 gap-0.5 sm:h-24">
          {parts.filter((p) => p.usd > 0).map((p, i, shown) => (
            <div key={p.id} style={{ flexGrow: Math.max(share(p.usd), 0.012) }} className={cx('flex min-w-0 basis-0 items-center overflow-hidden rounded-md font-display text-lg font-semibold sm:text-2xl', p.fill, share(p.usd) > 0.15 && 'px-3 sm:px-5', i === 0 && 'rounded-l-[24px]', i === shown.length - 1 && 'rounded-r-[24px]')}>{share(p.usd) > 0.15 && percent(p.usd)}</div>
          ))}
        </div>
      )}
      <dl className={cx('mt-7 grid gap-x-10 gap-y-6 sm:grid-cols-2', parts.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
        {parts.map((p) => (
          <div key={p.id} className="flex gap-3">
            <span aria-hidden className={cx('mt-1 size-4 shrink-0 rounded-md', p.fill)} />
            <div className="min-w-0">
              <dt className="font-semibold">{p.name}</dt>
              <dd>
                <span className="block font-display text-2xl font-semibold leading-tight">{exactUsd(p.usd)}</span>
                <span className="num block text-[15px] text-ink-2">{sol(p.lamports)} SOL, {percent(p.usd)}</span>
                <span className="mt-1 block text-[13px] leading-snug text-ink-3">{p.text}</span>
              </dd>
            </div>
          </div>
        ))}
      </dl>
    </div>
  )
}
