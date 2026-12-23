'use client'

import { useLayoutEffect } from 'react'
import { themeScript } from '@/components/theme'

/**
 * Next answers notFound() with an empty page that the browser fills in, and a script React
 * draws in the browser never runs. Without this a missing game is always shown in light.
 */
export function ThemeAgain() {
  useLayoutEffect(() => {
    if (document.documentElement.dataset.theme) return
    const script = document.createElement('script')
    script.textContent = themeScript
    document.head.append(script)
  }, [])
  return null
}
