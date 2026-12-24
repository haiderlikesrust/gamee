// How somebody came in, in words. The page and the card in the game say it with the same ones, and a shared place always reads as one. No Node, no page code.

const ORDER = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth']
export const orderWord = (n: number) => ORDER[n - 1] ?? `${n}${n > 20 ? ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th' : 'th'}`

/** place: his, or the one of his side. shares: how many others have the same one, of: how many there are, both people, or sides where people play in sides. */
export interface CameIn { place: number; shares: number; of: number; sided: boolean }
/** From the place of every seat. sideOf: null where everybody plays for himself. */
export function cameIn(places: readonly (number | null | undefined)[], seat: number, sideOf: ((seat: number) => number | undefined) | null): CameIn | null {
  const place = places[seat]
  if (!place) return null
  if (!sideOf) { const all = places.filter(Boolean); return { place, shares: all.filter((p) => p === place).length - 1, of: all.length, sided: false } }
  const own = sideOf(seat), sides = new Map<number, number>()
  if (own === undefined) return { place, shares: 0, of: Math.max(2, place), sided: true }
  places.forEach((p, n) => { const s = sideOf(n); if (p && s !== undefined && !sides.has(s)) sides.set(s, p) })
  return { place, shares: [...sides].filter(([s, p]) => s !== own && p === place).length, of: Math.max(1, sides.size), sided: true }
}
/** Everybody has the first place, so nobody has won. */
export const allEven = (c: CameIn) => c.place === 1 && c.of > 1 && c.shares === c.of - 1
/** "You share first place with 2 others", without the full stop. Null when he has the place to himself. */
export function sharedPlace(c: CameIn): string | null {
  if (!c.shares) return null
  const others = c.sided ? (c.of === 2 ? 'the other side' : c.shares === 1 ? 'another side' : `${c.shares} other sides`) : c.shares === 1 ? (c.of === 2 ? 'the other player' : 'another player') : `${c.shares} others`
  return `${c.sided ? 'Your side shares' : 'You share'} ${orderWord(c.place)} place with ${others}`
}
