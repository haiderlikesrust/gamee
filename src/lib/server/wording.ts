import { BRAND, type Economy } from '../types'
import { strictFranchisesIn } from './ai/flavor'
import { fail } from './http'

// The one check for lines that a creator writes and players read. They stand next to a wallet button, so
// they must not lead anywhere else, borrow a famous name, or sound like this site, its support or a wallet.

const words = (...lists: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${lists.join('|')})(?![\\p{L}\\p{N}])`, 'iu')

/** A dot between two words is an address to most phones, so a full stop needs a space behind it. */
const ADDRESS = /https?:|:\/\/|(?<![\p{L}\p{N}])www\b|[\p{L}\p{N}]\.\p{L}{2,}|[a-z0-9][。·][a-z]{2,}|[\p{L}\p{N}] ?[[(]\.[\])] ?\p{L}{2,}|(?<![\p{L}\p{N}])dot\s+(?:com|net|org|io|xyz|app|gg|fun|me)(?![\p{L}\p{N}])/iu
/** The address of a coin or a wallet. Next to a trade button it can only point at another coin. */
const ON_CHAIN = /(?<![A-Za-z0-9])(?=[A-Za-z]*[0-9])[A-Za-z0-9]{32,44}(?![A-Za-z0-9])/
/** A name like 7yCb…uPRX, the way pages shorten addresses. A real word has no digit and no capital letter in the middle. */
const SHORTENED = /^\W*(?=.*(?:\d|[a-z][A-Z]))[A-Za-z0-9]{3,8} ?(?:…|\.{2,3}) ?[A-Za-z0-9]{3,8}\W*$/
const HANDLE = /(?<![\p{L}\p{N}])@[\p{L}\p{N}_]{3,}/u
/** Letters from two alphabets in one word only ever look like something they are not. The scripts here are those with letters that pass for Latin ones. */
const MIXED = /(?=\p{L}*\p{Script=Latin})(?=\p{L}*[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}\p{Script=Coptic}\p{Script=Georgian}\p{Script=Lisu}])\p{L}{2,}/u
/** Small capitals, and scripts that hardly anybody can read but whose letters spell Latin words. */
const DISGUISED = /[\u0262\u026a\u0274\u0280\u028f\u0299\u029c\u029f\u1d00-\u1d22\ua730\ua731\ua7af\p{Script=Cherokee}\p{Script=Lisu}\p{Script=Canadian_Aboriginal}]/u
/** Nothing to see, although some of them count as letters. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Default_Ignorable_Code_Point}\u2800]/u
/** An emoji can be made of several, held together by such characters. */
const EMOJI = new RegExp('\\p{RGI_Emoji}', 'gv')

/** "Support drone" and "wallet inspector" are fine in a game. These are not. */
const PRETENDS = words(
  'ploot', 'collector\\W?crypt', 'solflare', 'metamask', 'official(?:ly)?', 'admins?', 'administrators?', 'moderators?',
  '(?:contact|ask|message|email|call|customer|live|tech(?:nical)?|our) support', 'support (?:team|staff|chat|desk|ticket|agent|line)', 'help ?desk',
  '(?:team|staff|owners?|founders?|makers?|dev(?:eloper)?s?) (?:of|behind) (?:this|our) (?:site|web ?site|platform|launch ?pad)',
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

/** Without emoji, some of which are held together by invisible characters. */
const readable = (raw: string) => raw.replace(EMOJI, ' ').normalize('NFKC')
/** Without accents. */
const bare = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '')

/** Text that is not what it looks like. */
function disguise(raw: string): string | null {
  const text = raw.replace(EMOJI, ' ')
  if (HIDDEN.test(text)) return 'It has invisible characters in it. Type it again by hand.'
  if (DISGUISED.test(text)) return 'Use normal letters.'
  return MIXED.test(text.normalize('NFKC')) ? 'Write each word in one alphabet.' : null
}

/** Text that sounds like this site or like a wallet. */
export function pretence(raw: string): string | null {
  const plain = bare(readable(raw))
  const spaced = plain.replace(/[^\p{L}\p{N}]+/gu, ' ')
  const readings = [
    plain,
    plain.replace(/[013457]/g, (c) => DIGITS[c]!),
    // connect_your_wallet, off-icial and o f f i c i a l
    spaced,
    plain.replace(/(?<=\p{L})[^\p{L}\p{N}\s]+(?=\p{L})/gu, ''),
    spaced.replace(/(?<![\p{L}\p{N}])\p{L}(?: \p{L}(?![\p{L}\p{N}])){3,}/gu, (w) => w.replaceAll(' ', '')),
  ]
  for (const t of readings) {
    const us = PRETENDS.exec(t)?.[0]
    if (us) return `Leave out “${us}”. Players could think that it comes from us.`
    const wallet = WALLET.exec(t)?.[0]
    if (wallet) return `Leave out “${wallet}”. It sounds like a message from a wallet.`
  }
  return wordsOfName(shapes(raw, ' ')).some((w) => ONLY_OUR_NAME.test(w)) ? `Leave out the name of ${BRAND.name}, also in other letters. Players could think that it comes from us.` : null
}

const NO_ADDRESS = 'Leave out addresses of coins and wallets. The page shows the right ones by itself.'

/** Text that leads somewhere else. */
function lead(raw: string): string | null {
  const text = readable(raw)
  if (ON_CHAIN.test(text)) return NO_ADDRESS
  if (ADDRESS.test(text) || ADDRESS.test(bare(text))) return 'Leave out web addresses, and put a space after every full stop. Links belong to the coin.'
  return HANDLE.test(text) ? 'Leave out names that start with @. Links belong to the coin.' : null
}

/** What is wrong with a line, as a sentence for the creator, or null. */
export function textProblem(raw: string): string | null {
  const wrong = disguise(raw) ?? lead(raw)
  if (wrong) return wrong
  const name = strictFranchisesIn(readable(raw))[0]
  return name ? `“${name}” belongs to someone else. Use your own words.` : pretence(raw)
}

/** Letters and signs that pass for one of the letters of this site's name and that nothing above turns into it. The first of each pair is the letter. */
const SHAPES = new Map([
  'tтτ†ƭʈŧ₮ⲧҭㄒㅜ丅⊤⟙✝☨☂7', 'lʟ£₤ㄥ乚ㄴ∟⅃ᒪᏞⅬ',
  'c¢₵©ȼƈɔↄсϹϲⲥᑕ匚⊂⟨〈ҫ', 'oøɵσοоօ๏ㄖ〇口ロㅇ○◯●◉◎☉⊙⊚⊛⦿◌∅⍟⏣°ᓍⲟ', 'iıɩɨɪ¡!łιіӏاǀ∣│┃ㅣ丨℩ᓰⲓ', 'nɲŋƞηΝпռոɳ₦几∩ᑎᘉⲛ', 'pρрքƥꝑ₱℘卩þᑭᕵⲣ',
].flatMap(([letter, ...shapes]) => shapes.map((s): [string, string] => [s, letter!])))
/** Letters in a box or a circle, and those that flags are made of. */
const BOXES = [0x1f150, 0x1f170, 0x1f1e6]
const shape = (s: string) => { const c = s.codePointAt(0)!, box = BOXES.find((b) => c >= b && c < b + 26); return box === undefined ? SHAPES.get(s) ?? SHAPES.get(s.toLowerCase()) ?? s : String.fromCharCode(97 + c - box) }
/** A text the way it looks from far away. picture: what an emoji stands for. The letters are read before and after they are made plain, because some change their shape in between. */
const shapes = (raw: string, picture: string) => [...bare([...raw].map(shape).join('').replace(EMOJI, picture).normalize('NFKC')).toLowerCase()].map(shape).join('')
/** The name of this site in other letters: PL00T, PIOOT, Plooot. */
const LOOKS: Record<string, string> = { a: '[a4]', c: '[ckq]', e: '[e3]', i: '[i1ly|]', l: '[l1i|]', o: '[o0]', s: '[s5z]', t: '[t7]' }
const US = [...BRAND.name.toLowerCase()].map((c) => `${LOOKS[c] ?? c}+`).join('')
/** Words that end in p, without it: "DropLoot" and "TopLoot" speak of loot. */
const BEFORE_LOOT = 'dro|to|po|sto|sho|cro|ho|co|mo|dee|kee|slee|shee|swee|cree|jee|pum|jum|dum|bum|cam|lam|ram|stam|swam|tram|shi|chi|cli|fli|tri|gri|sli|whi|zi|ri|ti|vi|ma|ca|ra|tra|sna|swa|wra|cla|sla|za|loo|hoo|scoo|troo|coo|u|cu|sou|grou|ste|re|pre|hel|shar|war|har|cor|scal|gul'
/** A dog that lies flat does a sploot. */
const OUR_NAME = new RegExp(`(?<!s|(?:^|[^a-z])(?:${BEFORE_LOOT}))${US}`), ONLY_OUR_NAME = new RegExp(`^${US}[sz]?$`)
/** The same with two letters that changed places: Lpoot, Ploto. */
const SWAPPED = new Set([...BRAND.name.slice(1)].map((c, i) => (BRAND.name.slice(0, i) + c + BRAND.name[i] + BRAND.name.slice(i + 2)).toLowerCase()))
const OUR_COIN = /(?<![\p{L}\p{N}])(?:(?:plat+form|site|web ?site|launch ?pad)(?:['’]?s)? (?:(?:own|official|native|main) )?(?:coin|token)s?|(?:coin|token) (?:of|for|by|from) (?:this|our|the(?! \p{L}+ \p{L})) (?:whole |entire )?(?:plat+form|site|web ?site|launch ?pad))(?![\p{L}\p{N}])/iu
/** A name that is nothing but this. */
const JUST_OURS = /^[^\p{L}\p{N}]*(?:(?:the|our|this|your) )?(?:own|official|native|main|pinned) (?:coin|token)s?[^\p{L}\p{N}]*$/iu
/** The sign that only our coin has in the lists. */
const PIN = /[\u{1F4CC}\u{1F4CD}\u{1F588}]/u
const wordsOfName = (text: string) => text.split(/[^\p{L}\p{N}|]+/u).filter(Boolean)

/** Whether a name or a ticker could be taken for the coin of this site, also with other letters or cut into pieces. */
export function soundsLikeUs(raw: string): boolean {
  const plain = bare(readable(raw)).toLowerCase()
  // A picture can be nothing or a round letter: Pl🪙🪙t.
  return OUR_COIN.test(plain) || JUST_OURS.test(plain) || [plain, shapes(raw, ' '), shapes(raw, 'o'), shapes(raw.replace(/(?<=\p{Ll})(?=\p{Lu})/gu, ' '), ' ')].some((text) => {
    const parts = wordsOfName(text)
    // "Pl Oot" and "p l o o t", but not the end of one word and the start of the next, like in "Deep Loot".
    const pieces = parts.flatMap((_, i) => [2, 3, 4, 5, 6].map((n) => parts.slice(i, i + n).join('')))
    return parts.some((w) => OUR_NAME.test(w) || SWAPPED.has(w)) || pieces.some((w) => ONLY_OUR_NAME.test(w))
  })
}

const OUR_WORD = new RegExp(`(?<![\\p{L}\\p{N}])${BRAND.name}(?:['’]s)?(?![\\p{L}\\p{N}])`, 'giu')
const NOT_YOURS = `It sounds like the coin of ${BRAND.name} itself. Pick another one.`
/** The name or the ticker of a new coin. ours: the wallet that launches it belongs to the owner of this site. */
export const nameProblem = (raw: string, ours = false) => (ours ? null : PIN.test(raw) ? `Leave out the pin. It marks the coin of ${BRAND.name} itself.` : soundsLikeUs(raw) ? NOT_YOURS : null) ?? coinProblem(raw, ours)

/** The same for the name and the description of a coin. They may have a web address in them, and a coin may call itself the official one. Only the owner's own coin may carry the name of this site. */
export function coinProblem(raw: string, ours = false): string | null {
  const line = raw.replace(/\r?\n/g, ' ')
  const text = ours ? line.replace(OUR_WORD, ' ') : line
  if (ON_CHAIN.test(readable(text))) return NO_ADDRESS
  if (SHORTENED.test(raw)) return 'It looks like the address of a coin.'
  const claim = ours ? undefined : OUR_COIN.exec(bare(readable(text)))?.[0]
  // Platform coins, more than one of them, are things to pick up in a game.
  if (claim && !/s$/i.test(claim)) return `Leave out “${claim}”. Players could take it for the coin of ${BRAND.name} itself.`
  return disguise(text) ?? pretence(text.replace(/official/gi, ''))
}

/** The same for a bug that a player describes. Everybody can read it on the game page, but it may name whatever it wants. */
export function reportProblem(raw: string): string | null {
  const text = raw.replace(/\n/g, ' ')
  return disguise(text) ?? lead(text) ?? pretence(text)
}

/** Crash reports are full of code, where "ctx.run" is no address. */
const LINK = /:\/\/|(?<![\p{L}\p{N}])www\.|[\p{L}\p{N}]\.(?:com|net|org|io|xyz|app|gg|fun|me|co|ai|link|site|online|top|pro|live|finance|cash|money|vip|club|info|ru|cn|sol)(?![\p{L}\p{N}])/iu
/** Whether the words of a crash can stand on the game page. Anybody can send one. */
export const crashIsPublic = (raw: string) => { const text = raw.replace(/\n/g, ' '); return !disguise(text) && !LINK.test(readable(text)) && !pretence(text) }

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
export const linesOf = (e: Economy): [string, string][] => [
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
