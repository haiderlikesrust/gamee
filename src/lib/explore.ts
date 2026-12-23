import { TEMPLATE_IDS, type GameCard, type TemplateId } from './types'

// How the list of coins can be searched, sorted and filtered. The page, its address and the API speak the same words.

export const SORTS = [
  { id: 'played', label: 'Popular today' },
  { id: 'new', label: 'New' },
  { id: 'top', label: 'Market cap' },
  { id: 'volume', label: 'Volume' },
  { id: 'move', label: 'Biggest move' },
  { id: 'earn', label: 'Most to earn' },
  { id: 'bond', label: 'Close to bonding' },
] as const
export type Sort = (typeof SORTS)[number]['id']
export const SORT_IDS = SORTS.map((s) => s.id) as [Sort, ...Sort[]]

/** What a coin can be right now. The last two rule each other out. */
export const MARKS = [
  { id: 'earn', label: 'Can earn now' },
  { id: 'event', label: 'Event on' },
  { id: 'building', label: 'Being built' },
  { id: 'unbonded', label: 'Not bonded yet' },
  { id: 'bonded', label: 'Bonded' },
] as const
export type Mark = (typeof MARKS)[number]['id']
export const MARK_IDS = MARKS.map((m) => m.id) as [Mark, ...Mark[]]

/** Coins per page, and the most that one request can ask for. */
export const PAGE = 48
export const MOST = 60
/** Room for a whole link with an address in it. */
export const LONGEST = 200
/** Of the list that the page brought and the one that was on the screen before, the newer one. On the way back the page brings its old one again. */
export const newer = (brought: Found | undefined, before: Found | undefined) => (before && (!brought || before.at >= brought.at) ? before : brought)

const ADDRESS = /(?<![A-Za-z0-9])[A-Za-z0-9]{32,44}(?![A-Za-z0-9])/g
/**
 * Everything in a text that could be the address of a coin. A link of an exchange has both sides of the pair in it, and a
 * link inside another link has its slashes as codes. Whether a coin has one of them, only the server knows.
 */
export function addressesIn(text: string): string[] {
  let plain = text
  for (let i = 0; i < 2; i++) plain = plain.replace(/%([2-7][0-9a-f])/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
  return [...new Set([plain, text].flatMap((t) => t.match(ADDRESS) ?? []))]
}

/** What somebody picked on the page. */
export interface Choice { sort: Sort; q: string; kind: TemplateId | null; is: Mark[] }
export const EVERYTHING: Choice = { sort: 'played', q: '', kind: null, is: [] }

const other = (m: Mark): Mark | null => (m === 'bonded' ? 'unbonded' : m === 'unbonded' ? 'bonded' : null)
/** Each one once, in the order of the page, and never two that rule each other out: the later one counts. */
export const marks = (list: string[]): Mark[] => {
  const known = list.filter((m): m is Mark => (MARK_IDS as string[]).includes(m))
  return MARK_IDS.filter((m) => known.includes(m) && !(known.lastIndexOf(other(m)!) > known.lastIndexOf(m)))
}
export const flip = (is: Mark[], m: Mark): Mark[] => marks(is.includes(m) ? is.filter((x) => x !== m) : [...is, m])

const one = <T extends string>(ids: readonly T[], value: string | null | undefined) => ids.find((id) => id === value) ?? null
/** From the address of the page. What it does not know, it leaves out. */
export function readChoice(get: (name: string) => string | null | undefined): Choice {
  return { sort: one(SORT_IDS, get('sort')) ?? 'played', q: (get('q') ?? '').trim().slice(0, LONGEST), kind: one(TEMPLATE_IDS, get('kind')), is: marks((get('is') ?? '').split(',')) }
}
/** How the list looks. It is remembered on the device, and it only stands in the address once somebody has switched. */
export const LOOKS = ['pictures', 'list'] as const
export type Look = (typeof LOOKS)[number]
export const LOOK_COOKIE = 'coinop-explore'
export const readLook = (value: string | null | undefined) => one(LOOKS, value)

/** The same choice always becomes the same text, and the usual one becomes none. */
export function writeChoice({ sort, q, kind, is }: Choice): string {
  const p = new URLSearchParams()
  if (q) p.set('q', q)
  if (kind) p.set('kind', kind)
  if (is.length) p.set('is', is.join(','))
  if (sort !== 'played') p.set('sort', sort)
  return p.toString().replaceAll('%2C', ',')
}

/** What can be taken away to find more. */
export type Limit = 'q' | 'kind' | 'earn' | 'event' | 'building' | 'bonded'
export interface Counts {
  /** Every live coin. */
  all: number
  /** Only kinds somebody has launched, with how many fit the rest of the choice. */
  kinds: { id: TemplateId; n: number }[]
  /** How many would be left with this one switched on too. */
  marks: Record<Mark, number>
  /** How many there would be without this part of the choice. Only what is in use. */
  without: Partial<Record<Limit, number>>
}
/** One page of the list. */
export interface Found {
  games: GameCard[]
  total: number
  /** Where the next page starts. Null at the end. */
  next: string | null
  counts: Counts
  /** Only when the search is an address: the coin it belongs to, or null when no coin here has it. */
  address?: string | null
  /** When the server put it together. */
  at: number
}
/** The newest numbers of coins that are already on the screen, and who would stand first now. */
export interface Again { games: GameCard[]; first: string[]; total: number; counts: Counts }

/** Adds a page to what is there. A coin that moved down in the meantime comes a second time, and stays where it was. */
export function append(have: GameCard[], more: GameCard[]): GameCard[] {
  const known = new Set(have.map((g) => g.id))
  return [...have, ...more.filter((g) => !known.has(g.id))]
}

/** New numbers for the coins on the screen. Nobody changes places. */
export function renew(have: GameCard[], now: GameCard[]): GameCard[] {
  const by = new Map(now.map((g) => [g.id, g]))
  return have.map((g) => by.get(g.id) ?? g)
}

/** Less than this is nothing. */
export const CENT = 0.01
/** What can be won or earned in a game at this moment: a prize first, otherwise the most that one rule pays. Cards, lists, sorting and filters all ask this. */
export interface Earning { usd: number; /** Whole coins, when a rule pays them. */ coins: number | null; endsAt: number }
export function earningOf({ prize, rulePay }: Pick<GameCard, 'prize' | 'rulePay'>): Earning | null {
  if (prize && prize.usd >= CENT) return { usd: prize.usd, coins: null, endsAt: prize.endsAt }
  if (rulePay && rulePay.coins >= 1) return { usd: rulePay.usd, coins: rulePay.coins, endsAt: rulePay.endsAt }
  return null
}
