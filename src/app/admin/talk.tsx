'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { CopyAddress } from '@/components/game/bits'
import { Button, cx, useToast } from '@/components/ui'
import { REPORT_DAYS, type ReportView } from '@/lib/chat-wire'
import { ago, api, errorText, gamePath } from '@/lib/client'

// Lines from the chat of a lobby that somebody has reported, with what was said around them. Nothing else of the chat is kept.

export interface TalkView { reports: ReportView[]; more: number }

export function TalkSection({ view }: { view: TalkView }) {
  const toast = useToast(), router = useRouter()
  const [sending, setSending] = useState<string | null>(null)
  const [refreshing, start] = useTransition()
  const drop = async (id: string) => {
    setSending(id)
    try { await api('/api/admin/chat', { body: { id } }); start(() => router.refresh()) } catch (e) { toast(errorText(e), 'bad') } finally { setSending(null) }
  }
  return (
    <section className="mt-10" aria-labelledby="talk">
      <h2 id="talk" className="text-2xl">Reported lines</h2>
      {view.reports.length === 0 ? <p className="mt-2 text-ink-2">Nobody has reported anything from the chat.</p> : (
        <ul className="mt-3 space-y-3">
          {view.reports.map((r) => (
            <li key={r.id} className="rounded-card bg-surface p-6 lg:p-8">
              <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
                <p className="text-[15px] text-ink-2">
                  {r.mint ? <Link href={gamePath(r.mint)} className="font-semibold text-ink underline-offset-4 hover:underline">{r.game}</Link> : <span className="font-semibold text-ink">{r.game}</span>}, {r.open ? 'public lobby' : 'private lobby'}, {ago(r.at)}
                </p>
                <Button size="sm" busy={sending === r.id || (refreshing && sending === null)} onClick={() => void drop(r.id)}>Throw away</Button>
              </div>
              <ol className="mt-3 space-y-1 text-[15px]">
                {r.lines.map((l) => (
                  <li key={l.n} className={cx('[overflow-wrap:anywhere]', l.n === r.n ? 'rounded-xl bg-down-soft px-3 py-1.5' : 'px-3 text-ink-2')}>
                    <span className="font-semibold">{l.name}{l.to === 'side' && ', to the own side'}:</span> {l.text}
                  </li>
                ))}
              </ol>
              <div className="mt-3 flex flex-wrap items-center gap-x-3 px-3 text-[15px] text-ink-2">
                {r.wallet ? <><span>Said by</span><CopyAddress value={r.wallet} label="Wallet" />{r.times > 1 && <span>{r.times} reports about this wallet.</span>}</> : <span>Said by somebody who was not signed in.</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 max-w-[80ch] text-sm text-ink-3">{view.more > 0 && `${view.more} older ones are not shown. `}A report is thrown away after {REPORT_DAYS} days. Nothing else of the chat is written down. To switch the chat off for the whole site, press Stop next to “Chat” above.</p>
    </section>
  )
}
