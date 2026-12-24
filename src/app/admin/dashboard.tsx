'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import type { AdminOverview } from '@/app/api/admin/overview/route'
import { CopyAddress } from '@/components/game/bits'
import { GoldTag, OWN_COIN } from '@/components/gold'
import { Button, cx, Pill, Stat } from '@/components/ui'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { ago, compact, errorText, gamePath, shortAddress, useApi, useConfig, usd } from '@/lib/client'
import type { FairView } from '@/lib/fair-wire'
import type { PlatformState } from '@/lib/server/platform'
import { MILESTONES } from '@/lib/types'
import { PluginSection, type PluginView } from './plugins'
import { BasesSection, type BaseLine } from './bases'
import { fairAlerts, FairSection } from './fair'
import { SafetySection, type SafetyView } from './safety'
import type { OffGame } from '@/lib/server/off'
import { OffSection } from './off'
import { StopSection, type StopView } from './stops'
import { TalkSection, type TalkView } from './talk'
import { Cell, Table } from './table'

export interface JobLine { id: string; mint: string; game: string; what: string; status: 'queued' | 'running' | 'failed'; error: string | null; budgetUsd: number; spentUsd: number; at: number }

/** Read on the server next to the page, because the overview does not carry them. */
export interface Outside {
  higgsfield: { connected: boolean; trouble: { ts: number; message: string } | null }
  /** Coins whose cover could not be painted. */
  covers: { coins: number; why: string } | null
  /** Only while coins are play money and the AI is real. */
  demoLimit: { usedUsd: number; limitUsd: number } | null
}
type FromServer = Outside & { jobs: JobLine[]; plugins: PluginView; platform: PlatformState; off: OffGame[]; talk: TalkView; stops: StopView; safety: SafetyView; bases: BaseLine[] }

/** Below this a couple of full builds would drain the account. */
const LOW_CREDIT_USD = 20

export function Dashboard({ server }: { server: FromServer | null }) {
  const { admin, ready, session, address, signIn } = useWallet()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { data, error: loadError, refresh } = useApi<AdminOverview>(admin ? '/api/admin/overview' : null, { every: 10_000 })

  // Rendered on the server, so it needs its own nudge.
  useEffect(() => {
    if (!admin) return
    router.refresh()
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh() }, 15_000)
    return () => clearInterval(t)
  }, [admin, router])

  if (!ready) return <Waiting />
  if (!admin) {
    const logIn = async () => {
      setBusy(true)
      setError(null)
      try {
        await signIn()
      } catch (e) {
        if (!(e instanceof WalletCancelled)) setError(errorText(e))
      } finally {
        setBusy(false)
      }
    }
    return (
      <div className="max-w-xl py-12">
        <h1 className="text-5xl tracking-[-0.025em]">Admins only</h1>
        <p className="mt-4 text-lg text-ink-2">
          {session ? 'This wallet is not on the admin list. Add its address to ADMIN_WALLETS and restart Ploot, or switch to a wallet that is.' : 'Log in with a wallet from the ADMIN_WALLETS setting.'}
        </p>
        {session && address && <p className="num mt-4 break-all rounded-control bg-sunken px-4 py-3 text-[15px]">{address}</p>}
        {!session && <Button tone="ink" busy={busy} className="mt-6" onClick={() => void logIn()}>Log in</Button>}
        {error && <p role="alert" className="mt-3 text-down">{error}</p>}
      </div>
    )
  }
  if (!data || !server) {
    return loadError
      ? <div className="py-12"><h1 className="text-4xl">The overview did not load</h1><p className="mt-3 text-ink-2">{loadError.message}</p><Button tone="ink" className="mt-5" onClick={() => void refresh()}>Try again</Button></div>
      : <Waiting />
  }
  return <Overview data={data} server={server} stale={!!loadError} />
}

function Waiting() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse space-y-6">
      <div className="h-14 w-56 rounded-2xl bg-sunken" />
      <div className="h-28 rounded-card bg-sunken" />
      <div className="h-72 rounded-card bg-sunken" />
    </div>
  )
}

function warnings(d: AdminOverview, { higgsfield, covers, demoLimit, plugins, platform, stops, safety, talk }: FromServer): { bad: boolean; title: string; text: string }[] {
  const out = [...safety.alerts]
  if (!d.worker.alive) out.push({ bad: true, title: 'The worker is not running', text: 'Prices, fee claims, builds, fixes and payouts are all paused. Start it with: npm run worker' })
  const stopped = stops.switches.filter((s) => s.since !== null)
  if (stopped.length) out.push({ bad: true, title: `Stopped by hand: ${stopped.map((s) => s.name.toLowerCase()).join(', ')}`, text: 'It stays like this until you press "Go on" below or type npm run go.' })
  if (d.openrouter.paused && !stopped.some((s) => s.id === 'building')) out.push({ bad: true, title: 'AI building is paused', text: d.openrouter.paused })
  if (d.openrouter.error) out.push({ bad: true, title: 'The credit check failed', text: d.openrouter.error })
  const left = d.openrouter.remainingUsd
  if (left !== null && left < LOW_CREDIT_USD) out.push({ bad: true, title: `Only ${usd(left)} of OpenRouter credit left`, text: 'Builds stop at zero. Top up at openrouter.ai/credits.' })
  if (higgsfield.connected && higgsfield.trouble) out.push({ bad: true, title: 'Higgsfield is not making pictures', text: `${higgsfield.trouble.message} OpenRouter makes them instead. Last seen ${ago(higgsfield.trouble.ts)}.` })
  if (covers) out.push({ bad: true, title: `${covers.coins} ${covers.coins === 1 ? 'cover' : 'covers'} could not be painted`, text: `${/[.!?]$/.test(covers.why) ? covers.why : `${covers.why}.`} Those coins show a picture of their own game. The worker tries a few times, and again after a restart if fewer than two were paid for.` })
  if (demoLimit && !d.openrouter.paused && demoLimit.usedUsd >= demoLimit.limitUsd * 0.8) out.push({ bad: true, title: `${usd(demoLimit.usedUsd)} of the ${usd(demoLimit.limitUsd)} demo limit is used`, text: 'Coins are play money here but the AI is real. Building stops at the limit. DEMO_AI_LIMIT_USD sets it.' })
  const owed = plugins.attention.filter((o) => o.status === 'refund_due' && o.mode !== 'demo').length
  if (owed) out.push({ bad: true, title: `${owed} ${owed === 1 ? 'player' : 'players'} paid for a pack that never opened`, text: 'The orders are listed below, with the memo Collector Crypt needs to find the money.' })
  if (talk.reports.length) out.push({ bad: false, title: `${talk.reports.length + talk.more} ${talk.reports.length + talk.more === 1 ? 'line' : 'lines'} from the chat ${talk.reports.length + talk.more === 1 ? 'was' : 'were'} reported`, text: 'The list is below, under “Reported lines”. Throw one away when you have read it.' })
  if (platform.is === 'broken') out.push({ bad: true, title: 'PLATFORM_MINT does not work, so no coin is pinned', text: platform.why })
  if (platform.is === 'works' && !platform.ours) out.push({ bad: true, title: `Is ${platform.name} really your coin?`, text: `It is pinned everywhere as the coin of this site, but the wallet that launched it, ${shortAddress(platform.launchedBy)}, is not in ADMIN_WALLETS.` })
  if (!d.modes.payouts) out.push({ bad: false, title: 'Payouts are switched off', text: `Contests, events, coin rules and buybacks wait until PAYOUTS_ENABLED is true.${d.totals.pendingRewards ? ` ${d.totals.pendingRewards} ${d.totals.pendingRewards === 1 ? 'payment is' : 'payments are'} waiting.` : ''}` })
  return out
}

function Overview({ data: d, server, stale }: { data: AdminOverview; server: FromServer; stale: boolean }) {
  const { data: config } = useConfig()
  const starter = config?.starterBudgetUsd ?? 0
  const margin = (earned: number, spent: number, games = 1) => earned - spent - starter * games
  const t = d.totals
  const { jobs, higgsfield, demoLimit, plugins, platform } = server
  const fair = useApi<FairView>('/api/admin/fair', { every: 15_000 })
  const alerts = [...fairAlerts(fair.data), ...warnings(d, server)]
  const active = jobs.filter((j) => j.status !== 'failed')
  const failed = jobs.filter((j) => j.status === 'failed')

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <h1 className="text-5xl tracking-[-0.025em]">Admin</h1>
        <div className="flex flex-wrap gap-2">
          <Pill tone={d.worker.alive ? 'up' : 'down'}>{d.worker.alive ? `Worker running${d.worker.startedAt ? ` since ${new Date(d.worker.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}` : 'Worker stopped'}</Pill>
          <Pill>{d.modes.chain === 'demo' ? 'Demo chain' : d.modes.chain}</Pill>
          <Pill>{d.modes.ai === 'demo' ? 'Demo builder' : 'OpenRouter'}</Pill>
          <Pill>{!higgsfield.connected ? 'No Higgsfield key' : higgsfield.trouble ? 'Higgsfield failing' : 'Higgsfield connected'}</Pill>
          {stale && <Pill tone="down">Not updating, retrying</Pill>}
        </div>
      </div>

      {alerts.length > 0 && (
        <ul className="mt-6 space-y-2">
          {alerts.map((a) => (
            <li key={a.title} className={cx('rounded-[20px] px-5 py-3.5', a.bad ? 'bg-down-soft' : 'bg-sunken')}>
              <p className={cx('font-semibold', a.bad && 'text-down')}>{a.title}</p>
              <p className="text-[15px]">{a.text}</p>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-7 rounded-card bg-surface p-6 sm:grid-cols-3 lg:grid-cols-6 lg:p-8">
        <Stat label="OpenRouter credit" value={d.openrouter.remainingUsd === null ? (d.modes.ai === 'demo' ? 'Not used' : d.openrouter.error ? 'Unknown' : 'No limit set') : usd(d.openrouter.remainingUsd)} />
        <Stat label="Expenses received" value={usd(Math.max(0, t.earnedUsd - starter * t.games))} hint="After card fees" />
        <Stat label="AI spend" value={usd(t.spentUsd)} hint={demoLimit ? `${usd(demoLimit.usedUsd)} of the ${usd(demoLimit.limitUsd)} limit` : undefined} />
        <Stat label="Margin" value={<Money value={margin(t.earnedUsd, t.spentUsd, t.games)} />} />
        <Stat label="Traded, all games" value={usd(t.volumeUsd)} />
        <Stat label="Players, 24 h" value={compact(t.players24h)} />
      </div>
      {config && <p className="mt-3 text-sm text-ink-3">{config.opsWallet ? <>Expenses go to <span className="num break-all">{config.opsWallet}</span>. </> : 'No OPS_WALLET is set, so demo mode uses a stand-in address. '}Margin is fees received minus AI spend. The {usd(starter)} starter each game gets is not counted as income.</p>}

      <OwnCoin state={platform} />

      <FairSection state={fair} />

      <Table title="Games" empty={d.games.length === 0 ? 'No live games yet.' : null} label="Live games"
        head={['Game', 'Market cap', 'Traded', 'Received', 'AI spend', 'Margin', 'Left to spend', 'Open bugs', 'Working on']}>
        {d.games.map((g) => (
          <tr key={g.id}>
            <Cell left><Link href={gamePath(g.mint)} className="inline-flex min-h-10 items-center font-semibold underline-offset-4 hover:underline">{g.name}<span className="ml-2 font-normal text-ink-3">${g.symbol}</span></Link></Cell>
            <Cell>{usd(g.marketCapUsd)}</Cell>
            <Cell>{usd(g.volumeUsd)}</Cell>
            <Cell>{usd(Math.max(0, g.earnedUsd - starter))}</Cell>
            <Cell>{usd(g.spentUsd)}</Cell>
            <Cell><Money value={margin(g.earnedUsd, g.spentUsd)} /></Cell>
            <Cell>{usd(Math.max(0, g.availableUsd))}</Cell>
            <Cell>{g.openBugs || <span className="text-ink-3">0</span>}</Cell>
            <Cell text>{g.versionN === null ? <span className="font-medium text-down">Not published</span> : g.job ? `${MILESTONES.find((m) => m.id === g.job?.milestone)?.name ?? (g.job.kind === 'autofix' ? 'Bug fix' : 'Change request')}, ${g.job.status}` : <span className="text-ink-3">Nothing</span>}</Cell>
          </tr>
        ))}
      </Table>

      <StopSection view={server.stops} />
      <OffSection games={server.off} />
      <TalkSection view={server.talk} />

      <SafetySection view={server.safety} />
      <BasesSection bases={server.bases} />

      <PluginSection view={plugins} />

      <Table title="Running and queued" empty={active.length === 0 ? 'Nothing is being built right now.' : null} label="Active jobs" head={['Game', 'Job', 'State', 'Spent', 'Budget', 'Since']}>
        {active.map((j) => (
          <tr key={j.id}>
            <Cell left><GameLink job={j} /></Cell>
            <Cell text>{j.what}</Cell>
            <Cell text>{j.status === 'running' ? 'Running' : 'Queued'}</Cell>
            <Cell>{usd(j.spentUsd)}</Cell>
            <Cell>{usd(j.budgetUsd)}</Cell>
            <Cell>{ago(j.at)}</Cell>
          </tr>
        ))}
      </Table>

      <Table title="Failed" empty={failed.length === 0 ? 'No failed jobs.' : null} label="Failed jobs" head={['Game', 'Job', 'Spent', 'When', 'Why']}>
        {failed.map((j) => (
          <tr key={j.id}>
            <Cell left><GameLink job={j} /></Cell>
            <Cell text>{j.what}</Cell>
            <Cell>{usd(j.spentUsd)}</Cell>
            <Cell>{ago(j.at)}</Cell>
            <td className="min-w-72 max-w-md py-2.5 pl-6 text-left align-middle text-[15px] text-ink-2">{j.error ?? 'No reason was recorded.'}</td>
          </tr>
        ))}
      </Table>
    </>
  )
}

/** What the setting names and whether it works. Read only, so nobody who gets into this page can point everybody at another coin. */
function OwnCoin({ state: s }: { state: PlatformState }) {
  return (
    <section className="mt-10" aria-labelledby="own-coin">
      <h2 id="own-coin" className="text-2xl">{OWN_COIN}</h2>
      <div className="mt-3 rounded-card bg-surface p-6 lg:p-8">
        {s.is === 'works' ? (
          <>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Link href={gamePath(s.mint)} className="inline-flex min-h-10 items-center text-lg font-semibold underline-offset-4 hover:underline">{s.name}<span className="ml-2 font-normal text-ink-3">${s.symbol}</span></Link>
              <CopyAddress value={s.mint} label="Coin address" />
              <GoldTag />
            </div>
            <p className="mt-2 text-[15px] text-ink-2">It comes first in every list and has the gold look. {s.ours ? 'It was launched by a wallet from ADMIN_WALLETS.' : `It was launched by ${shortAddress(s.launchedBy)}, which is not in ADMIN_WALLETS.`}</p>
          </>
        ) : s.is === 'broken' ? (
          <>
            <p className="num font-medium wrap-anywhere">{s.mint.slice(0, 120)}</p>
            <p className="mt-2 text-[15px] text-down">{s.why}</p>
          </>
        ) : <p className="text-[15px] text-ink-2">None is set, so no coin is pinned. Launch it here like any other coin, with a wallet from ADMIN_WALLETS.</p>}
        <p className="mt-3 text-[13px] text-ink-3">Only the server setting PLATFORM_MINT decides this, after a restart. It cannot be changed on this page.</p>
      </div>
    </section>
  )
}

const Money = ({ value }: { value: number }) => {
  // A fraction of a cent is rounding, not a loss.
  const v = Math.abs(value) < 0.005 ? 0 : value
  return <span className={v < 0 ? 'text-down' : undefined}>{usd(v)}</span>
}

const GameLink = ({ job }: { job: JobLine }) => <Link href={gamePath(job.mint)} className="inline-flex min-h-10 items-center font-semibold underline-offset-4 hover:underline">{job.game}</Link>
