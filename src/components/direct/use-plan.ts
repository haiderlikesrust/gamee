'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { api, errorText, useApi, type ApiFailure } from '@/lib/client'
import type { Action } from '@/lib/director'
import type { PlanView } from '@/lib/plan-view'
import { useToast } from '../ui'
import { guess } from './words'

const FAST = 3000, SLOW = 15_000

export type Ask = { actions: Action[]; meant?: boolean } | { stop: string } | { repair: true }
export interface Plan {
  view: PlanView | null; error: ApiFailure | undefined; busy: boolean; refresh: () => Promise<void>
  /** True when it is saved. Otherwise a failure, or null when the wallet was closed again. */ send: (ask: Ask | null, to?: { url: string; body: unknown }) => Promise<unknown>
  /** The same, and a problem is said at the edge of the page. */ run: (...actions: Action[]) => Promise<boolean>
}

/** The plan of one game, kept current. An action shows at once, and the answer of the server is what stays. */
export function usePlan(mint: string): Plan {
  const { signIn } = useWallet(), toast = useToast()
  const [every, setEvery] = useState(SLOW)
  const { data, error, refresh } = useApi<PlanView>(`/api/games/${mint}/plan`, { every })
  const [view, setView] = useState<PlanView | null>(null)
  const [busy, setBusy] = useState(false)
  const sending = useRef(0)
  // An answer that was on its way while something is saved knows nothing about it.
  useEffect(() => { if (data && !sending.current) setView(data) }, [data])
  const works = !!view && (view.now !== null || view.back !== null || !!view.tryout?.stale || !!view.next?.go)
  useEffect(() => setEvery(works ? FAST : SLOW), [works])

  const send = useCallback(async (ask: Ask | null, to?: { url: string; body: unknown }) => {
    sending.current++
    setBusy(true)
    try {
      await signIn()
      if (ask && 'actions' in ask) setView((v) => v && guess(v, ask.actions))
      setView(await api<PlanView>(to?.url ?? `/api/games/${mint}/plan`, { body: to?.body ?? ask }))
      return true
    } catch (e) {
      void refresh()
      return e instanceof WalletCancelled ? null : e
    } finally {
      sending.current--
      setBusy(false)
    }
  }, [mint, refresh, signIn])
  const run = useCallback(async (...actions: Action[]) => {
    const r = await send({ actions })
    if (r !== true && r) toast(errorText(r), 'bad')
    return r === true
  }, [send, toast])
  return { view, error, busy, refresh, send, run }
}
