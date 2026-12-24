// The maker of a console is named in two ways: as the thing a game shall run on, and as somebody whose world is borrowed.
// Only the second one is a borrowed name. The first is a wish that the lock answers.

const MAKER = '(?:play ?station(?: ?[1-6])?|xbox(?: (?:one|360|series [xs]))?|nintendo(?: ds)?|steam)'
const ON = '(?:on|for|to|onto|auf|fur|für|en|para|sur|pour|em|no|na|su|per)(?: (?:the|a|my|your|die|der|la|le|el|o))?'
const RUNS_ON = new RegExp(`(?:(?<![\\p{L}\\p{N}])${ON}|(?<=(?<![\\p{L}])(?:store|play|pc|ps ?[1-6]|mobile|phones?|consoles?|switch|${MAKER}))(?:,| and| or|, and|, or| y| und| et| e| o| &)(?: ${ON})?) ${MAKER}(?! ?(?:fans?|style|styled|like|characters?|games?|music|graphics|look|vibes?|feel|era|worlds?)(?![\\p{L}]))(?![\\p{L}\\p{N}])`, 'giu')

const MORE_OF_THEM = new RegExp(`((?<![\\p{L}\\p{N}])${ON} (?:${MAKER}|ps ?[1-6]|mobile|phones?|pc|consoles?|switch)(?: switch)?)(?:,? (?:and|or|y|und|et|e|o|&) |, )(?:${ON} )?(?:${MAKER}|ps ?[1-6]|switch|pc|mobile)(?: switch)?(?![\\p{L}\\p{N}])`, 'giu')

/** "For playstation, xbox and nintendo switch" as "for playstation", so that no half of such a list is taken for a wish of its own. */
export const oneConsole = (text: string): string => { let out = text; for (let was = ''; was !== out;) { was = out; out = out.replace(MORE_OF_THEM, '$1') } return out }

/** The text with every console it shall run on as blanks, so that all places in it stay where they are. */
export const withoutConsoles = (text: string): string => text.replace(RUNS_ON, (m) => ' '.repeat(m.length))
