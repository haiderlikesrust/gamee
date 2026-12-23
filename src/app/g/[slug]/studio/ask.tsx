'use client'

import { useId, useState } from 'react'
import { doing } from '@/components/game/build-steps'
import { NumberField, TextButton, TextField } from '@/components/rules/fields'
import { ruleLine } from '@/components/rules/chapters'
import { Button, Spinner, useToast } from '@/components/ui'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { api, ApiFailure, errorText, usd, wholeCents } from '@/lib/client'
import type { GameDetail } from '@/lib/types'

/** The least the server takes. A smaller sum does not pay for a single change. */
const LEAST = 0.5

/** A change in the creator's own words, paid from what the game has earned. */
export function Ask({ game, text, onText, onSent }: { game: GameDetail; text: string; onText: (v: string) => void; onSent: () => void }) {
  const toast = useToast()
  const { signIn } = useWallet()
  const id = useId()
  const ready = wholeCents(game.budget.availableUsd)
  /** Money is never filled in for the creator, so this starts empty. */
  const [spend, setSpend] = useState(NaN)
  const [checked, setChecked] = useState(false)
  /** open: something in the text cannot be built, unless the creator means something else by it. */
  const [said, setSaid] = useState<{ text: string; open?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const enough = ready >= LEAST
  const waits = game.economy.rules.filter((r) => r.on && game.waitingRules.includes(r.id))
  const short = text.trim().length < 8 ? 'Say what should change, in a sentence or two.' : undefined
  const wrong = spend >= LEAST && spend <= ready ? undefined : `Between ${usd(LEAST)} and ${usd(ready)}.`

  const send = async (meant = false) => {
    setChecked(true)
    setSaid(null)
    if (short || wrong) return
    setBusy(true)
    try {
      await signIn()
      await api(`/api/games/${game.mint}/requests`, { body: { instructions: text.trim(), budgetUsd: spend, ...(meant && { meant }) } })
      onText('')
      setChecked(false)
      toast('The AI has your request. Players get the result once it passed its tests.', 'good')
      onSent()
    } catch (e) {
      if (!(e instanceof WalletCancelled)) setSaid({ text: errorText(e), open: e instanceof ApiFailure && e.code === 'open_line' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby={id} className="rounded-card bg-surface p-5 sm:p-7">
      <h2 id={id} className="text-2xl">Ask the AI</h2>
      <p className="mt-2 flex gap-2.5 text-[15px] text-ink-2" aria-live="polite">{game.activeJob?.status === 'running' && <Spinner className="mt-1 shrink-0" />}<span>{doing(game)}</span></p>
      <form className="mt-5 space-y-5" onSubmit={(e) => { e.preventDefault(); void send() }}>
        <TextField label="What should change?" rows={4} max={2000} value={text} onChange={(v) => { setSaid(null); onText(v) }} placeholder="Make the second boss slower, but let it throw rocks." error={short} checked={checked} hint="One change at a time works best." />
        {enough ? (
          <NumberField label="Spend at most" before="$" decimals value={spend} onChange={setSpend} error={wrong} checked={checked} hint={`Your game has ${usd(ready)} ready. What is left over stays there.`} />
        ) : <p className="num text-[15px] text-ink-2">A change needs at least {usd(LEAST)}, and your game has {usd(ready)} ready. Trading fees fill this up.</p>}
        {said && <p role="alert" className="text-[15px] font-medium text-down">{said.text}</p>}
        {said?.open && <Button size="sm" className="-mt-2 h-11!" disabled={busy} onClick={() => void send(true)}>I did not mean it that way</Button>}
        <Button type="submit" tone="ink" size="lg" className="w-full" busy={busy} disabled={!enough || !!game.activeJob}>Ask for this change</Button>
        {enough && game.activeJob && <p className="mt-2! text-center text-[13px] text-ink-3">You can ask again when that is done. What you write here stays.</p>}
      </form>
      {waits.length > 0 && (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="font-sans! text-[15px]! tracking-normal!">{waits.length === 1 ? 'One rule waits' : `${waits.length} rules wait`} for the AI</h3>
          <ul className="num mt-2 space-y-1.5 text-[15px] text-ink-2">{waits.slice(0, 3).map((r) => <li key={r.id}>{ruleLine(r, { symbol: game.symbol, economy: game.economy, moments: game.moments })}</li>)}</ul>
          <p className="mt-2 text-[15px] text-ink-2">{waits.length === 1 ? 'It comes with the next build step by itself.' : 'They come with the next build step by themselves.'}</p>
          {enough && !game.activeJob && <TextButton onClick={() => onText(`Build the rules that still wait, exactly as they are written in the rulebook.`)}>Ask for {waits.length === 1 ? 'it' : 'them'} now</TextButton>}
        </div>
      )}
    </section>
  )
}
