'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'
import { Made } from '@/components/direct/live'
import { usePlan } from '@/components/direct/use-plan'
import { Button, ButtonLink, cx, Sheet, Spinner } from '@/components/ui'
import { errorText, useApi } from '@/lib/client'
import type { CompareView } from '@/lib/plan-view'
import type { GameDetail, VersionView } from '@/lib/types'
import { useStudio } from './frame'

const NOT: Partial<Record<VersionView['status'], string>> = { rejected: 'Did not pass our tests', rolled_back: 'Crashed for players and was taken down' }

/** Every version: play it, see what is different, put two next to each other, go back to one. */
export function Versions() {
  const { game, changed, base } = useStudio(), plan = usePlan(game.mint), back = plan.view?.back ?? null
  const [ticked, setTicked] = useState<number[]>([]), [both, setBoth] = useState(false), [to, setTo] = useState<number | null>(null)
  const list = [...game.versions].sort((a, b) => b.n - a.n), live = plan.view?.live
  // A version that came back is live before the page of the game has heard of it.
  useEffect(() => { if (live !== undefined && live !== game.versionN) changed() }, [live, game.versionN, changed])
  const tick = (n: number) => setTicked((x) => (x.includes(n) ? x.filter((y) => y !== n) : [...x.slice(-1), n]))
  const two = list.filter((v) => v.status !== 'rejected').length > 1, pair = [...ticked].sort((a, b) => a - b)
  return (
    <>
      <p className="max-w-[62ch] px-1 text-[17px] text-ink-2 sm:px-2">Play any of them, and nothing counts while you do.{two ? ' Tick two to see them side by side.' : ''}</p>
      {back !== null && <p role="status" className="mt-5 flex items-center gap-3 rounded-[20px] bg-surface px-5 py-4 sm:px-7"><Spinner className="shrink-0" />Version {back} is on its way back. Our test player plays it first.</p>}
      {!list.length && <p className="mt-6 rounded-card bg-surface px-6 py-8 text-ink-2">The first version is being published.</p>}
      <ol className="mt-6 grid gap-5 lg:grid-cols-2">
        {list.map((v) => <Version key={v.n} v={v} game={game} base={base} ticked={ticked.includes(v.n)} onTick={two ? () => tick(v.n) : undefined} onBack={() => setTo(v.n)} busy={back !== null} />)}
      </ol>
      {ticked.length > 0 && <div aria-hidden className="h-24" />}
      {ticked.length > 0 && (
        <div role="region" aria-label="Compare" className="fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="flex w-full max-w-xl items-center gap-4 rounded-[26px] bg-surface p-3 pl-6 shadow-float">
            <p className="num min-w-0 flex-1 font-semibold">{pair.length === 2 ? `Version ${pair[0]} and ${pair[1]}` : `Version ${pair[0]}. Tick one more.`}</p>
            <Button tone="ghost" onClick={() => setTicked([])}>Clear</Button><Button tone="ink" disabled={pair.length < 2} onClick={() => setBoth(true)}>Compare</Button>
          </div>
        </div>
      )}
      <Sheet open={both} onClose={() => setBoth(false)} title={`Version ${pair[0]} and ${pair[1]}`} wide>{pair.length === 2 && <Both game={game} base={base} a={pair[0]!} b={pair[1]!} />}</Sheet>
      <Sheet open={to !== null} onClose={() => setTo(null)} title={`Back to version ${to}`}>{to !== null && <Back game={game} n={to} plan={plan} onDone={() => setTo(null)} />}</Sheet>
    </>
  )
}

function Shot({ v, game, sizes }: { v: Pick<VersionView, 'n' | 'picture'>; game: GameDetail; sizes: string }) {
  return <div className="relative aspect-video overflow-hidden rounded-[20px] bg-sunken">{v.picture ? <Image src={v.picture} alt={`${game.name}, version ${v.n}`} fill sizes={sizes} className="object-cover" /> : <span className="absolute inset-0 grid place-items-center text-[15px] text-ink-3">No picture</span>}</div>
}

function Version({ v, game, base, ticked, onTick, onBack, busy }: { v: VersionView; game: GameDetail; base: string; ticked: boolean; onTick?: () => void; onBack: () => void; busy: boolean }) {
  const live = v.n === game.versionN, played = v.status !== 'rejected', [open, setOpen] = useState(false)
  return (
    <li id={`v${v.n}`} className={cx('flex scroll-mt-6 flex-col rounded-card bg-surface p-4 outline-2 outline-transparent target:outline-solid target:outline-ink sm:p-5', ticked && 'outline-solid outline-ink!')}>
      <div className="relative">
        <Shot v={v} game={game} sizes="(min-width: 1024px) 560px, 100vw" />
        {played && onTick && <label className="absolute right-3 top-3 flex h-11 cursor-pointer items-center gap-2.5 rounded-full bg-surface pl-3 pr-4 text-[15px] font-semibold shadow-float has-focus-visible:outline-[2.5px] has-focus-visible:outline-ink"><input type="checkbox" checked={ticked} onChange={onTick} className="size-5 accent-ink outline-none" aria-label={`Compare version ${v.n}`} />Compare</label>}
      </div>
      <div className="flex flex-1 flex-col px-1 pt-4">
        <h2 className="text-2xl">Version {v.n} {live && <span className="font-sans text-[15px] font-semibold tracking-normal text-up">is live</span>}{NOT[v.status] && <span className="font-sans text-[15px] font-semibold tracking-normal text-down">{NOT[v.status]}</span>}</h2>
        <p className="num mt-0.5 text-[15px] text-ink-2"><Made v={v} game={game} /></p>
        <p className="mt-2 line-clamp-4 whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{v.notes}</p>
        {open && <Changed mint={game.mint} n={v.n} />}
        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          {played && <ButtonLink href={`${base}/look/${v.n}`}>Play it</ButtonLink>}
          <Button tone="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>What is different</Button>
          {played && !live && v.status !== 'rolled_back' && <Button tone="ghost" disabled={busy} onClick={onBack}>Go back to it</Button>}
        </div>
      </div>
    </li>
  )
}

const Lines = ({ of, none }: { of: string[]; none: string }) => of.length ? <ul className="num list-disc space-y-1 pl-5 text-ink-2 marker:text-ink-3">{of.map((c) => <li key={c} className="[overflow-wrap:anywhere]">{c}</li>)}</ul> : <p className="text-ink-2">{none}</p>
const url = (mint: string, n: number, other?: number) => `/api/games/${mint}/versions/${n}${other ? `?with=${other}` : ''}`

/** Against the one before it. */
function Changed({ mint, n }: { mint: string; n: number }) {
  const { data, error } = useApi<CompareView>(url(mint, n))
  return <div className="mt-3 border-t border-line pt-3">{data ? (data.with === null ? <p className="text-ink-2">It is the first one.</p> : <><p className="num mb-1.5 text-[15px] font-semibold">Next to version {data.with}</p><Lines of={data.changed} none="Nothing we can measure is different." /></>) : <p role="status" className="text-ink-2">{error ? error.message : 'Comparing the two.'}</p>}</div>
}

function Both({ game, base, a, b }: { game: GameDetail; base: string; a: number; b: number }) {
  const { data, error } = useApi<CompareView>(url(game.mint, b, a)), of = (n: number) => game.versions.find((v) => v.n === n)
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4">{[a, b].map((n) => { const v = of(n); return v && (
        <div key={n}><Shot v={v} game={game} sizes="300px" /><p className="num mt-2 font-semibold">Version {n}{n === game.versionN ? ', live' : ''}</p><p className="num text-[13px] leading-snug text-ink-2"><Made v={v} game={game} /></p><ButtonLink href={`${base}/look/${n}`} size="sm" className="mt-3 h-11! w-full">Play it</ButtonLink></div>
      ) })}</div>
      <h3 className="mt-6 text-lg">What version {b} has</h3>
      <div className="mt-2">{data ? <Lines of={data.changed} none="Nothing we can measure is different." /> : <p role="status" className="text-ink-2">{error ? error.message : 'Comparing the two.'}</p>}</div>
    </>
  )
}

/** Says what is different and who loses something before it happens. */
function Back({ game, n, plan, onDone }: { game: GameDetail; n: number; plan: ReturnType<typeof usePlan>; onDone: () => void }) {
  const { data, error } = useApi<CompareView>(url(game.mint, n, game.versionN ?? undefined)), [wrong, setWrong] = useState<string | null>(null)
  const go = async () => { const r = await plan.send(null, { url: url(game.mint, n), body: {} }); if (r === true) onDone(); else if (r) setWrong(errorText(r)) }
  if (!data) return <p role="status" className="py-4 text-ink-2">{error ? error.message : 'Comparing the two.'}</p>
  if (data.refused) return <><p>{data.refused}</p><Button size="lg" className="mt-6 w-full" onClick={onDone}>Close</Button></>
  return (
    <div className="space-y-5">
      <p className="text-ink-2">It comes as a new version, once our test player has played it. That costs nothing. What the AI built after it is not in the game then, and you can put those steps back on your plan.</p>
      <div><p className="num mb-1.5 text-[15px] font-semibold">Next to the version players have now</p><Lines of={data.changed} none="Nothing we can measure is different." /></div>
      {data.saved > 0 && <p className="num rounded-[18px] bg-down-soft px-4 py-3 text-[15px] text-down">{data.saved === 1 ? 'One player has' : `${data.saved.toLocaleString('en-US')} players have`} saved progress in a newer version. This one may not be able to open it, and then they start over.</p>}
      {wrong && <p role="alert" className="font-medium text-down">{wrong}</p>}
      <Button tone="ink" size="lg" className="w-full" busy={plan.busy} onClick={() => void go()}>Go back to version {n}</Button>
    </div>
  )
}
