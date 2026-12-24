'use client'

import type { ReactNode } from 'react'
import { cx, Meter, Spinner } from '@/components/ui'
import { usd } from '@/lib/client'
import { startsLine, takesLine } from '@/lib/in-line'
import type { BuildEvent, GameDetail, MilestoneId, MilestoneView } from '@/lib/types'
import { TimeLeft } from './bits'
import { CheckIcon } from './icons'

// How far the build is, what it waits for and what the AI does right now.

/** What each part of the build adds, for somebody who plays. */
export const STEP_TEXT: Record<MilestoneId, string> = {
  playable: 'Its own theme, name and controls on top of the starting game.',
  core: 'The mechanics the creator asked for, with a clear way to win and lose.',
  world: 'Levels, props, light and textures that belong to this game.',
  economy: 'The shop, what items do, and what holders get.',
  depth: 'More levels and enemies, a finale, a reason to come back.',
  polish: 'Animation, camera, sound, menus, touch controls, speed.',
  upkeep: 'Kept for bug fixes and the changes the creator asks for.',
}


type Step = MilestoneView & {
  /** Dollars in fees it still needs. */
  toGo: number
  /** 0 to 1, how much of its price is there. */
  paid: number
  /** A try failed and the next one has not started. */
  retry: boolean
}

/** The milestones with the fees each one still needs, which the server has worked out with the rule of the scheduler. */
function plan(g: GameDetail): Step[] {
  return g.milestones.map((m) => {
    const toGo = m.missingUsd
    const retry = (m.state === 'queued' || m.state === 'locked') && m.spentUsd > 0 && m.id !== 'upkeep' && g.activeJob?.milestone !== m.id
    // The starter credit pays for the first build, so it can start before any fee has come in.
    return { ...m, state: m.id === 'playable' && m.state === 'locked' && toGo === 0 ? 'queued' : m.state, toGo, paid: 1 - toGo / Math.max(m.needsUsd, toGo, 0.01), retry }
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
    case 'out': return 'Left out by the creator'
    case 'look': return 'With the creator'
    case 'locked': return m.retry ? 'Waits for its next try' : `Unlocks with ${usd(m.costUsd)}`
  }
}

function StepRow({ m, current, last }: { m: Step; current: boolean; last: boolean }) {
  const open = current || m.state === 'building' || m.state === 'queued' || m.state === 'failed'
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0" aria-current={current ? 'step' : undefined}>
      {!last && <span aria-hidden className={cx('absolute bottom-0 left-[13px] top-7 w-0.5', m.state === 'done' ? 'bg-ink' : 'bg-line')} />}
      <Node state={m.state} current={current} />
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h3 className={cx('text-lg', !open && m.state !== 'done' && 'text-ink-2')}>{m.name}</h3>
          <span className="num shrink-0 text-[15px] text-ink-2">{stateText(m)}</span>
        </div>
        {open && <p className="mt-1.5 max-w-[60ch] text-[15px] text-ink-2">{m.state === 'failed' ? 'This part is not in the game, and building goes on without it. The creator can still ask the AI for parts of it.' : STEP_TEXT[m.id]}</p>}
        {current && m.toGo > 0 && (m.state === 'locked' || m.retry) && (
          <div className="mt-3.5 max-w-lg">
            <Meter value={m.paid} label={`${m.name} funding`} />
            <p className="num mt-1.5 text-[15px] text-ink-2">{usd(m.toGo)} more in trading fees {m.retry ? 'pays for another try' : 'to go'}</p>
          </div>
        )}
      </div>
    </li>
  )
}

/** The milestone the money goes to: the first one that can still be built. After its last try a milestone is "failed" for good. */
const upNext = (steps: Step[]) => steps.find((m) => m.state !== 'done' && m.state !== 'failed' && m.state !== 'out')

export function Steps({ game }: { game: GameDetail }) {
  const steps = plan(game)
  const next = upNext(steps)
  return (
    <ol className="flex flex-col">
      {steps.map((m, i) => <StepRow key={m.id} m={m} current={m.id === next?.id} last={i === steps.length - 1} />)}
    </ol>
  )
}

/** Out of AI credit, for example. The job itself stays in line, so only the feed knows. */
export function pause(events: BuildEvent[]): string | null {
  const last = events.findLast((e) => e.type === 'ai_paused' || e.type === 'ai_resumed')
  return last?.type === 'ai_paused' ? last.message : null
}

const Strong = ({ children }: { children: ReactNode }) => <strong className="num font-semibold text-ink">{children}</strong>

/** What the AI is working on, or what it takes to start it. */
export function doing(game: GameDetail): ReactNode {
  const job = game.activeJob
  const steps = plan(game)
  if (job) {
    const running = job.status === 'running'
    if (job.kind === 'autofix') {
      const n = game.bugs.filter((b) => b.status === 'fixing').length
      return running ? <>The AI is fixing <Strong>{n > 1 ? `${n} bugs` : 'a bug'}</Strong>.</> : <><Strong>A bug fix</Strong> {startsLine(job.line)}.</>
    }
    if (job.kind === 'request') return running ? <>The AI is making <Strong>a change the creator asked for</Strong>.{takesLine(job.line)}</> : <><Strong>A change the creator asked for</Strong> {startsLine(job.line)}.</>
    const name = steps.find((m) => m.id === job.milestone)?.name ?? 'The next milestone'
    const meanwhile = job.milestone === 'playable' && job.line?.ahead ? ' The game can be played all the time.' : ''
    return running ? <>The AI is working on <Strong>{name.toLowerCase()}</Strong>.{takesLine(job.line)}</> : <><Strong>{name}</Strong> is paid for and {startsLine(job.line)}.{meanwhile}</>
  }
  const next = upNext(steps)
  if (game.tryout) return <>The creator looks at <Strong>a new version</Strong> first. Without an answer players get it in <TimeLeft ts={game.tryout.live} />.</>
  if (game.versionN !== null && game.settings.build?.paused) return 'The creator has paused building. Bugs are still repaired.'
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
