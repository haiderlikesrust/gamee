import { createHmac, timingSafeEqual } from 'node:crypto'
import { seeds } from './keys'
import type { ClaimSide } from './types'

// What a treasury has done, as the chain remembers it. Everything we send carries a memo that says what it was for, so
// the books can be put right from the chain when our own notes are older than it. Changing a memo orphans what is out there.
//
//   ploot:reward:<reward id>              a prize
//   ploot:buyback:<move id>               SOL of a pot for coins of the same pot
//   ploot:burn:<move id>
//   ploot:build:<move id>                 SOL for the expenses address
//   ploot:claim:<claim id>:b              creator fees that came in, all of them on to the expenses address
//   ploot:claim:<claim id>:s              the same, but one half stays for prizes
//   ploot:moved:<game id>                 to the wallet of a newer seed. The books go along, so nothing is booked
//   ploot:<offer id> <item id> <stamp>    a player pays for an item

/** Where the reader has been. The wallet and its coin account each have a list of their own. */
export interface Seen { wallet: string | null; coins: string | null }

export interface Mention {
  signature: string
  /** Block time in milliseconds, when the chain knows it. */
  at: number | null
  /** It cannot be undone any more. */
  final: boolean
  /** Which of the two lists it is in. */
  in: (keyof Seen)[]
}

/** One transaction, from the treasury's side. */
export interface TreasuryTx {
  signature: string
  /** The treasury's own key signed it, so it was our server, or somebody who took the key and did it by hand. */
  signed: boolean
  /** Without the "ploot:" in front. Null when it does not come from this site. */
  memo: string | null
  /** What the treasury gained, wrapped SOL included. Negative for what left it. */
  quote: bigint
  /** Creator fees that this transaction brought it, whoever asked for it. Part of quote. */
  collected: bigint
  /** One of our own claims. */
  claim: { id: string; side: ClaimSide } | null
  coin: bigint
  /** What the expenses address gained. */
  ops: bigint
  /** Everybody else who has more or less of this coin afterwards. */
  others: { wallet: string; coin: bigint }[]
}

export const MEMO = 'ploot:'

export interface Offer { id: string; mint: string; wallet: string; item: string; coin: bigint }

export const claimMemo = (id: string, side: ClaimSide) => `claim:${id}:${side === 'build' ? 'b' : 's'}`
/** From the words after "ploot:". */
export function claimOf(memo: string | null): { id: string; side: ClaimSide } | null {
  const m = /^claim:([\w-]+):([bs])$/.exec(memo ?? '')
  return m ? { id: m[1]!, side: m[2] === 'b' ? 'build' : 'split' } : null
}

/** Only this site can make it, so an item can be handed out for a payment that no database remembers. Whoever writes a memo by hand gets nothing. */
const stamp = (seed: string, o: Offer) =>
  createHmac('sha256', seed).update(`ploot-offer:v1:${o.mint}:${o.id}:${o.wallet}:${o.item}:${o.coin}`).digest('base64url').slice(0, 20)

/** The words after "ploot:" on a purchase. */
export const offerMemo = (o: Offer) => `${o.id} ${o.item} ${stamp(seeds()[0]!, o)}`

/** The offer that a payment belongs to, or null when we never made it, or for another wallet or another price. */
export function offerOf(memo: string, paid: Pick<Offer, 'mint' | 'wallet' | 'coin'>): Offer | null {
  const [id, item, given, more] = memo.split(' ')
  if (!id || !item || !given || more !== undefined) return null
  const o: Offer = { ...paid, id, item }
  const real = seeds().some((s) => { const want = stamp(s, o); return want.length === given.length && timingSafeEqual(Buffer.from(want), Buffer.from(given)) })
  return real ? o : null
}
