'use client'

import { useEffect, useState } from 'react'
import { money } from '@/components/direct/words'
import { Ago, together } from '@/components/game/bits'
import { Button, cx, Tabs, useToast } from '@/components/ui'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { api, errorText, useApi } from '@/lib/client'
import type { DiaryEntry, DiaryView } from '@/lib/plan-view'
import { useStudio } from './frame'

const WHO: Record<DiaryEntry['who'], string> = { ai: 'AI', creator: 'You', helper: 'Helper', site: 'Site' }
type Of = 'all' | 'ai' | 'creator'

/** Everything that happened to the game and what it cost, newest first. */
export function Diary() {
  const { game } = useStudio(), toast = useToast(), { signIn } = useWallet(), url = `/api/games/${game.mint}/diary`
  const read = useApi<DiaryView>(url, { every: 15_000 })
  const [first, setFirst] = useState<DiaryView | null>(null), [older, setOlder] = useState<{ lines: DiaryEntry[]; more: number | null } | null>(null)
  const [of, setOf] = useState<Of>('all'), [busy, setBusy] = useState(false)
  useEffect(() => { if (read.data) setFirst(read.data) }, [read.data])
  if (!first) return <div role="status" aria-label="Loading the diary" className="rounded-card bg-surface p-6 sm:p-8">{read.error ? <><p className="text-down">The diary did not load. {read.error.message}</p><Button className="mt-4" onClick={() => void read.refresh()}>Try again</Button></> : <div className="h-64 animate-pulse rounded-[20px] bg-sunken" />}</div>

  const act = async (what: () => Promise<void>) => { setBusy(true); try { await what() } catch (e) { if (!(e instanceof WalletCancelled)) toast(errorText(e), 'bad'); void read.refresh() } finally { setBusy(false) } }
  const undo = (id: number) => act(async () => { await signIn(); setFirst(await api<DiaryView>(url, { body: { undo: id } })); setOlder(null); toast('Taken back.', 'good') })
  const more = older ? older.more : first.more
  const load = () => act(async () => { const r = await api<DiaryView>(`${url}?before=${more}`); setOlder({ lines: [...(older?.lines ?? []), ...r.lines], more: r.more }) })
  // New lines push the first page on, so one of them can be in both.
  const seen = new Set<string>(), all = [...first.lines, ...(older?.lines ?? [])].filter((l) => !seen.has(l.key) && !!seen.add(l.key)), lines = all.filter((l) => of === 'all' || l.who === of)
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 px-1 pb-5 sm:px-2">
        <p className="num text-ink-2"><b className="font-display text-3xl font-semibold text-ink">{money(first.week)}</b> spent in the last 7 days, {money(first.all)} since the start.</p>
        <div className="max-sm:w-full"><Tabs label="Whose lines" value={of} onChange={setOf} options={[{ id: 'all', label: 'All' }, { id: 'ai', label: 'The AI' }, { id: 'creator', label: 'You' }]} /></div>
      </div>
      <ol className="divide-y divide-line overflow-hidden rounded-card bg-surface">
        {lines.map((l, i) => (
          <li key={l.key} className="num flex flex-wrap items-baseline gap-x-5 gap-y-2 px-5 py-4 sm:px-8">
            <span className={cx('w-11 shrink-0 text-[15px] font-semibold', l.who === 'creator' ? 'text-ink' : 'text-ink-3')}>{WHO[l.who]}</span>
            <p className="min-w-0 flex-1 basis-40 whitespace-pre-line [overflow-wrap:anywhere]">{l.what}{l.version !== undefined && <span className="text-ink-2"> Version {l.version}.</span>}{!together({ ts: l.at }, lines[i - 1] && { ts: lines[i - 1]!.at }) && <Ago ts={l.at} className="block text-[13px] text-ink-3" />}</p>
            {l.cost !== undefined && l.cost > 0 && <span className="shrink-0 font-semibold">{money(l.cost)}</span>}
            {l.undo !== undefined && <Button size="sm" className="h-11! max-sm:ml-16" busy={busy} onClick={() => void undo(l.undo!)}>Take it back</Button>}
          </li>
        ))}
        {!lines.length && <li className="px-5 py-8 text-ink-2 sm:px-8">{of === 'creator' ? 'You have not changed anything yet. The AI builds by itself.' : 'Nothing has happened yet.'}</li>}
      </ol>
      {more !== null && <Button className="mt-5" busy={busy} onClick={() => void load()}>Show earlier</Button>}
    </>
  )
}
