import { useSyncExternalStore } from 'react'
import { STEPS, type Step } from '@/lib/candles'
import type { Kind } from './engine'
import type { Of, Unit } from './series'

/** How somebody likes to look at charts. Kept on the device and the same for every coin. */
export interface Choices { kind: Kind; unit: Unit; of: Of; log: boolean; /** Null: the one that suits the age of the coin. */ step: Step | null }

const KEY = 'coinop:chart'
export const USUAL: Choices = { kind: 'candles', unit: 'usd', of: 'cap', log: false, step: null }

/** What was kept, as far as it still makes sense. */
export function readChoices(text: string | null): Choices {
  let x: Partial<Record<keyof Choices, unknown>> = {}
  try { x = (JSON.parse(text ?? '{}') ?? {}) as typeof x } catch { /* somebody else wrote it */ }
  return {
    kind: x.kind === 'line' ? 'line' : 'candles',
    unit: x.unit === 'sol' ? 'sol' : 'usd',
    of: x.of === 'price' ? 'price' : 'cap',
    log: x.log === true,
    step: STEPS.find((s) => s === x.step) ?? null,
  }
}

let kept: Choices | undefined
const listeners = new Set<() => void>()
export const choicesNow = (): Choices => {
  if (!kept) { let text: string | null = null; try { text = localStorage.getItem(KEY) } catch { /* storage is blocked */ } kept = readChoices(text) }
  return kept
}
function choose(part: Partial<Choices>) {
  kept = { ...choicesNow(), ...part }
  try { localStorage.setItem(KEY, JSON.stringify(kept)) } catch { /* storage is blocked, so the choice lasts until the page closes */ }
  listeners.forEach((f) => f())
}

export function useChoices(): [Choices, (part: Partial<Choices>) => void] {
  return [useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb) } }, choicesNow, () => USUAL), choose]
}
