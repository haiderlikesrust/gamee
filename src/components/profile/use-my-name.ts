'use client'

import { useCallback, useEffect, useState } from 'react'
import { useWallet } from '@/components/wallet'
import { api, errorText } from '@/lib/client'
import type { MyProfile } from '@/lib/profile'

/** The page of the signed-in wallet. Nothing of the wallet before it is ever shown, so it does not use the shared cache. */
export function useMyProfile() {
  const { session } = useWallet()
  const [state, setState] = useState<{ who: string; data?: MyProfile; error?: string } | null>(null)
  const load = useCallback(async () => {
    if (!session) return
    try { setState({ who: session, data: await api<MyProfile>('/api/profile') }) } catch (e) { setState({ who: session, error: errorText(e) }) }
  }, [session])
  useEffect(() => {
    let gone = false
    if (session) api<MyProfile>('/api/profile').then((data) => { if (!gone) setState({ who: session, data }) }, (e: unknown) => { if (!gone) setState({ who: session, error: errorText(e) }) })
    return () => { gone = true }
  }, [session])
  const mine = state?.who === session ? state : null
  return { mine: mine?.data ?? null, error: mine?.error, refresh: load, put: (data: MyProfile) => { if (session) setState({ who: session, data }) } }
}

/** The name for a clip: the one on the player's page while that page is open, otherwise null. */
export function useMyName(): string | null {
  const { mine } = useMyProfile()
  return mine?.set?.open && !mine.off ? mine.set.name : null
}
