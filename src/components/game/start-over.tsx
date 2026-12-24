'use client'

import { useState } from 'react'
import { Button, Sheet } from '@/components/ui'
import { errorText } from '@/lib/client'

/**
 * Asks before the saved progress of a game is deleted. It belongs to our page and not to the game, so it also works when a
 * game breaks over what it has saved.
 */
export function StartOver({ open, onClose, name, wallet, go }: { open: boolean; onClose: () => void; name: string; wallet: string | null; go: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string | null>(null)
  const yes = async () => {
    setBusy(true)
    setWrong(null)
    try { await go(); onClose() } catch (e) { setWrong(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Sheet open={open} onClose={() => { setWrong(null); onClose() }} title="Start over?" calm>
      <p>{name} forgets how far you got and what you built, {wallet ? 'on every device where you use this wallet' : 'in this browser'}. Nobody can bring it back.</p>
      <p className="mt-3 text-ink-2">Your coins, items, badges and scores stay.</p>
      {wrong && <p role="alert" className="mt-4 rounded-2xl bg-down-soft px-5 py-3 text-[15px] text-down">{wrong}</p>}
      <div className="mt-6 flex flex-wrap gap-2.5">
        <Button tone="ink" busy={busy} onClick={() => void yes()}>Delete and start over</Button>
        <Button tone="quiet" onClick={onClose}>Keep it</Button>
      </div>
    </Sheet>
  )
}
