'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useState } from 'react'
import { Cover } from '@/components/cover'
import { Button, cx, Spinner } from '@/components/ui'
import { usd, useConfig } from '@/lib/client'
import { MILESTONES, TEMPLATES, type BuildEvent, type GameDetail, type PublicConfig, type VersionView } from '@/lib/types'
import { Ago, GoTo, SectionHead } from './bits'
import { Bugs } from './bugs-section'
import { doing, pause, Steps } from './build-steps'

/** Who makes what, in one line. */
function madeBy(g: GameDetail, config?: PublicConfig): string {
  const coder = g.builder === 'claude' ? 'Claude' : 'ChatGPT'
  const line = `Code by ${coder}${g.higgsfield ? ', art by Higgsfield' : ''}. ${g.hasGame ? `Started from the ${TEMPLATES[g.template].name.toLowerCase()} base${g.second && g.secondIn ? `, with parts of the ${TEMPLATES[g.second].name.toLowerCase()}` : ''}.${g.second && !g.secondIn ? ` Parts of the ${TEMPLATES[g.second].name.toLowerCase()} are not in it yet.` : ''}` : ''}`
  return config?.aiMode === 'demo' ? `${line} In this demo a script stands in for the AI.` : line
}

export function BuildSection({ game, events, feedError, config, onReport, getSession, onSent }: {
  game: GameDetail; events: BuildEvent[]; feedError?: string; config?: PublicConfig
  onReport: () => void; getSession?: () => Promise<string>; onSent: () => void
}) {
  return (
    <div className="space-y-16">
      <div className="grid gap-x-16 gap-y-14 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="min-w-0">
          <SectionHead title={game.versions.length > 1 ? `${game.versions.length} versions so far` : 'The story of the build'}>{madeBy(game, config)}</SectionHead>
          <Story game={game} />
        </section>
        <div className="space-y-12">
          <section className="rounded-card bg-surface p-5 sm:p-7">
            <h2 className="text-2xl">Right now</h2>
            <Working game={game} events={events} className="mt-2.5" />
            {game.activeJob?.status === 'running' && <Link href={`/building#${game.mint}`} className="mt-2 inline-flex min-h-10 items-center text-[15px] font-semibold text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">Watch it step by step</Link>}
            {!!game.ideas && <p className="num mt-2 text-[15px] text-ink-2">{game.ideas === 1 ? 'One idea of the creator waits' : `${game.ideas} ideas of the creator wait`} on the plan.</p>}
            <dl className="num mt-5 flex flex-wrap gap-x-8 gap-y-3 border-t border-line pt-4 text-[15px]">
              <div><dt className="text-ink-3">Earned for the AI</dt><dd className="font-display text-xl font-semibold">{usd(game.budget.earnedUsd - game.budget.starterUsd)}</dd></div>
              {game.budget.starterUsd > 0 && <div><dt className="text-ink-3">Starter money from Ploot</dt><dd className="font-display text-xl font-semibold">{usd(game.budget.starterUsd)}</dd></div>}
              <div><dt className="text-ink-3">Spent</dt><dd className="font-display text-xl font-semibold">{usd(game.budget.spentUsd)}</dd></div>
            </dl>
          </section>
          <section>
            <h2 className="mb-5 text-2xl">The seven parts</h2>
            <Steps game={game} />
          </section>
        </div>
      </div>
      <div className="grid gap-x-16 gap-y-14 lg:grid-cols-2">
        <Bugs game={game} onReport={onReport} getSession={getSession} onSent={onSent} />
        <Feed events={events} error={feedError} />
      </div>
    </div>
  )
}

/** What the AI does at this moment, as one sentence. */
export function Working({ game, events, className }: { game: GameDetail; events: BuildEvent[]; className?: string }) {
  const { data: config } = useConfig()
  const paused = config?.paused.building ? 'The owner of this site has paused building for now. The game stays as it is, and the AI goes on where it was.' : pause(events)
  return (
    <div className={cx('flex items-start gap-2.5 text-[17px]', className)} aria-live="polite">
      {!paused && game.activeJob?.status === 'running' && <Spinner className="mt-1.5 shrink-0" />}
      <p className="text-ink-2">{paused ?? doing(game)}</p>
    </div>
  )
}

// ---- The story ----------------------------------------------------------------------------

const VERSION_TEXT: Partial<Record<VersionView['status'], string>> = { rejected: 'Not released', rolled_back: 'Taken back' }

/** What a version was made for. */
function chapter(v: VersionView): string {
  if (v.maker === 'creator') return 'Back to an older version'
  if (v.part) return `The world grew: ${v.part}`
  if (v.jobKind === 'autofix') return 'Bug fix'
  if (v.jobKind === 'request') return 'A change the creator asked for'
  return MILESTONES.find((m) => m.id === v.milestone)?.name ?? 'The game goes live'
}

/** Which AI made it and what that cost. Missing for versions from before this was written down. */
function madeFor(v: VersionView): string | null {
  const by = v.maker === 'claude' ? 'Claude' : v.maker === 'chatgpt' ? 'ChatGPT' : null
  return by && `Made by ${by}${v.costUsd ? ` for ${usd(v.costUsd)}` : ''}.`
}

const FIRST = 4
function Story({ game }: { game: GameDetail }) {
  const [all, setAll] = useState(false)
  const versions = [...game.versions].sort((a, b) => b.n - a.n)
  if (versions.length === 0) return <p className="rounded-card bg-sunken px-6 py-8 text-ink-2">The starting game is being published. Every version gets a note and a picture here.</p>
  return (
    <>
      <ol className="space-y-8">
        {versions.slice(0, all ? undefined : FIRST).map((v, i) => {
          const live = v.n === game.versionN
          // One from its last test, or the cover of the coin for the version that is played.
          const picture = v.picture !== null || live
          const large = i === 0 && picture
          const sizes = large ? '(min-width: 1024px) 800px, 100vw' : '(min-width: 640px) 240px, 100vw'
          const alt = `${game.name}, version ${v.n}`
          return (
            <li key={v.n} className={cx('grid items-start gap-x-6 gap-y-4', !large && picture && 'sm:grid-cols-[240px_minmax(0,1fr)]')}>
              {picture && (
                <div className={cx('relative aspect-video w-full overflow-hidden bg-sunken', large ? 'rounded-card' : 'rounded-[20px]')}>
                  {v.picture ? <Image key={v.picture} src={v.picture} alt={alt} fill sizes={sizes} className="object-cover" /> : <Cover game={game} alt={alt} sizes={sizes} />}
                </div>
              )}
              <div className={cx('min-w-0', large && 'px-1')}>
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <h3 className="text-[22px] leading-tight">{chapter(v)}</h3>
                  <p className="num text-[15px] text-ink-3">Version {v.n}, <Ago ts={v.createdAt} /></p>
                  {(live || VERSION_TEXT[v.status]) && <span className={cx('text-[15px] font-semibold', live ? 'text-up' : 'text-down')}>{live ? 'You play this one' : VERSION_TEXT[v.status]}</span>}
                </div>
                <p className="mt-1.5 max-w-[65ch] whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{v.notes}</p>
                {madeFor(v) && <p className="num mt-1.5 text-[15px] text-ink-3">{madeFor(v)}</p>}
              </div>
            </li>
          )
        })}
      </ol>
      {versions.length > FIRST && !all && <Button className="mt-8" onClick={() => setAll(true)}>Show all {versions.length} versions</Button>}
    </>
  )
}

/** For the overview: the newest version and what comes next. The large one also lists every part, for a game that has little else to show yet. */
export function BuildDigest({ game, events, onGo, large, className }: { game: GameDetail; events: BuildEvent[]; onGo: () => void; large?: boolean; className?: string }) {
  const live = game.versions.find((v) => v.n === game.versionN)
  return (
    <section className={className}>
      <SectionHead title="How it grows" aside={<GoTo onClick={onGo}>The whole story</GoTo>} >{!large ? undefined : game.origin === 'registered' ? 'The AI builds one part after the other, from money set aside for it.' : 'Trading fees pay the AI for one part after the other.'}</SectionHead>
      <Working game={game} events={events} />
      {large && <div className="mt-6 max-w-2xl"><Steps game={game} /></div>}
      {live && !large && (
        <div className="mt-5 border-t border-line pt-5">
          <h3 className="text-lg">{chapter(live)} <span className="num font-sans text-[15px] font-normal text-ink-3">Version {live.n}, <Ago ts={live.createdAt} /></span></h3>
          <p className="mt-1 line-clamp-3 text-ink-2 [overflow-wrap:anywhere]">{live.notes}</p>
        </div>
      )}
    </section>
  )
}

// ---- Everything that happened ----------------------------------------------------------------

const DOT: Record<BuildEvent['level'], string> = { info: 'bg-ink-3', good: 'bg-up', warn: 'bg-ink', bad: 'bg-down' }
const LEVEL: Record<BuildEvent['level'], string> = { info: '', good: 'Good: ', warn: 'Warning: ', bad: 'Problem: ' }

const LINES = 6
function Feed({ events, error }: { events: BuildEvent[]; error?: string }) {
  const [all, setAll] = useState(false)
  const newest = [...events].sort((a, b) => b.id - a.id)
  return (
    <section>
      <SectionHead title="Everything that happened">{newest.length === 0 ? error ?? 'Build news shows up here as it happens.' : undefined}</SectionHead>
      <ol className="space-y-3.5">
        {newest.slice(0, all ? 40 : LINES).map((e) => (
          <li key={e.id} className="flex gap-3">
            <span aria-hidden className={cx('mt-2.5 size-1.5 shrink-0 rounded-full', DOT[e.level])} />
            <p className="num min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]"><span className="sr-only">{LEVEL[e.level]}</span>{e.message} <Ago ts={e.ts} className="whitespace-nowrap text-[13px] text-ink-3" /></p>
          </li>
        ))}
      </ol>
      {newest.length > LINES && <Button className="mt-5" onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show earlier'}</Button>}
    </section>
  )
}
