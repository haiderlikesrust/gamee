'use client'

import { useState, type ReactNode } from 'react'
import { Button, Card, cx, Meter, Spinner } from '@/components/ui'
import { usd } from '@/lib/client'
import { TEMPLATES, type BuildEvent, type GameDetail, type MilestoneView, type PublicConfig, type VersionView } from '@/lib/types'
import { Ago } from './bits'
import { CheckIcon } from './icons'

/** Who makes what, in one line. */
export function madeBy(g: GameDetail, config?: PublicConfig): string {
  const coder = g.builder === 'claude' ? 'Claude' : 'ChatGPT'
  const line = `Code by ${coder}${g.higgsfield ? ', art by Higgsfield' : ''}. Started from the ${TEMPLATES[g.template].name.toLowerCase()} base.`
  return config?.aiMode === 'demo' ? `${line} In this demo a script stands in for the AI.` : line
}

/** The first build runs on the starter credit, however small it is by then. */
const STARTER_MIN = 0.1

type Step = MilestoneView & {
  /** Dollars in fees it still needs. */
  toGo: number
  /** 0 to 1, how much of its price is there. */
  paid: number
  /** A try failed and the next one has not started. */
  retry: boolean
}

/**
 * The milestones with the fees each one still needs. Same rule as the scheduler:
 * enough earned in total, and enough left after fixes and creator requests.
 */
function plan(g: GameDetail): Step[] {
  const { earnedUsd, availableUsd } = g.budget
  let total = 0
  return g.milestones.map((m) => {
    total += m.costUsd
    const first = m.id === 'playable'
    const toGo = Math.max(0, first ? STARTER_MIN - availableUsd : Math.max(total - earnedUsd, m.id === 'upkeep' ? 0 : m.costUsd - availableUsd))
    const retry = m.state === 'queued' && m.spentUsd > 0 && g.activeJob?.milestone !== m.id
    return { ...m, state: first && m.state === 'locked' && toGo === 0 ? 'queued' : m.state, toGo, paid: 1 - toGo / (first ? STARTER_MIN : m.costUsd), retry }
  })
}

/** Something is being built or is about to be. */
export const isBuilding = (g: GameDetail) => g.activeJob !== null || plan(g).some((m) => m.state === 'queued' && m.toGo === 0)

function Node({ state, current }: { state: Step['state']; current: boolean }) {
  if (state === 'done') return <span className="grid size-7 place-items-center rounded-full bg-ink text-bg"><CheckIcon className="size-4" /></span>
  if (state === 'building') return <span className="grid size-7 place-items-center rounded-full bg-surface text-ink ring-2 ring-inset ring-line"><Spinner className="size-7" /></span>
  if (state === 'failed') return <span className="grid size-7 place-items-center rounded-full bg-down-soft font-display text-sm font-semibold text-down">!</span>
  return <span className={cx('size-7 rounded-full bg-surface ring-2 ring-inset', current ? 'ring-ink' : 'ring-line')} />
}

function stateText(m: Step): string {
  const spent = m.spentUsd > 0 ? usd(m.spentUsd) : null
  if (m.id === 'upkeep' && m.state === 'done') return spent ? `Funded, ${spent} spent` : 'Funded'
  switch (m.state) {
    case 'done': return spent ? `Done for ${spent}` : 'Done'
    case 'building': return spent ? `Building now, ${spent} spent` : 'Building now'
    case 'queued': return m.retry ? 'Will be tried again' : 'Next in line'
    case 'failed': return 'Did not work out'
    case 'locked': return `Unlocks with ${usd(m.costUsd)}`
  }
}

function Milestone({ m, current, last }: { m: Step; current: boolean; last: boolean }) {
  const open = current || m.state === 'building' || m.state === 'queued' || m.state === 'failed'
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0" aria-current={current ? 'step' : undefined}>
      {!last && <span aria-hidden className={cx('absolute bottom-0 left-[13px] top-7 w-0.5', m.state === 'done' ? 'bg-ink' : 'bg-line')} />}
      <Node state={m.state} current={current} />
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className={cx('text-lg', !open && m.state !== 'done' && 'text-ink-2')}>{m.name}</h3>
          <span className="num shrink-0 text-[13px] text-ink-2">{stateText(m)}</span>
        </div>
        {open && <p className="mt-1.5 max-w-[60ch] text-[15px] text-ink-2">{m.state === 'failed' ? 'This part is not in the game, and building goes on without it. The creator can still ask the AI for parts of it.' : m.goal}</p>}
        {current && m.toGo > 0 && (m.state === 'locked' || m.retry) && (
          <div className="mt-3.5 max-w-lg">
            <Meter value={m.paid} label={`${m.name} funding`} />
            <p className="num mt-1.5 text-[13px] text-ink-2">{usd(m.toGo)} more in trading fees {m.retry ? 'pays for another try' : 'to go'}</p>
          </div>
        )}
      </div>
    </li>
  )
}

/** The milestone the money goes to: the first one that can still be built. After its last try a milestone is "failed" for good. */
const upNext = (steps: Step[]) => steps.find((m) => m.state !== 'done' && m.state !== 'failed')

export function Timeline({ game }: { game: GameDetail }) {
  const steps = plan(game)
  const next = upNext(steps)
  return (
    <Card>
      <ol className="flex flex-col">
        {steps.map((m, i) => <Milestone key={m.id} m={m} current={m.id === next?.id} last={i === steps.length - 1} />)}
      </ol>
    </Card>
  )
}

const DOT: Record<BuildEvent['level'], string> = { info: 'bg-ink-3', good: 'bg-up', warn: 'bg-ink', bad: 'bg-down' }
const LEVEL: Record<BuildEvent['level'], string> = { info: '', good: 'Good: ', warn: 'Warning: ', bad: 'Problem: ' }

/** Out of AI credit, for example. The job itself stays in line, so only the feed knows. */
function pause(events: BuildEvent[]): string | null {
  const last = events.findLast((e) => e.type === 'ai_paused' || e.type === 'ai_resumed')
  return last?.type === 'ai_paused' ? last.message : null
}

const Strong = ({ children }: { children: ReactNode }) => <strong className="num font-semibold text-ink">{children}</strong>

/** What the AI is working on, or what it takes to start it. */
function doing(game: GameDetail, steps: Step[]): ReactNode {
  const job = game.activeJob
  if (job) {
    const running = job.status === 'running'
    if (job.kind === 'autofix') {
      const n = game.bugs.filter((b) => b.status === 'fixing').length
      return running ? <>The AI is fixing <Strong>{n > 1 ? `${n} bugs` : 'a bug'}</Strong>.</> : <><Strong>A bug fix</Strong> is next and starts in a moment.</>
    }
    if (job.kind === 'request') return running ? <>The AI is making <Strong>a change the creator asked for</Strong>.</> : <><Strong>A change the creator asked for</Strong> is next and starts in a moment.</>
    const name = steps.find((m) => m.id === job.milestone)?.name ?? 'The next milestone'
    return running ? <>The AI is working on <Strong>{name.toLowerCase()}</Strong>.</> : <><Strong>{name}</Strong> is paid for and starts in a moment.</>
  }
  const next = upNext(steps)
  if (game.versionN === null) return 'The first version is being published. Building starts right after.'
  if (!next) return steps.some((m) => m.state === 'failed') ? 'Nothing is left to build. Fees now pay for bug fixes and changes.' : 'Every milestone is built. Fees now pay for bug fixes and changes.'
  if (next.retry) {
    return next.toGo > 0 ? <><Strong>{next.name}</Strong> did not work out yet. <Strong>{usd(next.toGo)}</Strong> more in trading fees pays for another try.</>
      : <><Strong>{next.name}</Strong> did not work out yet. The last working version stays live, and the AI tries again in a few minutes.</>
  }
  if (next.id === 'upkeep') return <>Nothing is being built. The next <Strong>{usd(next.toGo)}</Strong> in trading fees goes to bug fixes and changes.</>
  if (next.toGo === 0) return <><Strong>{next.name}</Strong> is paid for and starts soon.</>
  return <>Nothing is being built. <Strong>{usd(next.toGo)}</Strong> more in trading fees starts {next.name.toLowerCase()}.</>
}

export function LiveFeed({ game, events, error }: { game: GameDetail; events: BuildEvent[]; error?: string }) {
  const [all, setAll] = useState(false)
  const paused = pause(events)
  const newest = [...events].sort((a, b) => b.id - a.id)
  const list = newest.slice(0, all ? 40 : 6)

  return (
    <Card>
      <h3 className="text-xl">Right now</h3>
      <div className="mt-2 flex items-start gap-2.5 text-[15px]" aria-live="polite">
        {!paused && game.activeJob?.status === 'running' && <Spinner className="mt-1 shrink-0" />}
        <p className="text-ink-2">{paused ?? doing(game, plan(game))}</p>
      </div>
      {list.length > 0 ? (
        <ol className="mt-5 space-y-3.5">
          {list.map((e) => (
            <li key={e.id} className="flex gap-3">
              <span aria-hidden className={cx('mt-[9px] size-1.5 shrink-0 rounded-full', DOT[e.level])} />
              <p className="min-w-0 flex-1 text-[15px] leading-snug [overflow-wrap:anywhere]">
                <span className="sr-only">{LEVEL[e.level]}</span>{e.message} <Ago ts={e.ts} className="whitespace-nowrap text-[13px] text-ink-3" />
              </p>
            </li>
          ))}
        </ol>
      ) : <p className="mt-5 text-[15px] text-ink-3">{error ?? 'Build news shows up here as it happens.'}</p>}
      {newest.length > 6 && <Button size="sm" tone="ghost" className="-ml-3.5 mt-3 h-10!" onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show earlier'}</Button>}
    </Card>
  )
}

const VERSION_TEXT: Record<VersionView['status'], string> = { live: 'Live', archived: '', rejected: 'Not released', rolled_back: 'Rolled back' }

export function PatchNotes({ versions, liveN }: { versions: VersionView[]; liveN: number | null }) {
  const [all, setAll] = useState(false)
  const sorted = [...versions].sort((a, b) => b.n - a.n)
  const list = all ? sorted : sorted.slice(0, 3)
  return (
    <Card>
      <h3 className="text-xl">Patch notes</h3>
      {list.length === 0 && <p className="mt-2 text-[15px] text-ink-2">Every release gets a note here. The first one is being published.</p>}
      <ol className="mt-4 grid gap-x-10 gap-y-6 lg:grid-cols-3">
        {list.map((v) => (
          <li key={v.n}>
            <div className="flex items-baseline gap-2">
              <span className="num font-display text-[17px] font-semibold">Version {v.n}</span>
              {(v.n === liveN || v.status === 'rejected' || v.status === 'rolled_back') && (
                <span className={cx('text-[13px] font-semibold', v.n === liveN ? 'text-up' : 'text-down')}>{v.n === liveN ? 'Live' : VERSION_TEXT[v.status]}</span>
              )}
              <Ago ts={v.createdAt} className="text-[13px] text-ink-3" />
            </div>
            <p className="mt-1 whitespace-pre-line text-[15px] text-ink-2 [overflow-wrap:anywhere]">{v.notes}</p>
          </li>
        ))}
      </ol>
      {sorted.length > 3 && <Button size="sm" tone="ghost" className="-ml-3.5 mt-3 h-10!" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${sorted.length}`}</Button>}
    </Card>
  )
}
