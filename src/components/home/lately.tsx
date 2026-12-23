'use client'

import Image from 'next/image'
import Link from 'next/link'
import { compact, gamePath, useApi, usd } from '@/lib/client'
import type { Activity, ActivityKind, Pulse } from '@/lib/server/activity'
import { Ago } from '../game/bits'
import { CalendarIcon, ChartIcon, CheckIcon, FlagIcon, FlameIcon, LockIcon, PlayIcon, TrophyIcon, WrenchIcon } from '../game/icons'
import { cx } from '../ui'

const ICONS: Record<ActivityKind, typeof PlayIcon> = {
  launched: FlagIcon, building: WrenchIcon, built: CheckIcon, fixed: WrenchIcon, won: TrophyIcon, event: CalendarIcon, burned: FlameIcon, bonded: LockIcon, score: ChartIcon,
}

/** The whole site in one or two short sentences. Only says what is not zero. */
function pulseLine({ games, players, building, prizesUsd }: Pulse): string {
  return [
    players > 0 ? `${compact(players)} ${players === 1 ? 'person has' : 'people have'} played today.` : `${compact(games)} ${games === 1 ? 'game is' : 'games are'} open.`,
    building > 0 && `The AI is working on ${compact(building)} ${building === 1 ? 'game' : 'games'}.`,
    prizesUsd >= 0.01 && `Players have earned coins worth ${usd(prizesUsd)} at today’s prices.`,
  ].filter(Boolean).join(' ')
}

/** What happened in all games, newest first. It fills itself from what the games write down, and goes on while the page is open. */
export function Lately({ initial }: { initial: { latest: Activity[]; pulse: Pulse } }) {
  const { data = initial } = useApi<{ latest: Activity[]; pulse: Pulse }>('/api/activity', { every: 20_000, initial })
  if (data.latest.length === 0) return null
  return (
    <section aria-labelledby="lately">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1.5">
        <h2 id="lately" className="text-2xl">Lately on Coinop</h2>
        <p className="num text-[15px] text-ink-2">{pulseLine(data.pulse)}</p>
      </div>
      <ul className="swipe -mx-5 gap-2.5 scroll-px-5 px-5 sm:-mx-8 sm:scroll-px-8 sm:px-8 lg:mx-0 lg:grid lg:grid-cols-4 lg:gap-x-8 lg:gap-y-6 lg:overflow-visible lg:px-0">
        {data.latest.slice(0, data.latest.length < 8 ? 4 : 8).map((a) => {
          const Icon = ICONS[a.kind]
          return (
            <li key={a.id} className="group relative flex w-[290px] shrink-0 animate-unfold gap-3 rounded-[22px] bg-surface p-3.5 lg:w-auto lg:rounded-none lg:bg-transparent lg:p-0">
              <span className="relative size-11 shrink-0">
                <Image src={a.game.logo} alt="" width={44} height={44} className="size-11 rounded-full object-cover" />
                <span className={cx('absolute -bottom-1 -right-1 grid size-5.5 place-items-center rounded-full bg-ink text-bg ring-2 ring-surface lg:ring-bg')}><Icon className={cx('size-3.5', a.kind === 'building' && 'animate-working')} /></span>
              </span>
              <span className="min-w-0">
                <span className="flex items-baseline gap-2">
                  <Link href={gamePath(a.game.mint)} className="truncate font-semibold after:absolute after:inset-0 after:rounded-[22px] group-hover:underline group-hover:decoration-line group-hover:decoration-2 group-hover:underline-offset-4">{a.game.name}</Link>
                  <Ago ts={a.ts} className="shrink-0 text-[13px] text-ink-3" />
                </span>
                <span className="num line-clamp-3 text-[15px] leading-snug text-ink-2">{a.text}</span>
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
