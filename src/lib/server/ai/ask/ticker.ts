// "$GOW runs around the stadium" speaks of the creator's own coin, although others have a game of that name.
// Without care, a dollar sign would open the door for every borrowed name: "$Mario jumps on $Goombas".

/** Words for a place where a logo or a ticker is to be seen. */
export const HANGS = /(?<![a-z])(?:logos?|tickers?|billboards?|posters?|flags?|banners?|(?:score)?boards?|signs?|screens?|stickers?|walls?|floors?|shirts?|cars?|crates?|stands|painted|printed|written|runs? (?:around|along|across|over|past)|hangs?)(?![a-z])/i
/** Before it: what somebody plays or fights, or a game to be like. After it: a kind of game. */
const A_MODEL = /(?:^|[^a-z])(?:as|like|an?|against|versus|vs|with|and|from)\s+$/i, A_KIND = /^(?:['’]s)?[\s-]+(?:games?|style|like|clone|worlds?|universe|characters?|heroe?s?|battle royale)(?![a-z])/i

/** The text with the ticker of the coin blanked out. A coin has one, written $GOW, or $gow next to a place where it hangs. */
export function withoutTicker(text: string): string {
  const found = [...text.matchAll(/\$([a-z][a-z0-9]{0,9})(?![a-z0-9])/gi)]
  if (new Set(found.map((m) => m[1]!.toLowerCase())).size !== 1) return text
  return found.reduce((s, m) => {
    const word = m[1]!, end = m.index + m[0].length, sentence = `${text.slice(0, m.index).split(/[.!?\n]/).at(-1)} ${text.slice(end).split(/[.!?\n]/)[0]}`, hangs = HANGS.test(sentence)
    const own = word === word.toUpperCase() ? hangs || !(A_MODEL.test(text.slice(0, m.index)) || A_KIND.test(text.slice(end))) : word === word.toLowerCase() && hangs
    return own ? s.slice(0, m.index) + '·'.repeat(m[0].length) + s.slice(end) : s
  }, text)
}
