'use client'

import { useEffect } from 'react'
import { useWallet } from '@/components/wallet'
import { useApi } from '@/lib/client'
import type { Earned } from '@/lib/types'

/** Everything the signed-in wallet has earned, in all games. Null until somebody signs in. */
export function useEarned() {
  const { session } = useWallet()
  const { data, error, refresh } = useApi<Earned>(session ? '/api/earned' : null)
  // Somebody else may have signed in since the last answer.
  useEffect(() => { void refresh() }, [session, refresh])
  return { earned: session ? data ?? null : null, error: session ? error : undefined, refresh }
}
