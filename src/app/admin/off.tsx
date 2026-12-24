'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button, Field, useToast } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { ago, api, errorText } from '@/lib/client'
import type { OffGame } from '@/lib/server/off'

/** Takes a single game off the site. The same as npm run off. */
export function OffSection({ games }: { games: OffGame[] }) {
  const toast = useToast(), router = useRouter(), { signMessage } = useWallet()
  const [game, setGame] = useState(''), [why, setWhy] = useState(''), [sending, setSending] = useState<string | null>(null)
  const [refreshing, start] = useTransition()

  const turn = async (which: string, on: boolean) => {
    setSending(which)
    try {
      const { sign } = await api<{ sign?: { message: string; nonce: string } }>('/api/admin/games', { body: { game: which, on, ...(!on && { why }) } })
      if (sign) await api('/api/admin/games', { body: { game: which, on, nonce: sign.nonce, signature: await signMessage(sign.message) } })
      toast(on ? 'It is back on the site.' : 'It is off the site.', 'good')
      if (!on) { setGame(''); setWhy('') }
      start(() => router.refresh())
    } catch (e) {
      toast(errorText(e), 'bad')
    } finally {
      setSending(null)
    }
  }
  const busy = (key: string) => sending === key || (refreshing && sending === null)

  return (
    <section className="mt-10" aria-labelledby="off">
      <h2 id="off" className="text-2xl">Take a game off the site</h2>
      <p className="mt-2 max-w-[80ch] text-ink-2">For something illegal, a fraud or a stolen name. Its game, its pictures and its place in every list are gone at once, nobody can buy it here, and the AI stops working on it. The coin itself stays on Solana. Whoever holds it can still sell it on its page, and what players have won is still paid.</p>
      <form className="mt-4 grid gap-x-4 gap-y-5 rounded-card bg-surface p-6 lg:grid-cols-[1fr_1fr_auto] lg:items-start lg:px-8" onSubmit={(e) => { e.preventDefault(); void turn(game, false) }}>
        <Field label="Address of the coin">{(p) => <input {...p} value={game} onChange={(e) => setGame(e.target.value)} autoComplete="off" spellCheck={false} maxLength={200} required />}</Field>
        <Field label="Why" hint="Everybody who opens its page reads this.">{(p) => <input {...p} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} minLength={3} required />}</Field>
        <Button type="submit" tone="danger" busy={busy(game) && !!game} disabled={!game.trim() || why.trim().length < 3} className="lg:mt-7">Take it off</Button>
      </form>
      {games.length > 0 && (
        <ul className="mt-3 divide-y divide-line rounded-card bg-surface px-6 lg:px-8">
          {games.map((g) => (
            <li key={g.mint} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:gap-8">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold"><Link href={`/g/${g.mint}`}>{g.name}</Link> <span className="font-normal text-ink-2">${g.symbol}, off {ago(g.at)}</span></p>
                <p className="text-[15px] text-ink-2 wrap-anywhere">{g.why}</p>
              </div>
              <Button tone="quiet" busy={busy(g.mint)} className="shrink-0 self-start sm:self-center" aria-label={`Put ${g.name} back on the site`} onClick={() => void turn(g.mint, true)}>Put it back</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
