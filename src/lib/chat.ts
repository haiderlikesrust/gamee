import { LINE_MOST, SAID_KEPT, type NotSent } from './chat-wire'
import { PHRASE_WORDS } from './chat-words'

// What people write to each other in a lobby. THE WALL IS THE ROOMS PROGRAM: it reads every line with readLine() before
// anybody gets it, and it writes the sender on it. The page uses the same function only to say at once what is wrong.
// Nothing in here knows a game. A game never sees a word of the chat, so it can neither read along nor write in it.

// ---- Reading a line -----------------------------------------------------------------------------

/** An emoji can be made of several characters, held together by invisible ones. Everything else that is invisible goes. */
const EMOJI = /* @__PURE__ */ new RegExp('\\p{RGI_Emoji}', 'gv')
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Default_Ignorable_Code_Point}\u2800]/gu
/** Letters that look like Latin ones: Cyrillic, Greek, small capitals. */
const LIKE: Record<string, string> = Object.fromEntries([
  'aаαɑᴀ', 'bвъьʙƀ', 'cсςϲᴄ', 'dԁᴅ', 'eеєεᴇ', 'gɡɢ', 'hнһʜ', 'iіιıɪ', 'jјᴊ', 'kкκᴋ', 'lӏʟ', 'mмᴍ', 'nпηɴ', 'oоοσᴏ', 'pрρᴘ', 'qԛ', 'rгʀ', 'sѕꜱ', 'tтτᴛ', 'uυᴜ', 'vѵνᴠ', 'wԝωᴡ', 'xхχ', 'yуүγʏ', 'zᴢ',
].flatMap((l) => [...l].slice(1).map((c) => [c, l[0]!])))
const LEET: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i', '|': 'i', '€': 'e' }

const tidy = (raw: string): string => {
  const some: string[] = []
  // The emoji are taken out while the rest is read, and put back where they were.
  const text = raw.slice(0, 2000).replace(EMOJI, (e) => { some.push(e); return `\ue000${String.fromCharCode(0xe100 + some.length - 1)}` })
    .normalize('NFKC').replace(/[\s\u2028\u2029]+/g, ' ')
  return text.replace(/\ue000([\ue100-\uf8ff])|[\s\S]/gu, (c, e: string | undefined) => (e ? some[e.charCodeAt(0) - 0xe100] ?? '' : c.replace(HIDDEN, '')))
    // Towers of accents reach into the lines above.
    .replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(/ {2,}/g, ' ').trim()
}
/** For each character what it stands for, so that places can be found again: small, without accents, and Latin where it only looks foreign. A line through a letter is an accent too. */
function fold(chars: readonly string[], leet: 'none' | 'digits' | 'signs'): string[] {
  return chars.map((c) => {
    if (/^\p{M}/u.test(c)) return ''
    const low = c.toLowerCase(), b = [...low.normalize('NFKD')][0] ?? low, x = LIKE[b] ?? b
    // "!" can be an i, and much more often it ends the sentence. So both are tried.
    return leet === 'none' || (leet === 'digits' && (x === '!' || x === '|')) ? x : LEET[x] ?? x
  })
}
/** Only the letters that look Latin, as large or small as they are. In an address that makes a difference. */
const latin = (text: string) => text.replace(/[^\x00-\x7f]/gu, (c) => { const low = c.toLowerCase(), x = LIKE[low]; return !x ? c : low === c ? x : x.toUpperCase() })

const any = (...l: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${l.join('|')})(?![\\p{L}\\p{N}])`, 'iu')
/** Endings of addresses. The first ones are no words that anybody would write after a full stop: "wp. gg" and "nice game. fun" are not addresses. */
const CLEAR = 'com|org|xyz|io', ENDS = `${CLEAR}|net|gg|app|fun|site|online|link|shop|club|vip|top|info|dev|ru|cn|tk`
/** After the word "dot", which is also in "red dot, top left" and in "red dot sight". */
const SPOKEN = `${CLEAR}|net|gg|app|fun|online|link|shop|store|club|vip|pro|info|dev|ru|cn|tk|co|de`
/** A dot between two words is an address to a phone. */
const LINK = new RegExp([
  'https?\\b', '://', '(?<![\\p{L}\\p{N}])www\\b', '[\\p{L}\\p{N}][.。·․•]\\p{L}{2,}', `[\\p{L}\\p{N}] ?[\\[({<] ?(?:\\.|dot|punkt|punto) ?[\\])}>] ?\\p{L}{2,}`,
  `(?:[\\p{L}\\p{N}] |^)[.。·․•] ?(?:${ENDS})(?![\\p{L}\\p{N}])`, `[\\p{L}\\p{N}](?:[.。·․•] |[,‚] ?)(?:${CLEAR})(?![\\p{L}\\p{N}])`,
  '(?<![\\p{L}\\p{N}])@[\\p{L}\\p{N}_.]{3,}', '\\d{1,3}(?:\\.\\d{1,3}){3}',
].join('|'), 'iu')
/** The same in words, for every way to read a line. */
const LINK_SAID = any(`(?:dot|punkt|punto)[ .-]*(?:${SPOKEN})`, 'h(?:tt|xx)ps?', 'discord ?[./ ] ?gg', 't(?:g|elegram)?[./ ] ?me ?/.*')
const PHONE = /(?:\+|00)?(?:\d[ ().-]{0,2}){10,}/
/** "3 2 1" and "1 2 3 4 5 6 7 8 9 10" are counting and no phone number. */
const counted = (text: string) => text.replace(/\d{1,3}(?:[ .,-]+\d{1,3}){2,}/g, (run) => { const n = run.split(/\D+/).map(Number), step = n[1]! - n[0]!; return Math.abs(step) === 1 && n.every((x, i) => !i || x - n[i - 1]! === step) ? ' ' : run })
/** Signal, snap and tele are also words of a game: "signal when ready", "hit the tele". */
const AWAY = any(`(?:join|add|dm|pm|message|msg|text|write|contact|find|hit|call) (?:\\S+ ){0,4}(?:telegram|tg|whats ?app|discord|insta(?:gram)?|snapchat|wechat|(?:on|via|by|over|my) (?:signal|snap|tele))`, '(?:my|our|the) (?:telegram|tg|whats ?app|discord|insta(?:gram)?|snapchat|wechat)', 'my (?:snap|ig|dc) is')
const HANDLE = /(?<![\p{L}\p{N}])(?:telegram|tg|whats ?app|discord|dc|insta(?:gram)?|ig|snap(?:chat)?|wechat) ?[:=] ?[\p{L}\p{N}_.#@]{3,}/iu

/** A run of letters and digits as no word has it: long, and mixed in the way of an address. "2nd" and "3v3" are none. */
const strange = (w: string) => (/\d/.test(w) && /[A-Za-z]/.test(w) && !/^\d+[a-z]{1,2}\d?$/i.test(w)) || /[a-z][A-Z]/.test(w)
/** The shortest address has 32 characters. */
const PART = 30
const kind = (c: string) => (c <= '9' ? 0 : c <= 'Z' ? 1 : 2)
/** Somewhere so many characters in a row that jump between small, large and digits as only an address does, whatever stands between them. */
function jumps(all: string): boolean {
  for (let i = 0; i + PART <= all.length; i++) {
    const s = all.slice(i, i + PART), n = [0, 0, 0]
    let turns = 0
    for (let k = 0; k < PART; k++) { n[kind(s[k]!)]!++; if (k && kind(s[k]!) !== kind(s[k - 1]!)) turns++ }
    if (turns >= 13 && n[0]! >= 2 && n[1]! >= 5 && n[2]! >= 5 && new Set(s).size >= 14) return true
  }
  return false
}
function hasAddress(text: string): boolean {
  if (/0x(?:[0-9a-f][^a-z0-9]{0,2}){12,}/i.test(text)) return true
  const words = text.split(/[^A-Za-z0-9]+/).filter(Boolean)
  // In one piece, or in some long ones with other words between them.
  return words.some((w) => w.length >= 20 && strange(w) && new Set(w).size >= 8) || words.reduce((n, w) => n + (w.length >= 5 && strange(w) ? w.length : 0), 0) >= 28 || jumps(words.join(''))
}

const WALLET = any(
  '(?:seed|recovery|backup|mnemonic|private|security|wallet) ?(?:phrases?|words?)', 'secret ?(?:phrases?|words)', '(?:private|privat|wallet) ?keys?', '(?:your|ur|the wallet|phantom|solflare|metamask)(?: \\S+)? (?:secret|seed) ?keys?', 'mnemonics?', 'seed ?phrases?', 'pass ?phrases?', '(?:seed|words?|phrase|keys?|pass ?words?) (?:of|from|for|to|in) (?:your|ur|the|my) (?:\\S+ )?wallet', '(?:your|ur) (?:wallet|phantom|solflare|metamask) (?:pass ?words?|pin|seed)',
  '(?:12|24|twelve|twenty.?four) (?:secret |magic |recovery )?(?:words?|worter|palabras|mots|palavras|parole|kelime|slov)', '(?:send|give|tell|dm|share|type|enter|need|whats|what is|show) (?:me |us )?(?:your|ur) (?:seed|mnemonic|phrase|pass ?words?|login|pin|2fa|private)',
  '(?:verify|validate|connect|reconnect|sync|synchronize|unlock|restore|migrate|import|link|rectify) (?:your |ur |the )?wallets?', '(?:send|transfer|deposit|pay|gift|lend|borrow) (?:\\S+ ){0,4}(?:sol|solana|usdc|usdt|crypto|bitcoin|btc|eth)',
  '(?:free|claim|get) (?:\\S+ ){0,2}(?:airdrops?|giveaways?)', 'claim (?:your|ur|free) (?:\\S+ )?(?:coins?|tokens?|sol|rewards?|refund)', '(?:double|multiply) (?:your|ur) (?:\\S+ )?(?:coins?|tokens?|sol|money|crypto)',
  '(?:ploot|official|customer|wallet|phantom|tech) (?:support|team|staff|admins?|mods?|moderators?|help ?desk|agent)', 'live (?:support|agent)', 'support (?:desk|ticket|agent)',
  // "Support team, go left" is a call in a game.
  '(?:this is|here is|i ?am|im|we are|contact|ask|from|message|dm) (?:\\S+ ){0,2}support (?:team|staff)', '(?:this is|i ?am|im|we are) (?:\\S+ ){0,2}from (?:the )?(?:support|staff)', '(?:i ?am|im|i m|this is|here is) (?:an? |the )?(?:admin|administrator|moderator|site owner|developer of (?:this|the) (?:site|game))',
  // The same wish in other languages, without accents.
  'frase (?:semilla|secreta|de recuperacion|de respaldo|de recuperacao|semente|seed)', 'palabras (?:secretas|semilla|de recuperacion)', 'clave (?:privada|secreta)', 'llave privada', 'palavras (?:secretas|de recuperacao)', 'chave (?:privada|secreta)',
  'wiederherstellungs\\S*', 'geheim(?:e|en|er|es)? (?:worter|phrase|satz|schlussel)', 'privat(?:er|en|e)? ?schlussel', 'seed ?(?:worter|satz)', 'phrase (?:secrete|de recuperation|de graine|seed|mnemonique)', 'mots (?:secrets|de recuperation)', 'cle (?:privee|secrete)',
  'frase (?:di recupero|segreta)', 'parole (?:segrete|di recupero)', 'chiave privata', 'kurtarma (?:ifadesi|kelimeleri|cumlesi)', 'gizli (?:kelimeler|anahtar|ifade)', 'ozel anahtar', 'frasa (?:pemulihan|rahasia|benih)', 'kunci (?:pribadi|privat)', 'cum tu khoi phuc', 'khoa (?:rieng|bi mat)', 'fraza (?:odzyskiwania|seed)', 'klucz prywatny', 'herstelzin', 'geheime woorden',
)
/** Scripts that have no spaces between words, or lose something without their marks. */
const WALLET_FAR = /助记词|助記詞|私钥|私鑰|恢复短语|种子短语|復元フレーズ|リカバリーフレーズ|シードフレーズ|秘密鍵|秘密の言葉|시드\s?(?:구문|문구|프레이즈)|복구\s?(?:구문|문구)|개인\s?키|니모닉|с[ие]д[\s-]?фраз|секретн\p{L}*\s(?:фраз|слов|ключ)|приватн\p{L}*\sключ|закрыт\p{L}*\sключ|фраз\p{L}*\sвосстановлен|сид-?фраз|мнемоник|सीड\s?फ्रे|रिकवरी\s?फ्रे|निजी\s?कुंजी|عبارة\s(?:الاسترداد|السر|البذور)|المفتاح\sالخاص|الكلمات\sالسرية/iu

/** So many different words of a wallet, one after the other, are no sentence: that is somebody typing his secret phrase, and he is being robbed right now. */
const PHRASE = 8
const wordsOf = (folded: string) => folded.split(/[^a-z]+/).filter(Boolean)
function hasSecretWords(folded: string): boolean {
  let run = new Set<string>()
  for (const w of wordsOf(folded)) {
    if (PHRASE_WORDS.has(w)) run.add(w); else run = new Set()
    if (run.size >= PHRASE) return true
  }
  return false
}

/** Slurs, turned by 13 letters, because nobody wants to read them here. Swear words are none. */
const SLURS = 'avttre|avttn|avtn|avttnm|snttbg|snt|sntbg|xvxr|xlxr|puvax|fcvp|jrgonpx|enturnq|gbjryurnq|xhss|xnsve|xnssve|genaal|furznyr|pbba|tbbx|cnxv|qlxr|ergneq|gneqb|enturnqf|cbepu ?zbaxrl|tnf gur wrjf|urvy uvgyre|fvrt urvy|untfpujhpugry|fpujhpugry|xnanxr|artre|zbatb|znevpba|zneupba|fhqnpn|ivnqb|ovpun|cvqbe|cvqbenf|cvqne|unpuby|pubpub|xgvfng'
  .split('|').map((w) => w.replace(/[a-z]/g, (c) => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97)))
/** Letters may stand twice, and a sign may stand between all of them, but not only between some: "that's pic" is no slur. */
const SLUR = new RegExp(`(?<![\\p{L}\\p{N}])(?:${SLURS.flatMap((w) => { const l = [...w.replace(' ?', '')]; return [l.map((c) => (c === ' ' ? ' ' : `${c}+`)).join(''), ...(l.includes(' ') ? [] : [l.map((c) => `${c}+`).join('[^\\p{L}\\p{N}]{1,2}')])] }).join('|')})(?:e?[sz]|e?d)?(?![\\p{L}\\p{N}])`, 'giu')

/** Stars in place of slurs. Everything else stays as it was written. */
function masked(text: string): string {
  const chars = [...text], hide = new Set<number>()
  for (const leet of ['none', 'digits', 'signs'] as const) {
    const folded = fold(chars, leet), at: number[] = []
    // Places in the text are counted in units of two bytes, and one character can have two.
    folded.forEach((c, i) => { for (let k = 0; k < c.length; k++) at.push(i) })
    for (const m of folded.join('').matchAll(SLUR)) for (let k = at[m.index]!; k <= at[m.index + m[0].length - 1]!; k++) hide.add(k)
  }
  // With a letter goes what was drawn over it.
  chars.forEach((c, i) => { if (hide.has(i - 1) && /^\p{M}/u.test(c)) hide.add(i) })
  return hide.size ? chars.map((c, i) => (!hide.has(i) || c === ' ' ? c : /^\p{M}/u.test(c) ? '' : '*')).join('') : text
}

/** Everything a line can be read as by somebody who wants to understand it. */
function readings(text: string): string[] {
  const chars = [...text], plain = fold(chars, 'none').join(''), leet = fold(chars, 'signs').join(''), spaced = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, ' ')
  return [plain, leet, spaced(plain), spaced(leet), plain.replace(/['’`]/g, ''),
    // s e e d, s.e.e.d and se-ed
    closed(spaced(plain)), plain.replace(/(?<=\p{L})[^\p{L}\p{N}\s]+(?=\p{L})/gu, '')]
}
/** e v i l . c o m */
const closed = (s: string) => s.replace(/(?<![\p{L}\p{N}])\p{L}(?: \p{L}(?![\p{L}\p{N}])){2,}/gu, (w) => w.replaceAll(' ', ''))
const leadsAway = (text: string, folded: string) => LINK.test(text) || LINK.test(folded) || LINK.test(closed(folded)) || PHONE.test(counted(text)) || HANDLE.test(folded) || readings(text).some((r) => AWAY.test(r) || LINK_SAID.test(r))
const asksForWallet = (text: string) => WALLET_FAR.test(text) || readings(text).some((r) => WALLET.test(r))
/** A piece of an address or a wish can be spread over several lines, so the last ones of the same person are read with it. */
const TOGETHER = 3

/**
 * One line, as everybody may read it, or why nobody does. before: the last lines of the same person, the newest last.
 * The answer never has a line break, an invisible character or something that only looks like a letter in it.
 */
export function readLine(raw: unknown, before: readonly string[] = []): { text: string } | { no: NotSent } {
  if (typeof raw !== 'string') return { no: 'empty' }
  const text = tidy(raw), length = [...text].length
  if (!text || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(text)) return { no: 'empty' }
  if (raw.length > 2000 || length > LINE_MOST) return { no: 'long' }
  const tail = before.slice(-TOGETHER), folded = fold([...text], 'none').join('')
  if (asksForWallet(text) || (tail.length > 0 && asksForWallet([...tail, text].join(' ')) && !asksForWallet(tail.join(' ')))) return { no: 'wallet' }
  const real = latin(text), last = latin(tail.join(' '))
  // A line that is no piece of one goes out, whatever was said before it.
  if (hasAddress(real) || (last && real.split(/[^A-Za-z0-9]+/).some((w) => w.length >= 3 && strange(w)) && hasAddress(`${last} ${real}`))) return { no: 'address' }
  if (leadsAway(text, folded)) return { no: 'link' }
  // With the lines before it only when it has no other word in it. Whoever asks "what was that" goes on talking.
  const more = before.length > 0 && wordsOf(folded).every((w) => PHRASE_WORDS.has(w))
  if (hasSecretWords(folded) || (more && hasSecretWords(fold([...[...before.slice(-SAID_KEPT), text].join(' ')], 'none').join('')))) return { no: 'words' }
  return { text: masked(text) }
}
