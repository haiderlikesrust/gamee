import type { Economy } from '../types'
import { strictFranchisesIn } from './ai/flavor'
import { fail } from './http'

// The one check for lines that a creator writes and players read. They stand next to a wallet button, so
// they must not lead anywhere else, borrow a famous name, or sound like this site, its support or a wallet.

const words = (...lists: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${lists.join('|')})(?![\\p{L}\\p{N}])`, 'iu')

/** A dot between two words is an address to most phones, so a full stop needs a space behind it. */
const ADDRESS = /https?:|:\/\/|(?<![\p{L}\p{N}])www\b|[\p{L}\p{N}]\.\p{L}{2,}|(?<![\p{L}\p{N}])dot\s+(?:com|net|org|io|xyz|app|gg|fun|me)(?![\p{L}\p{N}])/iu
const HANDLE = /(?<![\p{L}\p{N}])@[\p{L}\p{N}_]{3,}/u
/** Letters from two alphabets in one word only ever look like something they are not. */
const MIXED = /(?=\p{L}*\p{Script=Latin})(?=\p{L}*[\p{Script=Cyrillic}\p{Script=Greek}])\p{L}{2,}/u
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/u

/** "Support drone" and "wallet inspector" are fine in a game. These are not. */
const PRETENDS = words(
  'coinop', 'collector\\W?crypt', 'solflare', 'metamask', 'official(?:ly)?', 'admins?', 'administrators?', 'moderators?',
  '(?:contact|ask|message|email|call|customer|live|tech(?:nical)?|our) support', 'support (?:team|staff|chat|desk|ticket|agent|line)', 'help ?desk',
)
const WALLET = words(
  '(?:seed|secret|recovery|backup|private) (?:phrases?|words?|keys?)', '(?:12|24|twelve|twenty.?four) words',
  '(?:verify|verif\\w*|validate|connect|reconnect|sync|unlock|restore|migrate|secure|confirm|update|link|import) (?:your |the |my )?(?:wallets?|accounts?)',
  '(?:your |the )?(?:wallets?|accounts?) (?:is|are|was|were|has been|have been|will be) (?:\\w+ )?(?:locked|suspended|blocked|frozen|hacked|compromised|limited|disabled|closed|at risk)',
  '(?:sign|approve|confirm|accept) (?:this|the|a|every|all) (?:\\w+ )?(?:messages?|transactions?|requests?|signatures?)', 'transactions? (?:failed|pending|error)',
  '(?:send|transfer|deposit|pay) (?:\\w+ ){0,3}(?:sol|solana|usdc|usdt|crypto)', '(?:free|claim|coin|token|sol|solana|holders?) airdrops?', 'claim (?:your|the|free) (?:\\w+ )?(?:coins?|tokens?|sol|rewards?|refund)', 'refunds?',
)
const DIGITS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' }

/** What a rule in words may name on top of the rest: the card packs and the exchange that a game can really use. */
const PARTNERS = /(?<![\p{L}\p{N}])(?:collector\W?crypt(?:['’]s)?|pok[eé]mon(?= (?:card|booster|pack)))(?![\p{L}\p{N}])/giu

/** What is wrong with a line, as a sentence for the creator, or null. */
export function textProblem(raw: string): string | null {
  const text = raw.normalize('NFKC')
  if (HIDDEN.test(raw.replace(/\u200d/g, ''))) return 'It has invisible characters in it. Type it again by hand.'
  if (MIXED.test(text)) return 'Write each word in one alphabet.'
  if (ADDRESS.test(text)) return 'Leave out web addresses, and put a space after every full stop. Links belong to the coin.'
  if (HANDLE.test(text)) return 'Leave out names that start with @. Links belong to the coin.'
  const name = strictFranchisesIn(text)[0]
  if (name) return `“${name}” belongs to someone else. Use your own words.`
  const plain = text.normalize('NFKD').replace(/\p{M}/gu, '')
  // The second reading undoes digits in place of letters.
  for (const t of [plain, plain.replace(/[013457]/g, (c) => DIGITS[c]!)]) {
    const us = PRETENDS.exec(t)?.[0]
    if (us) return `Leave out “${us}”. Players could think that it comes from us.`
    const wallet = WALLET.exec(t)?.[0]
    if (wallet) return `Leave out “${wallet}”. It sounds like a message from a wallet.`
  }
  return null
}

/** The same for the words of a rule, which say what a game should do and not what it says to a player. */
const ruleProblem = (text: string) => textProblem(text.replace(PARTNERS, ''))

/** Refuses the first line that does not work. what: how the creator knows it, for example "The news". */
export function checkWords(lines: [what: string, text: string][], find = textProblem): void {
  for (const [what, text] of lines) {
    const problem = text && find(text)
    if (problem) fail(400, 'bad_words', `${what} does not work. ${problem}`)
  }
}

/** Everything in an economy that players read. */
const linesOf = (e: Economy): [string, string][] => [
  ...e.items.flatMap((i): [string, string][] => [[`The name of the item “${i.name}”`, i.name], [`The description of “${i.name}”`, i.description]]),
  ...e.tiers.map((t): [string, string] => [`The name of the tier “${t.name}”`, t.name]),
  ...e.groups.map((g): [string, string] => [`The name of the group “${g.name}”`, g.name]),
  ...e.treasury.contests.map((c): [string, string] => [`The name of the contest “${c.name}”`, c.name]),
  ...e.rules.flatMap((r) => r.then.flatMap((t): [string, string][] => (t.do === 'say' ? [[`The line “${t.text}”`, t.text]] : t.do === 'badge' ? [[`The badge “${t.name}”`, t.name]] : []))),
]
const wordsOf = (e: Economy): [string, string][] => e.rules.flatMap((r) => [...(r.when.on === 'words' ? [r.when.text] : []), ...r.then.flatMap((t) => (t.do === 'words' ? [t.text] : []))])
  .map((text) => [`The rule “${text}”`, text])

export function checkEconomyWords(e: Economy): void {
  checkWords(linesOf(e))
  checkWords(wordsOf(e), ruleProblem)
}
