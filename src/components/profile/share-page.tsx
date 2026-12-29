'use client'

import { useEffect, useState } from 'react'
import { useBrowser, useCopy } from '@/components/game/bits'
import { CheckIcon, CopyIcon, ShareIcon } from '@/components/game/icons'
import { Button } from '@/components/ui'
import { profilePath } from '@/lib/profile'

/** The device's own share menu where there is one, otherwise a copied link. */
export function SharePage({ handle, name }: { handle: string; name: string }) {
  const copy = useCopy()
  const native = useBrowser(() => typeof navigator.share === 'function', false)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(t)
  }, [copied])
  const share = async () => {
    const url = location.origin + profilePath(handle)
    if (native) {
      try { return await navigator.share({ title: `${name} on Ploot`, url }) } catch (e) {
        // Closing the menu is an answer. Anything else means it never opened.
        if (e instanceof DOMException && e.name === 'AbortError') return
      }
    }
    setCopied(await copy(url))
  }
  return <Button onClick={() => void share()}>{copied ? <CheckIcon /> : native ? <ShareIcon /> : <CopyIcon />}<span role="status">{copied ? 'Link copied' : native ? 'Share this page' : 'Copy the link'}</span></Button>
}
