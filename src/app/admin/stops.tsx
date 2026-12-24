'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button, Pill, useToast } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { ago, api, errorText } from '@/lib/client'

/** One switch, with its sentences from stops.ts. */
export interface Switch { id: string; name: string; stops: string; goesOn: string; since: number | null; byPage: boolean }
export interface StopView { switches: Switch[]; never: string }

/** The owner's hand on the brake. The same as npm run stop, which also works when this page does not. */
export function StopSection({ view }: { view: StopView }) {
  const toast = useToast()
  const { signMessage } = useWallet()
  const router = useRouter()
  const [sending, setSending] = useState<string | null>(null)
  // The state comes from the server with the page, so the buttons wait until that is back.
  const [refreshing, start] = useTransition()
  const running = view.switches.filter((s) => s.since === null)

  const turn = async (key: string, what: string[], on: boolean) => {
    setSending(key)
    try {
      const { sign } = await api<{ sign?: { message: string; nonce: string } }>('/api/admin/stops', { body: { what, on } })
      // Being signed in is enough to stop. To go on, the wallet itself has to agree.
      if (sign) await api('/api/admin/stops', { body: { what, on, nonce: sign.nonce, signature: await signMessage(sign.message) } })
      toast(on ? 'On again.' : 'Stopped. It takes hold with the next thing the site wants to do.', 'good')
      start(() => router.refresh())
    } catch (e) {
      toast(errorText(e), 'bad')
    } finally {
      setSending(null)
    }
  }
  const busy = (key: string) => sending === key || (refreshing && sending === null)

  return (
    <section className="mt-10" aria-labelledby="stops">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="stops" className="text-2xl">Stop by hand</h2>
        {running.length > 1 && <Button tone="danger" busy={busy('all')} onClick={() => void turn('all', running.map((s) => s.id), false)}>Stop everything</Button>}
      </div>
      <ul className="mt-3 divide-y divide-line rounded-card bg-surface px-6 lg:px-8">
        {view.switches.map((s) => (
          <li key={s.id} className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center sm:gap-8">
            <div className="min-w-0 flex-1">
              <h3 className="flex min-h-7 flex-wrap items-center gap-3 text-lg">{s.name}{s.since !== null && <Pill tone="down">Stopped {ago(s.since)}</Pill>}</h3>
              <p className="mt-1 text-[15px]">{s.stops}</p>
              <p className="text-[15px] text-ink-2">{s.goesOn}</p>
              {!s.byPage && <p className="mt-1 text-[15px] text-ink-2">Stopped on the server, so it goes on only there: npm run go -- {s.id}</p>}
            </div>
            {s.byPage && <Button tone={s.since === null ? 'quiet' : 'ink'} busy={busy(s.id)} className="shrink-0 self-start sm:min-w-28 sm:self-center" aria-label={`${s.since === null ? 'Stop' : 'Go on with'} ${s.name.toLowerCase()}`} onClick={() => void turn(s.id, [s.id], s.since !== null)}>{s.since === null ? 'Stop' : 'Go on'}</Button>}
          </li>
        ))}
      </ul>
      <p className="mt-3 max-w-[80ch] text-sm text-ink-3">{view.never} If this page does not open, type npm run stop -- all on the server. docs/EMERGENCY.md has every step.</p>
    </section>
  )
}
