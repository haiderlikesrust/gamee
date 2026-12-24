'use client'

import Image from 'next/image'
import { Cover } from '@/components/cover'
import { usd } from '@/lib/client'
import type { PlanView } from '@/lib/plan-view'
import type { GameDetail, VersionView } from '@/lib/types'
import { Ago, useNow } from '../game/bits'
import { serverNow } from '@/lib/clock'
import { ButtonLink } from '../ui'
import { MAKER, span } from './words'

/** Who made it and for how much. */
export function Made({ v, game }: { v: VersionView; game: GameDetail }) {
  const by = v.maker === 'creator' ? 'You brought it back' : v.jobKind === null ? 'The game it started from' : `Made by ${MAKER[v.maker ?? game.builder]}`
  return <>{by}, <Ago ts={v.createdAt} />.{v.costUsd ? ` It cost ${usd(v.costUsd)}.` : ''}</>
}

export function LiveVersion({ game, base }: { game: GameDetail; base: string }) {
  const v = game.versions.find((x) => x.n === game.versionN)
  if (!v) return <p className="text-ink-2">The first version is being published.</p>
  const alt = `${game.name}, version ${v.n}`, sizes = '(min-width: 1280px) 360px, 100vw'
  return (
    <section aria-label="The version players have">
      <div className="relative aspect-video overflow-hidden rounded-card bg-sunken">{v.picture ? <Image src={v.picture} alt={alt} fill sizes={sizes} className="object-cover" /> : <Cover game={game} alt={alt} sizes={sizes} />}</div>
      <div className="mt-4 flex items-start gap-4 px-1">
        <div className="min-w-0 flex-1"><h2 className="font-sans! text-base! font-semibold tracking-normal!">Version {v.n} is live</h2><p className="num text-[15px] text-ink-2"><Made v={v} game={game} /></p></div>
        <ButtonLink href={`${base}/versions`}>Versions</ButtonLink>
      </div>
    </section>
  )
}

/** Only there while a finished version waits. The first thing on the page. */
export function Ready({ view, base }: { view: PlanView; base: string }) {
  const now = useNow(30_000) ?? serverNow(), t = view.tryout
  if (!t) return null
  return (
    <section aria-label="A new version" className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-4 rounded-card bg-surface p-5 sm:p-7">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="text-2xl sm:text-[28px]">Version {t.n} is ready</h2>
        <p className="num mt-1 text-ink-2">{readyLine(view, now)}</p>
      </div>
      <ButtonLink href={`${base}/look/new`} tone="ink" size="lg" className="max-sm:w-full">Look at it</ButtonLink>
    </section>
  )
}
export function readyLine({ tryout: t }: Pick<PlanView, 'tryout'>, now: number): string {
  if (!t) return ''
  if (t.stale) return `Version ${t.live} went live in the meantime. We bring the two together and test it again.`
  if (t.holds) return `Players cannot get it as it is. ${t.holds}`
  const left = t.endsAt - now
  if (left <= 0) return 'Players get it in a moment.'
  return t.given ? `Players get it in ${span(left)}, when the contest is over.` : `Without an answer it goes live in ${span(left)}.`
}
