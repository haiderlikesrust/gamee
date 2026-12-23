import { BRAND } from '@/lib/types'
import { PinIcon } from './game/icons'
import { cx } from './ui'

// The look of the site's own coin, and of no other: use these pieces only where `game.platform` is true. The server
// decides that by the address of the coin. The plate always reaches past the pictures of a game, and the words stand on
// it and not in a picture, so nothing that somebody uploads or types can look like it.

export const OWN_COIN = `${BRAND.name}’s own coin`

/** Lies under a card, a row or a header. That one needs `relative on-gold`, and className says how far the plate reaches past it. */
export function GoldPlate({ className }: { className?: string }) {
  return <span aria-hidden className={cx('gold pointer-events-none absolute -z-10 overflow-hidden', className)}><span className="gold-shine" /></span>
}

/** The pin and the words, so that the colour never says it alone. */
export function GoldTag({ className }: { className?: string }) {
  return <span className={cx('inline-flex h-7 w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-coin pl-2 pr-3 text-[13px] font-semibold text-coin-ink', className)}><PinIcon className="size-4" />{OWN_COIN}</span>
}

/** The same for a small place: one line of text without a background. */
export function GoldLine({ className }: { className?: string }) {
  return <span className={cx('flex items-center gap-1 whitespace-nowrap text-[13px] font-semibold text-ink', className)}><PinIcon className="size-3.5 shrink-0" />{OWN_COIN}</span>
}
