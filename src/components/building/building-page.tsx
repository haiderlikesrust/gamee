'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { BUILD_STEPS, type BuildGame, type Building, type BuildLine, type BuildStep, type DoneBuild, type LiveBuild, type NextBuild } from '@/lib/building'
import { gamePath, playPath, useApi } from '@/lib/client'
import { about, startsLine } from '@/lib/in-line'
import { MILESTONES } from '@/lib/types'
import { Cover } from '../cover'
import { Ago, CoinLogo, SectionHead, useNow } from '../game/bits'
import { CheckIcon, PlayIcon } from '../game/icons'
import { Nothing } from '../game-card'
import { ButtonLink, cx, Spinner } from '../ui'
import { Compare } from './compare'

/** So often it asks again. The answer is shared, so a thousand people cost as much as one. */
const EVERY = 4000

export function BuildingPage({ initial }: { initial: Building }) {
  const { data = initial, error } = useApi<Building>('/api/building', { every: EVERY, initial })
  const ended = useEnded(data)
  const quiet = !data.now.length && !data.next.length
  return (
    <>
      <h1 className="text-4xl sm:text-5xl">Building now</h1>
      <p className="mt-3 max-w-[60ch] text-lg text-ink-2">Watch the AI build games. Every step shows up here while it happens, and every new version comes with a picture of the one before it.</p>
      {error && <p role="status" className="mt-6 rounded-control bg-sunken px-5 py-3.5 text-ink-2">The connection is gone for a moment. What you see is the last we heard, and this page keeps asking.</p>}
      {data.paused && <p role="status" className="mt-6 rounded-control bg-sunken px-5 py-3.5 text-ink-2">Building stands still on the whole site right now. Nothing is lost, and it goes on where it was.</p>}

      {data.now.length > 0 && (
        <section aria-label="At work" className="mt-8 space-y-6 sm:mt-10">
          {data.now.map((b) => <Live key={b.id} b={b} />)}
        </section>
      )}
      {ended.length > 0 && (
        <ul className="mt-6 space-y-2" aria-live="polite">
          {ended.map((g) => <li key={g.id} className="animate-unfold rounded-control bg-sunken px-5 py-3.5 text-ink-2">The AI has stopped working on <GameLink game={g.game} />, and there is no new version for players yet. The page of the game says how it goes on.</li>)}
        </ul>
      )}

      {quiet && (
        <div className="mt-10">
          <Nothing title="Nothing is being built right now"
            text={data.done.length ? 'The AI starts again when a game has earned its next part, or when somebody launches a new coin.' : 'When somebody launches a coin, the AI starts on its game and you can watch it here.'}
            action={<div className="flex flex-wrap justify-center gap-2.5 sm:justify-start"><ButtonLink href="/create" tone="ink">Create a game</ButtonLink><ButtonLink href="/#starts" className="bg-surface">Try our games</ButtonLink></div>} />
        </div>
      )}

      {data.next.length > 0 && (
        <section className="mt-14">
          <SectionHead title="Next in line">Paid for, and waiting for its turn.</SectionHead>
          <ol className="grid gap-x-12 gap-y-5 md:grid-cols-2">{data.next.map((b) => <Next key={b.id} b={b} />)}</ol>
        </section>
      )}

      {data.done.length > 0 && (
        <section className="mt-14">
          <SectionHead title="Just finished">{data.done.some((d) => d.before && d.after) ? 'Move the line in a picture to see what a build has changed.' : 'New versions that players have now.'}</SectionHead>
          <ol className="grid gap-x-8 gap-y-12 md:grid-cols-2">{data.done.map((d, i) => <Done key={d.id} d={d} large={i === 0 && data.done.length % 2 === 1} />)}</ol>
        </section>
      )}
    </>
  )
}

/** Builds that were at work while this page was open and ended without a new version. Without a word they would only be gone. */
function useEnded(data: Building): { id: string; game: BuildGame }[] {
  const [seen, setSeen] = useState<{ from: Building; now: LiveBuild[]; ended: { id: string; game: BuildGame }[] }>({ from: data, now: data.now, ended: [] })
  if (seen.from !== data) {
    const there = (id: string) => data.now.some((b) => b.id === id) || data.next.some((b) => b.id === id) || data.done.some((d) => d.id.startsWith(id))
    const games = new Set(data.now.map((b) => b.game.mint))
    const ended = [...seen.now, ...seen.ended].filter((b, i, all) => !there(b.id) && !games.has(b.game.mint) && all.findIndex((x) => x.id === b.id) === i).map(({ id, game }) => ({ id, game })).slice(0, 3)
    setSeen({ from: data, now: data.now, ended })
    return ended
  }
  return seen.ended
}

const titleOf = (b: Pick<LiveBuild, 'kind' | 'milestone'>) => (b.kind === 'autofix' ? 'Bug fix' : b.kind === 'request' ? 'A change' : MILESTONES.find((m) => m.id === b.milestone)?.name ?? 'The next part')

const GameLink = ({ game }: { game: BuildGame }) => <Link href={gamePath(game.mint)} className="font-semibold text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">{game.name}</Link>

/** 48 s, 3 min 05 s, 1 h 12 min. */
function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60)
  return s < 60 ? `${s} s` : m < 60 ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${Math.floor(m / 60)} h ${m % 60} min`
}

function Since({ ts }: { ts: number }) {
  const now = useNow(1000)
  return <>{now === null ? '' : clock(now - ts)}</>
}

// ---- At work ------------------------------------------------------------------------------

const STEP: Record<BuildStep, { name: string; doing: string }> = {
  read: { name: 'Read', doing: 'The AI reads the game' },
  write: { name: 'Write', doing: 'The AI writes the game' },
  test: { name: 'Test', doing: 'Our test player plays it' },
  live: { name: 'Go live', doing: 'It gets ready for players' },
}

function StepsBar({ step }: { step: BuildStep }) {
  const at = BUILD_STEPS.indexOf(step)
  return (
    <ol className="grid grid-cols-4 gap-2" aria-label="Steps of this build">
      {BUILD_STEPS.map((s, i) => (
        <li key={s} aria-current={i === at ? 'step' : undefined}>
          <span aria-hidden className={cx('block h-1.5 rounded-full transition-colors duration-500 ease-soft', i <= at ? 'bg-ink' : 'bg-line', i === at && 'animate-working')} />
          <span className={cx('mt-2 flex items-center gap-1 text-[15px]', i === at ? 'font-semibold text-ink' : i < at ? 'text-ink-2' : 'text-ink-3')}>{i < at && <CheckIcon className="size-4 shrink-0" />}{STEP[s].name}</span>
        </li>
      ))}
    </ol>
  )
}

const DOT: Record<BuildLine['tone'], string> = { info: 'bg-ink-3', good: 'bg-up', bad: 'bg-down' }

function Live({ b }: { b: LiveBuild }) {
  return (
    // The page of the coin links to its own build.
    <article id={b.game.mint} className="grid scroll-mt-24 gap-x-10 gap-y-6 rounded-card bg-surface p-5 sm:p-7 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <Picture>
          {b.before ? <Image src={b.before.src} alt={`${b.game.name} as players have it now, version ${b.before.n}`} fill loading="eager" sizes={WIDE} className="object-cover" />
            : <Cover game={{ ...b.game, coverComing: null }} alt={b.game.name} sizes={WIDE} />}
        </Picture>
        <p className="mt-3 text-[15px] text-ink-2">{b.before ? 'This is what players have now. The new picture comes with the new version.' : 'The new picture comes with the new version.'}</p>
      </div>
      <div className="min-w-0">
        <Who game={b.game} />
        <h2 className="mt-5 text-3xl">{titleOf(b)}</h2>
        <p className="mt-1.5 text-ink-2">{b.what}</p>
        <div className="mt-6"><StepsBar step={b.step} /></div>
        <p className="num mt-5 flex items-center gap-2.5 text-[17px] font-semibold"><Spinner className="shrink-0" /><span key={b.step} className="animate-swap" aria-live="polite">{STEP[b.step].doing}</span></p>
        <p className="num mt-1 text-[15px] text-ink-2">At work for <Since ts={b.startedAt} />.{b.takes !== null && ` The last ones like it took ${about(b.takes)}.`}</p>
        {b.lines.length > 0 && (
          <ol className="mt-5 space-y-2.5 border-t border-line pt-5" aria-label="What happened, the newest first">
            {b.lines.toReversed().map((l) => (
              <li key={l.id} className="flex animate-unfold gap-3 text-[15px]">
                <span aria-hidden className={cx('mt-2 size-1.5 shrink-0 rounded-full', DOT[l.tone])} />
                <span className="min-w-0 flex-1 leading-snug">{l.text}</span>
                <Ago ts={l.at} className="shrink-0 text-[13px] leading-snug text-ink-3" />
              </li>
            ))}
          </ol>
        )}
      </div>
    </article>
  )
}

const WIDE = '(min-width: 1024px) 640px, 100vw'
const Picture = ({ children }: { children: ReactNode }) => <div className="relative aspect-video w-full overflow-hidden rounded-card bg-sunken">{children}</div>

function Who({ game, children }: { game: BuildGame; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <CoinLogo src={game.logo} size={44} />
      <div className="min-w-0 flex-1">
        <Link href={gamePath(game.mint)} className="block truncate font-display text-lg font-semibold leading-tight hover:underline">{game.name}</Link>
        <p className="num truncate text-[15px] text-ink-3">{children ?? `$${game.symbol}`}</p>
      </div>
      <a href={playPath(game.mint)} aria-label={`Play ${game.name}`} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-sunken pl-3.5 pr-5 text-[15px] font-semibold transition duration-200 ease-soft hover:bg-ink hover:text-bg"><PlayIcon />Play</a>
    </div>
  )
}

// ---- Next and finished --------------------------------------------------------------------

function Next({ b }: { b: NextBuild }) {
  const line = startsLine({ ahead: b.ahead, starts: b.starts, takes: null })
  return (
    <li className="flex gap-3.5">
      <CoinLogo src={b.game.logo} size={44} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="truncate"><GameLink game={b.game} /></p>
        <p className="mt-0.5 text-[15px] text-ink-2">{b.what}</p>
        <p className="num mt-0.5 text-[15px] text-ink-3">{line[0]!.toUpperCase() + line.slice(1)}.</p>
      </div>
    </li>
  )
}

function Done({ d, large }: { d: DoneBuild; large: boolean }) {
  // The pictures are 960 wide, so the large one does not get wider than that.
  const sizes = large ? '(min-width: 1024px) 760px, 100vw' : '(min-width: 768px) 50vw, 100vw'
  return (
    <li className={cx('min-w-0 animate-swap', large && 'md:col-span-2 lg:grid lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-center lg:gap-x-10')}>
      {d.before && d.after ? <Compare name={d.game.name} before={d.before} after={d.after} sizes={sizes} />
        : <Picture>{d.after ? <Image src={d.after.src} alt={`${d.game.name}, version ${d.after.n}`} fill sizes={sizes} className="object-cover" /> : <Cover game={{ ...d.game, coverComing: null }} alt={d.game.name} sizes={sizes} />}</Picture>}
      <div className="min-w-0">
        <div className={cx('mt-4', large && 'lg:mt-0')}><Who game={d.game}>${d.game.symbol}, <Ago ts={d.at} /></Who></div>
        <h3 className={cx('mt-3 text-xl', large && 'lg:mt-5 lg:text-3xl')}>{titleOf(d)}</h3>
        <p className="mt-1 text-ink-2">{d.what}{d.took !== null && <> The AI worked on it for <span className="num whitespace-nowrap">{clock(d.took * 1000)}</span>.</>}</p>
      </div>
    </li>
  )
}
