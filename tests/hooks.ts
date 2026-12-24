// Runs one hook of a page without a browser: state, effects and refs like React has them, and nothing else.
// A test file that uses it needs: vi.mock('react', async (o) => ({ ...(await o<object>()), ...(await import('./hooks')).react }))

interface Slot { value?: unknown; deps?: readonly unknown[]; clean?: (() => void) | void; effect?: () => (() => void) | void }
interface Mounted { slots: Slot[]; at: number; again: () => void }
let now: Mounted | null = null

const slot = (): Slot => { const m = now!; return (m.slots[m.at++] ??= {}) }
const same = (a?: readonly unknown[], b?: readonly unknown[]) => !!a && !!b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]))
const has = (s: Slot) => 'value' in s

function useState<T>(first: T | (() => T)) {
  const s = slot(), m = now!
  if (!has(s)) s.value = typeof first === 'function' ? (first as () => T)() : first
  const set = (next: T | ((v: T) => T)) => {
    const value = typeof next === 'function' ? (next as (v: T) => T)(s.value as T) : next
    if (Object.is(value, s.value)) return
    s.value = value
    m.again()
  }
  return [s.value as T, set] as const
}
const useRef = <T,>(first: T) => { const s = slot(); if (!has(s)) s.value = { current: first }; return s.value as { current: T } }
function useMemo<T>(make: () => T, deps: readonly unknown[]) {
  const s = slot()
  if (!has(s) || !same(s.deps, deps)) Object.assign(s, { value: make(), deps })
  return s.value as T
}
const useCallback = <T,>(fn: T, deps: readonly unknown[]) => useMemo(() => fn, deps)
function useEffect(effect: Slot['effect'], deps?: readonly unknown[]) {
  const s = slot()
  if (!has(s) || !same(s.deps, deps)) Object.assign(s, { value: null, deps, effect })
}
function useSyncExternalStore<T>(listen: (f: () => void) => () => void, now_: () => T) {
  const [, again] = useState({}), value = now_()
  const last = useRef(value)
  last.current = value
  useEffect(() => listen(() => { if (!Object.is(now_(), last.current)) again({}) }), [listen])
  return value
}
export const react = { useState, useRef, useMemo, useCallback, useEffect, useLayoutEffect: useEffect, useSyncExternalStore }

export function mount<T>(hook: () => T) {
  let due = false, over = false
  const m: Mounted = { slots: [], at: 0, again: () => { if (!due && !over) { due = true; queueMicrotask(render) } } }
  const out = { current: undefined as T, /** Until nothing changes any more. */ settle: async (ms = 0) => { await new Promise((r) => setTimeout(r, ms)); for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)) }, unmount: () => { over = true; for (const s of m.slots) s.clean?.() } }
  function render() {
    due = false
    if (over) return
    m.at = 0
    now = m
    try { out.current = hook() } finally { now = null }
    for (const s of m.slots) if (s.effect) { const run = s.effect; delete s.effect; s.clean?.(); s.clean = run() }
  }
  render()
  return out
}

/** What a browser keeps, for tabs that share it. Each tab hears what the others write. */
export function browser() {
  const kept = new Map<string, string>()
  const tabs: Set<(e: { key: string; oldValue: string | null; newValue: string | null }) => void>[] = []
  return {
    kept,
    tab() {
      const heard = new Set<(e: { key: string; oldValue: string | null; newValue: string | null }) => void>()
      tabs.push(heard)
      const write = (key: string, newValue: string | null) => {
        const oldValue = kept.get(key) ?? null
        if (oldValue === newValue) return
        if (newValue === null) kept.delete(key); else kept.set(key, newValue)
        for (const t of tabs) if (t !== heard) for (const f of t) f({ key, oldValue, newValue })
      }
      return {
        localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => write(k, String(v)), removeItem: (k: string) => write(k, null) },
        window: { addEventListener: (name: string, f: never) => { if (name === 'storage') heard.add(f) }, removeEventListener: (_: string, f: never) => { heard.delete(f) } },
      }
    },
  }
}
