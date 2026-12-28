import Image from 'next/image'
import { coins } from '@/lib/client'
import { EFFECTS, type Economy } from '@/lib/types'
import { cx } from './ui'

export type Goods = Pick<Economy, 'items' | 'tiers'>

/** An amount in a sentence. Without a ticker it is just coins. */
export const amountOf = (n: number, symbol: string) => `${coins(n)} ${symbol || 'coins'}`

/** What an item does, as a picture. "gold" is the crown that stands for tiers. */
export function Art({ of, className }: { of: string; className?: string }) {
  const known = of === 'gold' || Object.hasOwn(EFFECTS, of)
  return <Image src={`/game-assets/icons/${known ? of : 'empty'}.png`} alt="" width={112} height={112} className={cx('shrink-0', className)} />
}
