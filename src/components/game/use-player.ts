'use client'

import { useCallback, useEffect } from 'react'
import { useToast } from '@/components/ui'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { api, ApiFailure, errorText, useApi } from '@/lib/client'
import type { PlayerState, Signable } from '@/lib/types'

export interface PlayerAccount { player: PlayerState; quoteBalance: string; coinBalance: string }

/** What the signed-in wallet holds and owns in this game. Null until somebody signs in. */
export function usePlayer(mint: string) {
  const { session } = useWallet()
  const { data, refresh } = useApi<PlayerAccount>(`/api/games/${mint}/player`, { every: 15_000 })
  useEffect(() => { void refresh() }, [session, refresh])
  // While somebody switches wallets, an answer for the previous one can still arrive.
  return { account: session !== null && data?.player.wallet === session ? data : null, refresh }
}

/** The wallet already sent it, so trying again from scratch could pay twice. */
export class SentButUnconfirmed extends Error {
  constructor(signature: string, why: string) {
    super(`Your wallet sent this, but Coinop could not confirm it yet. ${why} Look at your wallet's activity before you try again. Signature ${signature}`)
    this.name = 'SentButUnconfirmed'
  }
}

const RETRY_AFTER = [1500, 3000, 6000]
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Signs something the server prepared, then waits until the server has checked it landed. */
export function useSettle() {
  const { send } = useWallet()
  return useCallback(async (signable: Signable, onSigned?: () => void) => {
    const signature = await send(signable)
    onSigned?.()
    for (let i = 0; ; i++) {
      try {
        return await api<{ ok: boolean; signature: string }>('/api/settle', { body: { intent: signable.intent, signature } })
      } catch (e) {
        // Settling is repeatable, so a dropped connection or a slow confirmation is worth asking again.
        const temporary = e instanceof ApiFailure && (e.status === 0 || e.status === 429 || e.status >= 500)
        if (!temporary) throw e
        const pause = RETRY_AFTER[i]
        if (pause === undefined) throw signable.kind === 'demo' ? e : new SentButUnconfirmed(signature, e.message)
        await wait(pause)
      }
    }
  }, [send])
}

/** Shows an error as a toast, except when the person simply changed their mind. */
export function useProblem() {
  const toast = useToast()
  return useCallback((e: unknown) => {
    if (!(e instanceof WalletCancelled)) toast(errorText(e), 'bad')
  }, [toast])
}
