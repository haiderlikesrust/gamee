'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Asks before somebody walks away from unsaved changes: by a link, by the back button, or by closing the tab.
 * The router has no way to hold a page back, so the back button first lands on a copy of this page's own entry.
 */
export function useLeave(dirty: boolean) {
  const [asking, setAsking] = useState<{ go: () => void } | null>(null)
  const held = useRef(false)
  const now = useRef(dirty)
  now.current = dirty

  useEffect(() => {
    if (!dirty || held.current) return
    held.current = true
    window.history.pushState(null, '', window.location.href)
  }, [dirty])

  useEffect(() => {
    const back = () => {
      if (!held.current) return
      held.current = false
      const go = () => { now.current = false; window.history.back() }
      if (now.current) setAsking({ go })
      else go()
    }
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!now.current || !a || a.target === '_blank' || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const to = new URL(a.href)
      if (to.pathname === window.location.pathname) return
      e.preventDefault()
      e.stopImmediatePropagation()
      setAsking({ go: () => { now.current = false; window.location.assign(to) } })
    }
    const close = (e: BeforeUnloadEvent) => { if (now.current) e.preventDefault() }
    window.addEventListener('popstate', back)
    document.addEventListener('click', click, true)
    window.addEventListener('beforeunload', close)
    return () => {
      window.removeEventListener('popstate', back)
      document.removeEventListener('click', click, true)
      window.removeEventListener('beforeunload', close)
    }
  }, [])

  const stay = () => {
    setAsking(null)
    if (held.current) return
    held.current = true
    window.history.pushState(null, '', window.location.href)
  }
  return { asking: asking !== null, leave: () => asking?.go(), stay }
}
