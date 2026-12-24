import type { Deal } from '../src/lib/rooms'

/** Every pile in a new order. random: 0 to 1, from the system's secure source, or somebody could work out the other hand. */
export function shuffled({ piles, opening }: Deal, random: () => number): number[][] {
  const any = (n: number) => Math.floor(random() * n)
  return piles.map((pile) => {
    const cards = [...pile]
    const swap = (a: number, b: number) => { [cards[a], cards[b]] = [cards[b]!, cards[a]!] }
    for (let i = cards.length - 1; i > 0; i--) swap(i, any(i + 1))
    if (!opening) return cards
    // Too few of the wanted cards in the opening: some from further behind come forward, in place of others.
    const places = cards.map((c, i) => ({ i, front: i < opening.cards, wanted: opening.of.includes(c) }))
    const behind = places.filter((p) => !p.front && p.wanted), others = places.filter((p) => p.front && !p.wanted)
    for (let have = places.filter((p) => p.front && p.wanted).length; have < opening.least && behind.length && others.length; have++) {
      swap(behind.splice(any(behind.length), 1)[0]!.i, others.splice(any(others.length), 1)[0]!.i)
    }
    return cards
  })
}
