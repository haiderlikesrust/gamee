import type { Settings } from './types'

// The coin inside its own game: posters, flags and lit bands with its logo, its ticker and its name.
// All three are public. They are for looks only, so they go neither into a tape nor into a replay,
// and a game comes out the same with them and without them.
//
// The game frame has no network. The page fetches a small picture of the logo from us and hands it over.

export interface Signs {
  name: string
  /** Without the dollar sign. */
  ticker: string
  /** A few words of the creator, or nothing. */
  line: string
  /** The logo, small and square, as a data address. It may be missing or come later. Then the ticker stands there. */
  logo?: string
}

/** Side of the small picture, its size on our side, and how much text of it a page and a game take. */
export const SIGN_PICTURE = { px: 256, bytes: 40_000, text: 60_000 } as const
/** Longest line on a sign. More cannot be read while running past. */
export const SIGN_LINE = 40

const PICTURE = /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/
export const isSignPicture = (v: unknown): v is string => typeof v === 'string' && v.length <= SIGN_PICTURE.text && PICTURE.test(v)

const words = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '')

/** What a game takes from the page. Null: the creator does not want any. Undefined: nobody said anything about it, as when a run is played again. */
export function readSigns(v: unknown): Signs | null | undefined {
  if (v === null) return null
  if (typeof v !== 'object') return undefined
  const s = v as Record<string, unknown>, name = words(s.name, 32), ticker = words(s.ticker, 10).replace(/^\$/, '')
  return name || ticker ? { name: name || ticker, ticker: ticker || name.slice(0, 10), line: words(s.line, SIGN_LINE), ...(isSignPicture(s.logo) && { logo: s.logo }) } : undefined
}

/** The line that players read. None while the signs are switched off. */
export const signLine = (s: { signs?: { on: boolean; line: string } } | undefined): string => (s?.signs && s.signs.on !== false ? s.signs.line : '')
/** What stands on the signs of a coin's game, without the picture. Null when the creator has switched them off. */
export const signsOf = (g: { name: string; symbol: string; settings: Pick<Settings, 'signs'> }): Signs | null =>
  (g.settings.signs?.on === false ? null : { name: g.name, ticker: g.symbol, line: signLine(g.settings) })

/** For a game that has no coin yet: somebody tries one of our starting games. */
export const NO_COIN: Signs = { name: 'Your coin', ticker: 'YOURS', line: '' }

/**
 * Words that sell. A sign hangs where people play, a few steps from a button that trades. So it names the coin and says
 * nothing about buying it, its price or what somebody could get out of it.
 */
const SELLS = /(?<![\p{L}\p{N}])(?:(?:buy|sell|invest|profit|earn|pump|dump|hodl)(?:s|ing|[eo]rs?|ments?|able|ed)?|(?:trad|gambl)(?:es?|ed|ers?|ing)|bought|sold|holders?|mooning|moon ?(?:shots?|boys?|soon)|(?:to|2) (?:the|da) moon|ape(?:s|d|ing)? in|get rich|riches|gains|guarante\w*|promis\w*|prices?|cheap\w*|charts?|market ?caps?|mcap|liquidity|pre ?sales?|air ?drops?|giveaways?|for free|free (?:coins?|tokens?|money|sol|cash|mints?)|refunds?|cash|money|dollars?|usdc?|usdt|jackpots?|bets?|betting|casino|lambos?|all time high|ath|\d+ ?x|\d{2,}x\p{L}+|x ?\d+|\d+(?:[.,]\d+)? ?(?:sol|bucks|euros?)|(?:win|get|make|double|triple) (?:\w+ )?(?:coins?|tokens?|money|cash|sol)|compra\w*|vend[eoa]\w*|kauf\w*|verkauf\w*|achet\w*|gratis|kostenlos)(?![\p{L}\p{N}])|[$€£¥] ?\d+|\d+(?:[.,]\d+)? ?(?:%|[$€£¥]|percent)/iu
const LETTERS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' }
/** The ways to read a line. "B U Y", "b.u.y", "buyyy" and "s3ll" say the same as the plain words, and 100× is 100x. */
function readings(line: string): string[] {
  const plain = line.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[×✕✖]/g, 'x'), few = (n: string) => plain.replace(/(\p{L})\1{2,}/giu, n)
  return [plain, plain.replace(/(?<![\p{L}\p{N}])\p{L}(?:[^\p{L}\p{N}]{1,2}\p{L}(?![\p{L}\p{N}])){2,}/gu, (w) => w.replace(/[^\p{L}]/gu, '')), few('$1'), few('$1$1'), plain.replace(/(?<=\p{L})[013457]|[013457](?=\p{L})/gu, (c) => LETTERS[c]!)]
}
/** What is wrong with the line on the signs, as a sentence for the creator. The page and the server both ask this. */
export function signLineProblem(line: string): string | null {
  const word = readings(line).map((r) => SELLS.exec(r)?.[0]).find(Boolean)
  return word ? `Leave out “${word.trim()}”. A sign in the game names your coin and never sells it.` : null
}

/** Where the small picture of a logo is. Null for a logo that is none of ours. */
export const signPath = (logo: string): string | null => (/^\/uploads\/[a-f0-9]{24}\.webp$/.test(logo) ? logo.replace('.webp', '-sign.webp') : null)
