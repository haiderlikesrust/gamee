import { newCoinShares, percentOf } from '@/lib/prizes'
import type { PublicConfig } from '@/lib/types'
import { cx } from '../cx'
import { ButtonLink } from '../ui'
import { Seat } from './coin'
import { EDGE } from './part'

const TRADE = 100, R = 258
const money = (n: number) => `$${n.toLocaleString('en-US', Number.isInteger(n) ? undefined : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** A coin with the fee cut out of it, drawn true to size. The words stand above the cut, which is thin and reaches the middle. Every number comes from pump.fun and the settings of the site. */
export function Fee({ fees }: { fees: PublicConfig['fees'] }) {
  const s = newCoinShares({ fees }), longest = Math.max(s.others, s.build, s.treasury)
  const angle = (s.total / 10_000) * Math.PI, OUT = 84
  const point = (t: number, x = 0) => `${(280 + x + R * Math.cos(t)).toFixed(1)} ${(270 + R * Math.sin(t)).toFixed(1)}`
  const body = `M280 270L${point(angle)}A${R} ${R} 0 1 1 ${point(-angle)}Z`, slice = `M${280 + OUT} 270L${point(-angle, OUT)}A${R} ${R} 0 0 1 ${point(angle, OUT)}Z`
  const fee = (TRADE * s.total) / 10_000
  const parts = [
    { id: 'pump', bps: s.others, text: 'pump.fun, where the coin trades. Ploot adds nothing.', look: 'bg-sunken' },
    { id: 'build', bps: s.build, text: 'The AI that builds and fixes the game.', look: 'bg-ink text-bg' },
    { id: 'treasury', bps: s.treasury, text: 'The game’s treasury. The creator decides what it does.', look: 'bg-surface' },
  ]
  return (
    <section aria-labelledby="fee" className={cx(EDGE, 'grid items-center gap-x-10 gap-y-8 overflow-x-clip min-[1921px]:overflow-x-visible lg:grid-cols-[46%_minmax(0,1fr)] lg:pl-0!')}>
      <svg viewBox="0 0 640 556" aria-hidden className="w-full max-sm:-ml-[24vw] max-sm:w-[112vw] max-sm:max-w-none sm:max-lg:-ml-24 sm:max-lg:w-[72vw] lg:-ml-[9%]">
        <path d={body} fill="var(--coin-deep)" transform="translate(0 14)" /><path d={body} fill="var(--coin)" />
        <path d={slice} fill="var(--coin-deep)" transform="translate(0 9)" /><path d={slice} fill="var(--coin)" />
        <g textAnchor="middle" fill="var(--coin-ink)">
          <text x="262" y="212" className="num font-display" fontWeight="700" fontSize="88" letterSpacing="-3">{money(TRADE - fee)}</text>
          <text x="262" y="249" fontWeight="500" fontSize="23">of a {money(TRADE)} trade stays in it</text>
        </g>
      </svg>
      <div>
        <h2 id="fee" className="loud text-[clamp(44px,6vw,108px)]">Every trade pays for the game.</h2>
        <p className="mt-6 max-w-xl text-lg text-ink-2">Ploot takes no launch fee and no subscription. pump.fun takes {percentOf(s.total)} of a trade and gives {percentOf(s.game)} to the game. Ploot adds no fee of its own. A game is only built as far as its own coin has earned.</p>
        <ul className="num mt-8 grid gap-2.5">
          {parts.map((p) => (
            // As long as its share, but never too short for its words.
            <li key={p.id} style={{ width: `${Math.max(76, (p.bps / longest) * 100)}%` }} className={cx('flex min-h-21 items-center gap-4 rounded-[42px] px-6 py-3 max-sm:w-full! sm:gap-6 sm:px-8 lg:min-h-24', p.look)}>
              {p.id === 'treasury' && <Seat id="fee" ring className="-ml-2.5 size-14 sm:-ml-4 sm:size-16" />}
              <strong className="loud shrink-0 text-[34px] sm:text-[44px]">{percentOf(p.bps)}</strong>
              <span className="min-w-0 text-[15px] leading-snug sm:text-lg">{p.text}</span>
            </li>
          ))}
        </ul>
        <p className="mt-6 max-w-xl text-lg text-ink-2">Until the AI has built the first version, the game’s whole {percentOf(s.game)} pays the AI. Then half of it goes to the treasury, and prizes start.</p>
        <ButtonLink href="/how" size="lg" className="mt-7 rounded-full!">See how it works</ButtonLink>
      </div>
    </section>
  )
}
