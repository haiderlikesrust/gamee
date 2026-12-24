import { useCallback, useEffect, useRef } from 'react'
import type { HostToGame } from '@/lib/bridge'
import { isSignPicture, signPath, type Signs } from '@/lib/signs'

// Gives a game what stands on its posters and flags: the coin's name, its ticker and its logo, see src/lib/signs.ts.
// The frame has no network, so the page fetches the small picture and hands it over. The game never waits for it. When
// it comes later than the game, the signs are painted anew, and when it never comes, the ticker stands there.

/** The picture of a logo as text, once for this page. A failure is forgotten, so the next game asks again. */
const pictures = new Map<string, Promise<string | null>>()
const read = (b: Blob) => new Promise<string | null>((done) => { const r = new FileReader(); r.onload = () => done(isSignPicture(r.result) ? r.result : null); r.onerror = () => done(null); r.readAsDataURL(b) })
function pictureOf(path: string): Promise<string | null> {
  let p = pictures.get(path)
  if (!p) {
    p = fetch(path).then((r) => (r.ok ? r.blob().then(read) : null)).catch(() => null)
    pictures.set(path, p)
    void p.then((data) => { if (data === null) pictures.delete(path) })
  }
  return p
}

/**
 * What to put into the answer to "hello", as a function that knows what is there right now. Whatever changes later is
 * posted by itself. signs: null when the creator does not want any. logo: its address on our side.
 */
export function useSigns(signs: Signs | null, logo: string | null, post: (m: HostToGame) => void): () => Signs | null {
  const path = signs && logo ? signPath(logo) : null, key = JSON.stringify(signs)
  /** The picture that is here, and of which logo it is. */
  const here = useRef<{ path: string; data: string } | null>(null)
  /** What the game on screen was told last. Undefined: no game has asked yet. */
  const told = useRef<string | undefined>(undefined)
  const now = useCallback((): Signs | null => { const s = JSON.parse(key) as Signs | null; return s && here.current && here.current.path === path ? { ...s, logo: here.current.data } : s }, [key, path])
  const tell = useCallback(() => {
    const next = now(), text = JSON.stringify(next)
    if (told.current === undefined || told.current === text) return
    told.current = text
    post({ t: 'signs', signs: next })
  }, [now, post])
  useEffect(() => {
    let on = true
    tell()
    if (path && here.current?.path !== path) void pictureOf(path).then((data) => { if (on && data) { here.current = { path, data }; tell() } })
    return () => { on = false }
  }, [path, tell])
  return useCallback(() => { const next = now(); told.current = JSON.stringify(next); return next }, [now])
}
