import { ART } from './art'
import { ITEMS } from './recipes'

// Names of things have an underscore and are long. Between two screens a thing is its place in this list, which is the
// same everywhere because the same game runs there. Place 0 is the empty hand.

/** Things with a picture of their own, like iron and leather. Taken before a game adds any. */
const RAW = Object.keys(ART)

export class Names {
  readonly list: readonly string[]; private readonly map = new Map<string, number>()
  constructor(blocks: readonly ({ name: string; drops?: readonly [string, number] | null } | null)[], more: readonly string[] = []) {
    this.list = [...new Set(['', ...Object.keys(ITEMS), ...RAW, ...blocks.flatMap((b) => (b ? [b.name, ...(b.drops ? [b.drops[0]] : [])] : [])), ...more])]
    this.list.forEach((n, i) => this.map.set(n, i))
  }
  of(name: string | null | undefined): number { return this.map.get(name ?? '') ?? 0 }
  at(i: unknown): string | null { return (Number.isInteger(i) && this.list[i as number]) || null }
}
const known = new WeakMap<object, Names>()
/** The list of one world. more: things a game has added to the bag. */
export function namesOf(world: { blocks: { list: readonly ({ name: string; drops?: readonly [string, number] | null } | null)[] } }, more: readonly string[] = []): Names {
  let n = known.get(world)
  if (!n || more.some((m) => !n!.of(m))) known.set(world, (n = new Names(world.blocks.list, more)))
  return n
}
