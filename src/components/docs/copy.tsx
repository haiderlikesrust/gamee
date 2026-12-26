'use client'

import { useEffect, useState } from 'react'
import { useCopy } from '@/components/game/bits'

/** Copies an example. */
export function CopyButton({ text }: { text: string }) {
  const copy = useCopy()
  const [done, setDone] = useState(false)
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 1800); return () => clearTimeout(t) }, [done])
  return (
    <button type="button" onClick={() => void copy(text).then(setDone)} aria-label={`Copy: ${text.slice(0, 60)}`}
      className="flex h-11 shrink-0 items-center rounded-control bg-sunken px-4 text-[15px] font-semibold text-ink-2 transition hover:text-ink dark:bg-line/50">
      <span role="status">{done ? 'Copied' : 'Copy'}</span>
    </button>
  )
}
