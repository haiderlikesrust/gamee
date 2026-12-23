'use client'

import { useEffect, useState } from 'react'
import { drop, load, save } from './draft'

/** State that is still there after a reload, or when somebody comes back tomorrow. Null keeps nothing. */
export function useKept<T>(key: string, revive: (raw: unknown) => T | null): [T | null, (next: T | null) => void] {
  const [value, setValue] = useState<T | null>(null)
  // The server draws the page without it, so it can only come in afterwards.
  useEffect(() => { setValue(revive(load(key))) }, [key, revive])
  return [value, (next) => { setValue(next); if (next === null) drop(key); else save(key, next) }]
}
