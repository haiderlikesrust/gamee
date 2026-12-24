import { createHash } from 'node:crypto'

// Every new coin starts from one of a few finished games, and only the manifest in it is new. So the same code would be read
// and packed again for every single launch, and with many launches at once each one waits for all of that. What comes out of
// the same files is always the same, so it is kept for the last few.

const MOST = 24
const kept = new Map<string, Promise<unknown>>()

/** make() for these texts, or what it made for them before. A failure is not kept. Nobody may change what comes back. */
export function sameCode<T>(what: string, texts: readonly string[], make: () => Promise<T>): Promise<T> {
  const h = createHash('sha256').update(what)
  for (const t of texts) h.update(`\0${t.length}\0`).update(t)
  const key = h.digest('base64url'), known = kept.get(key) as Promise<T> | undefined
  const out = known ?? make()
  // Used last, so it goes last.
  kept.delete(key)
  kept.set(key, out)
  if (!known) out.catch(() => { if (kept.get(key) === out) kept.delete(key) })
  if (kept.size > MOST) kept.delete(kept.keys().next().value!)
  return out
}
