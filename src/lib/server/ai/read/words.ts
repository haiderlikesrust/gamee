// The small tools behind reading a rule: numbers the way people write them, and a
// sentence that remembers which of its words have been understood. Languages are
// English, Spanish, French, German and Portuguese, without accents and in lower case.

/** Lower case without accents, one letter for one letter, so that a place in it is the same place in the original. */
/** Every number in a text, also "10th". */
export const numbersIn = (low: string) => [...low.matchAll(new RegExp(`(?<![a-z0-9~.,])${NUM_AT}|(\\d+)(?:st|nd|rd|th)(?![a-z])`, 'g'))].map((m) => ({ at: m.index, end: m.index + m[0].length, n: toNumber(m[1] ?? m[2]) }))
export const flat = (s: string) => [...s].map((c) => { const d = c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return c === 'ß' ? 's' : c === '’' || c === '‘' ? "'" : /[“”„«»]/.test(c) ? '"' : d.length === c.length ? d : c }).join('')

/** How people type on a phone. */
export const CHAT: Record<string, string> = {
  u: 'you', ur: 'your', urself: 'yourself', yourslf: 'yourself', themselfs: 'themselves', ppl: 'people', pls: 'please', plz: 'please', til: 'until', till: 'until', cos: 'because', cuz: 'because', coz: 'because', bc: 'because', thru: 'through', b4: 'before', smth: 'something', tho: 'though', lvl: 'level', lvls: 'levels',
  wanna: 'want to', gonna: 'going to', gotta: 'have to', gimme: 'give me', lemme: 'let me',
}
const CHAT_IN_A_RULE: Record<string, string> = {
  ...CHAT, wen: 'when', whn: 'when', whenevr: 'whenever', dmg: 'damage', evry: 'every', evryone: 'everyone', every1: 'everyone', evrybody: 'everybody', evrytime: 'every time', everytime: 'every time', eachtime: 'each time', some1: 'someone', sum1: 'someone', sm1: 'someone', sme1: 'someone', any1: 'anyone',
  enmy: 'enemy', enmys: 'enemies', enmies: 'enemies', sth: 'something', smthn: 'something', smthing: 'something', recieve: 'receive', recieves: 'receives', recive: 'receive', coinz: 'coins', coinss: 'coins', pplz: 'people', peeps: 'people', nite: 'night', nites: 'nights', tonite: 'tonight', ull: 'you will', youll: 'you will', ure: 'you are', youre: 'you are', theyre: 'they are', yr: 'your', urs: 'yours', dont: 'do not', doesnt: 'does not', didnt: 'did not', wont: 'will not', cant: 'can not',
  plyr: 'player', plyrs: 'players', lvled: 'leveled', q: 'que', xq: 'porque',
}
/** One letter that is a word, when it stands between two others. Never "press R" or "W A S D". */
const LETTERS: [RegExp, string][] = [
  [/(?<![\p{L}\p{N}])w\/o(?![\p{L}\p{N}])/giu, 'without'], [/(?<![\p{L}\p{N}])w\/(?= ?\p{L})/giu, 'with '], [/(?<![\p{L}\p{N}])(?:ur|your|youre)(?= (?:paid|rewarded|given|getting|gonna|going to|owed|under|faster than|quicker than|not|still|too|done|able)(?![\p{L}]))/giu, 'you are'], [/(?<![\p{L}\p{N}])a other(?![\p{L}])/giu, 'another'],
  // "Enemys", "trophys"
  [/(?<=\p{L}[^aeiouAEIOU\P{L}])ys(?![\p{L}\p{N}])/gu, 'ies'],
  [/(?<=(?<!\b(?:ma|mal|mach|noch|bau|wie)) )(?<=[\p{L}\p{N}] )n(?= (?:u|[\p{L}\p{N}]{2,})(?![\p{L}\p{N}]))/gu, 'and'], [/(?<=[\p{L}\p{N}]{2} )w(?= (?!a s\b)[\p{L}\p{N}]+)/gu, 'with'], [/(?<=[\p{L}]{2} )r(?= [\p{L}]{2,})/gu, 'are'],
  // "100 coins 4 a flawless wave"
  [/(?<=(?:coins?|tokens?|\$[A-Z]+) )4(?= (?:a|an|the|every|each|any|all|your|ur|\p{L}+ing)\b)/giu, 'for'],
]
/** Written out, because players read these words too. What stands in quotes stays as it is. */
export const writtenOut = (s: string) => s.split(/("[^"]*"|“[^”]*”)/).map((part, i) => (i % 2 ? part : LETTERS.reduce((t, [re, word]) => t.replace(re, word), part).replace(/[\p{L}\p{N}'’]+/gu, (w) => CHAT_IN_A_RULE[w.toLowerCase()] ?? w))).join('')

// ---- Numbers -------------------------------------------------------------------

/** English numbers that can stand in a longer one: "three hundred and fifty". */
const PLAIN: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000, million: 1e6,
}
const COUNT: Record<string, number> = {
  a: 1, an: 1, ...PLAIN,
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, veinte: 20, treinta: 30, cien: 100, mil: 1000,
  une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10, vingt: 20, trente: 30, cent: 100, mille: 1000,
  ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, funf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwanzig: 20, dreissig: 30, dreisig: 30, hundert: 100, tausend: 1000,
  um: 1, uma: 1, dois: 2, duas: 2, quatro: 4, sete: 7, oito: 8, nove: 9, dez: 10, vinte: 20, trinta: 30, cem: 100,
}
const ORDINAL: Record<string, number> = {
  second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, twentieth: 20,
  segunda: 2, segundo: 2, tercer: 3, tercera: 3, cuarta: 4, quinta: 5, quinto: 5, decima: 10, deuxieme: 2, troisieme: 3, quatrieme: 4, cinquieme: 5, dixieme: 10,
  zweite: 2, dritte: 3, vierte: 4, funfte: 5, zehnte: 10, terceira: 3, terceiro: 3, quarta: 4,
}
const DIGIT = Object.keys(PLAIN).slice(0, -3).sort((a, b) => b.length - a.length).join('|'), SCALE = 'hundred|thousand|million'
/** "twenty five", "three hundred", "a hundred and fifty thousand" */
const LONG = `(?:(?:(?:a|${DIGIT}) (?:${SCALE})|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](?:one|two|three|four|five|six|seven|eight|nine)(?: (?:${SCALE}))?)(?: (?:and )?(?:${DIGIT})(?![\\da-z]))*(?: (?:${SCALE}))?)`
const WORD = Object.keys(COUNT).sort((a, b) => b.length - a.length).join('|')
/** One number, as a group that toNumber() reads. */
export const NUM = `(\\d[\\d.,']*\\d ?(?:k|m|mil|millions?|millones|milhoes|mio|millionen|thousand|tausend|mille)?|\\d+ ?(?:k|m|mil|millions?|millones|milhoes|mio|millionen|thousand|tausend|mille)?|half a million|${LONG}|(?:a |one |un |ein )?(?:hundred|thousand|million)|${WORD})(?![a-z0-9])`
/** The same, when its unit can follow at once, as in "3x" and "30min". */
export const NUM_AT = NUM.replace('(?![a-z0-9])', '')
export const NTH = `(\\d+)(?:st|nd|rd|th|er|e|a|o|te|ste)?|(${Object.keys(ORDINAL).join('|')})`

/** "5k", "1.5m", "10,000", "10.000", "1,5 mio" and "ten". */
export function toNumber(s: string | undefined): number {
  if (!s) return NaN
  const t = s.trim()
  if (t === 'half a million') return 500_000
  const big = /^(?:a |one |un |ein )?(hundred|thousand|million)$/.exec(t)
  if (big) return { hundred: 100, thousand: 1000, million: 1e6 }[big[1]!]!
  if (t in COUNT) return COUNT[t]!
  const parts = t.split(/[ -]+/).filter((w) => w !== 'and')
  if (parts.length > 1 && parts.every((w) => w === 'a' || w in PLAIN)) {
    let [all, some] = [0, 0]
    for (const w of parts) { const n = w === 'a' ? 1 : PLAIN[w]!; if (n === 100) some = Math.max(some, 1) * 100; else if (n > 100) { all += Math.max(some, 1) * n; some = 0 } else some += n }
    return all + some
  }
  const m = /^([\d.,']+) ?([a-z]*)$/.exec(t)
  if (!m) return NaN
  const scale = !m[2] ? 1 : /^(?:k|mil|mille|thousand|tausend)$/.test(m[2]) ? 1000 : 1e6
  let digits = m[1]!.replace(/'/g, '')
  // Groups of three are thousands, whatever sign is between them. Anything else is a decimal.
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(digits) && scale === 1) digits = digits.replace(/[.,]/g, '')
  else if (/^\d{1,3}(?:,\d{3})+\.\d+$/.test(digits)) digits = digits.replace(/,/g, '')
  else digits = digits.replace(',', '.')
  return Math.round(Number(digits) * scale * 1000) / 1000
}
export const toNth = (digits: string | undefined, word: string | undefined) => (digits ? Number(digits) : ORDINAL[word ?? ''] ?? NaN)

// ---- Hindi in our letters ---------------------------------------------------------

/** Many write it like that: "har kill pe 10 coins milte hai", "jo boss ko maare usko 500 coins milenge". */
const HINDI = /(?<![a-z])(?:hain?|mil(?:ega|enge|te|ta|ti)|kar(?:ne|na|o|ega)|maar(?:ne|na|o|e|ega)|jeet(?:ne|na|o|e|ega|enge)|jisme|mujhe|yaar|bhai|banao|chahiye|nahi|usko|sabse|wal[ae]|aur|kuch|hua|agar|apn[ae])(?![a-z])/g
const HINDI_SMALL = /(?<![a-z])(?:har|jo|pe|par|ko|ka|ki|ke|to|ho|se|ne|jab)(?![a-z])/g, EACH_ONE_PE = /(?<![a-z])har (?:[a-z]+ ){1,3}(?:pe|par)(?![a-z])/
/** Only the small words that hold such a sentence together, letter for letter as long as before. The words for what players do stay as they are. */
const IN_ENGLISH: [RegExp, string][] = [
  [/(?<![a-z])(?:roz ka|roz ke|har din)(?![a-z])/g, 'daily'], [/(?<![a-z])roz(?![a-z])/g, 'day'], [/(?<![a-z])sabse(?: (?:zyada|jyada))?(?![a-z])/g, 'best'], [/(?<![a-z])har(?![a-z])/g, 'per'], [/(?<![a-z])(?:jab|agar|jo)(?![a-z])/g, 'if'], [/(?<![a-z])aur(?![a-z])/g, 'and'],
  [/(?<![a-z])(?:pe|par|to)(?= +\d)/g, '='], [/(?<![a-z])maar(?:ne|na|o|e)(?![a-z])/g, 'kill'], [/(?<![a-z])jeet(?:ne|na|o|e)(?![a-z])/g, 'win'], [/(?<![a-z])(?:kar(?:ne|na|o|e)|usko|unko|wal[ae](?: ko)?|ko|ka|ki|ke|ne)(?![a-z])/g, ''],
]
export function isHindi(low: string): boolean {
  const [some, small] = [HINDI, HINDI_SMALL].map((re) => new Set(low.match(re) ?? []).size) as [number, number]
  return EACH_ONE_PE.test(low) || (some > 0 && some + small > 1)
}
export function hindi(low: string): string {
  return isHindi(low) ? IN_ENGLISH.reduce((s, [re, by]) => s.replace(re, (m) => by.slice(0, m.length).padEnd(m.length)), low) : low
}

// ---- A sentence and what is left of it --------------------------------------------

const MINUS = '§'
const cache = new Map<string, RegExp>()
/** Whole words only. */
function regex(pattern: string) {
  let re = cache.get(pattern)
  if (!re) cache.set(pattern, re = new RegExp(`(?<![a-z0-9~])(?:${pattern})(?![a-z0-9~])`))
  return re
}

/** Part of a sentence. What a pattern takes is gone for the next one, so in the end only the words nobody understood are left. */
export class Clause {
  readonly raw: string
  low: string
  constructor(raw: string, low = flat(raw)) { this.raw = raw; this.low = low }
  static of(raw: string) {
    // Text in quotes is said by somebody and must not be read as a part of the rule.
    // A minus must not get lost, or "-50 points" would give points.
    const low = hindi(flat(raw)).replace(/[-–](?=\d)|−/g, MINUS).replace(/"[^"]+"|(?<=^|[\s:(])'[^']{2,}'(?=$|[\s.,;!?)])/g, (q) => '~'.repeat(q.length))
    return new Clause(raw, low)
  }
  has(pattern: string) { return regex(pattern).test(this.low) }
  take(pattern: string): RegExpExecArray | null {
    const m = regex(pattern).exec(this.low)
    if (m) this.low = this.low.slice(0, m.index) + ' '.repeat(m[0].length) + this.low.slice(m.index + m[0].length)
    return m
  }
  /** Removes everything a pattern matches. */
  drop(pattern: string) { while (this.take(pattern)); return this }
  slice(from: number, to?: number) { return new Clause(this.raw.slice(from, to), this.low.slice(from, to)) }
  copy() { return new Clause(this.raw, this.low) }
  /** What was written at the place of a match, as it was written. */
  original(m: RegExpExecArray, part = m[0]) { const at = m.index + m[0].indexOf(part); return this.raw.slice(at, at + part.length) }
  /** Text in quotes, without them. */
  quoted(): string | null { const m = /~+/.exec(this.low); if (!m) return null; this.low = this.low.slice(0, m.index) + ' '.repeat(m[0].length) + this.low.slice(m.index + m[0].length); return this.raw.slice(m.index + 1, m.index + m[0].length - 1).trim() }
  words() { return this.low.match(/[a-z0-9~$%§]+/g) ?? [] }
  /** Words that say something and that nobody has understood. */
  left(ignore: ReadonlySet<string>) { return this.words().filter((w) => !ignore.has(w)) }
  /** The creator's own words, ready to stand in a sentence. The minus of a number stays, an "and" at the end does not. */
  text() { return this.raw.replace(/\s+/g, ' ').replace(/^(?:[\s.,;:!?=>]|-(?!\d))+|[\s.,;:!?=>-]+$/g, '').replace(/\s+(?:and|then|y|et|und|e)$/i, '') }
}

export const setOf = (...lists: string[]) => new Set(lists.join(' ').split(/\s+/))

/** Words for people, and small words that carry nothing. */
export const PEOPLE = 'someone somebody anyone anybody everyone everybody player players person people user users they them he him she her you we i me us it one who that '
  + 'alguien quien quienes jugador jugadores jugadora el ella ellos usted le les lo se me quelqu quelqu\'un quiconque joueur joueurs joueuse il elle ils on lui leur qui jemand jeder jede jeden wer spieler spielern spielerin er sie ihm ihr ihnen man du tu alguem quem jogador jogadores jogadora ele ela eles voce lhe'
export const SMALL = 'a an the this that these those his their your our my its is are was be been being has have had does do did to of in on at by with for from as so also just please then and will would should can could may must '
  + 'un una unos unas la las los su sus al del de en con por para que y o es esta ha han ser sea este esta tambien entonces por favor une des du d l le son sa ses au aux dans avec pour par et est a ont etre soit cette ce alors ein eine einen einem einer der die das den dem des sein seine seinen ihre ihren im am zu zum zur mit fur von vom und ist hat haben wird werden auch dann bitte es um uma uns umas o os as seu sua seus na nos nas do da dos das com e foi entao tambem'
