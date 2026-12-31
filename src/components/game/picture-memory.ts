import { readPictures, type Picture, type Pictures } from '@/lib/picture'

// How sharp and rich the picture was on this computer last time. A game has no storage of its own, so the page keeps it,
// and the next game starts there instead of finding out again. The same for all games of a look: it is about the computer.

const KEY = 'ploot:picture', DAY = 86_400_000
let now: Pictures | undefined

/** "Too much for this computer" is forgotten after a day: it may have been the battery, or another program. */
export function keptPictures(): Pictures {
  if (now) return now
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { at?: number } | null, p = readPictures(v)
    if (!v || Date.now() - Number(v.at ?? 0) > DAY) for (const x of [p.real, p.light]) if (x) delete x.most
    return (now = p)
  } catch { return {} }
}
export function keepPicture(real: boolean, p: Picture) {
  now = { ...keptPictures(), [real ? 'real' : 'light']: p }
  try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), ...now })) } catch { /* storage is blocked, so it lasts until the page closes */ }
}
