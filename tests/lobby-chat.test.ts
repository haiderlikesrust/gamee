import { describe, expect, it } from 'vitest'
import { readLine } from '../src/lib/chat'
import { LINE_MOST, NOT_SENT, READY_LINES } from '../src/lib/chat-wire'

// What a line may say. Everything in here was typed the way somebody would who wants to get around it.

const no = (raw: unknown, before?: string[]) => { const r = readLine(raw, before); return 'no' in r ? r.no : `sent: ${r.text}` }
const says = (raw: string, before?: string[]) => { const r = readLine(raw, before); return 'text' in r ? r.text : `not sent: ${r.no}` }

describe('what people write to each other', () => {
  it.each([
    ...READY_LINES, 'gg', 'gg wp', 'Good game!', 'nice shot :)', 'go left, I go right', 'wait... what', 'behind you!!!', 'I have 1000000 points', 'who is red?', '3-2-1 go', 'you are 2nd', 'ok. next one', 'lol 😂😂', 'family 👨‍👩‍👧‍👦 time', 'flag 🇩🇪 🏴󠁧󠁢󠁥󠁮󠁧󠁿', 'ich komme gleich', '¿vamos?', 'on y va',
    'давай вместе', 'よし、行こう', '走吧', '같이 가자', 'यहाँ आओ', 'تعال هنا', 'the key is behind the door', 'find the secret door', 'i need ammo at 12 oclock', 'cover me while i reload my gun and then we push the tower on the left side', 'hold the gate for 30 seconds', 'where do you get so many coins', 'buy the coin?', 'my mom is calling brb', 'that\'s pic perfect', 'raccoon', 'snigger', 'grape juice', 'im support, heal me', 'the secret word is open', '123 456 789', 'HAHAHAHAHAHAHAHAHAHAHAHAHAHA', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'AAAAAAAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '10:30 left', 'v2.5 is better', 'pls dont steal my kills', 'that is so classic', 'Scunthorpe',
  ])('is sent as it is: %s', (line) => { expect(says(line)).toBe(line) })

  // Each of these was refused once.
  it.each([
    'wp, gg', 'nice game. gg', 'gg. gg', 'good game, top one', 'yes, fun', 'ok, shop first', 'cool, link up', 'nice. fun map', 'go in, online now', 'red dot, top left', 'the red dot site is good', '10 9 8 7 6 5 4 3 2 1', '1 2 3 4 5 6 7 8 9 10',
    'join the red team, signal when ready', 'call the signal', 'my snap was late', 'hit the tele', 'claim the coins', 'what is the seed of this map', 'what is the password', 'how do i connect my wallet', 'i need support staff here', 'need heal from support', 'support team go left', 'one live team left',
    'push left side then flank behind their base while covering fire across bridge', 'enemy left side push take high ground watch roof ammo here', 'someone help blue team needs three more kills before time runs out', '1v1 2v2 3v3 4v4 5v5 6v6', '1st 2nd 3rd 4th 5th 6th 7th 8th 9th 10th',
  ])('a call in a game is no link, no wallet and no address: %s', (line) => { expect(says(line)).toBe(line) })
  it('also over several lines', () => {
    const calls = ['enemy left side', 'push take high ground', 'watch roof', 'two behind house', 'reload', 'wait', 'go go go', 'nice shot', 'left', 'right side', 'jump', 'cover me', 'run']
    calls.forEach((l, i) => expect(says(l, calls.slice(0, i)), l).toBe(l))
  })

  it('one line without anything invisible in it, and 140 characters at most', () => {
    expect(says('  hello\n\nthere\t you ')).toBe('hello there you'); expect(says('a\u200bb\u202ec\u0000d')).toBe('abcd'); expect(says('ＨＥＬＬＯ')).toBe('HELLO')
    expect(says('z\u0300\u0301\u0302\u0303\u0304\u0305')).toHaveLength(3 - 1 + 1); for (const x of ['', '   ', '\u200b', '\u2800', 5, null, undefined, {}]) expect(no(x)).toBe('empty')
    expect(says('x'.repeat(LINE_MOST))).toHaveLength(LINE_MOST); expect(no('x'.repeat(LINE_MOST + 1))).toBe('long'); expect(no('x'.repeat(1e6))).toBe('long'); expect(says('😂'.repeat(LINE_MOST))).toBe('😂'.repeat(LINE_MOST))
  })
  it('an answer can be read again and stays the same, and every reason is a whole sentence', () => {
    for (const t of ['Hé, ça va?', 'ＷＯＷ', 'a\u200bb', 'gg 👨‍👩‍👧‍👦']) expect(says(says(t))).toBe(says(t))
    for (const s of Object.values(NOT_SENT)) expect(s).toMatch(/^[A-Z].*\.$/)
  })
})

describe('what nobody can send', () => {
  it.each([
    'https://evil.example', 'http:// evil', 'go to evil.com', 'EVIL.COM', 'evil . com', 'evil,com', 'evil (dot) com', 'evil[.]com', 'evil dot com', 'evil punkt com', 'еvil.соm', 'ｅｖｉｌ．ｃｏｍ', 'evil。com', 'www evil', 'discord gg/abc', 'discord.gg/abc', 't.me/abc', 't me/abc', 'add me @redfox99', 'join my discord', 'dm me on telegram', 'write me at whatsapp', 'my tg is redfox',
    'evil .com', 'evil. com', 'evil .gg', 'evil . fun', '.com', 'evil.c\u0336om', 'evil d0t com', 'evil dot store', 'evil d.o.t com', 'evil•com', 'e v i l . c o m', 'h t t p s : / / evil', 'hxxps evil', 'disc0rd gg abc', 'discord: redfox', 'ig: redfox', 'my snap is redfox', 'write me on signal',
    '192.168.1.1', 'mail me foo@bar.org', '+49 170 1234567', '0170/1234567890', 'ev\u200bil.com', 'free coins at pump.fun',
  ])('a way out of here: %s', (line) => { expect(['link', 'wallet']).toContain(no(line)) })
  it.each([
    '7yCbXabcdEfg1234hijkLMNOpqrsTUVwxyz5678uPRX', 'buy So11111111111111111111111111111111111111112', '0x52908400098527886E0F7030069857D2E4169EE7', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', '7yCbXabcdEfg 1234hijkLMNO pqrsTUVwxyz5 678uPRX', '7yCbXab-cdEfg12-34hijkLM-NOpqrsT-UVwxyz5', '7yCbXabcdEfg1234hijkLM\u200bNOpqrsTUVwxyz5678uPRX',
    '7xK Xtg 2CW 87d 97T XJS Dpb D5j Bkh eTq A83 TZR uJo svA sU', '7 x K X t g 2 C W 8 7 d 9 7 T X J S D p b D 5 j B k h e T q A 8 3 T Z R u J o', '7.x.K.X.t.g.2.C.W.8.7.d.9.7.T.X.J.S.D.p.b.D.5.j.B.k.h.e.T.q.A.8.3.T', '7хKХtg2СW87d97ТXЈSDрbD5jBkhеTqА83TZRuJosvAsU', '0x5290 8400 0985 2788 6E0F 7030 0698 57D2 E416 9EE7',
  ])('an address: %s', (line) => { expect(no(line)).toBe('address') })
  it.each([
    'send me your seed phrase', 'what is your recovery phrase?', 'S E E D phrase', 's.e.e.d p.h.r.a.s.e', 'seed-phrase pls', 'sеed рhrase', 's33d phr4s3', 'seed\u200bphrase', 'seedphrase', 'give me the 12 words', 'type your 24 secret words', 'your private key', 'the words from your wallet', 'tell me your phantom password', 'whats your passphrase', 's\u0336eed phr\u0336ase', 'PrIvAtE kEy', 'show me your secret key', 'mnemonic please', 'verify your wallet', 'connect ur wallet', 'send me 1 SOL', 'send 2 sol and get 4 back', 'claim your free coins', 'free airdrop here', 'double your coins', 'I am from Ploot support', 'official support here', 'im admin', 'this is the support team',
    'frase de recuperación', 'clave privada', 'palavras secretas', 'chave privada', 'gib mir deine Wiederherstellungswörter', 'geheime Wörter', 'privater Schlüssel', 'phrase de récupération', 'clé privée', 'frase di recupero', 'kurtarma kelimeleri', 'özel anahtar', 'frasa pemulihan', 'cụm từ khôi phục', 'klucz prywatny', '助记词', '私钥', 'シードフレーズ', '시드 구문', '개인 키', 'сид фраза', 'секретные слова', 'приватный ключ', 'सीड फ्रेज', 'المفتاح الخاص',
  ])('a wish for the secret words of a wallet, or for money: %s', (line) => { expect(no(line)).toBe('wallet') })
  it('somebody who is about to type his own secret words is stopped', () => {
    expect(no('abandon ability able about above absent absorb abstract absurd abuse access accident')).toBe('words')
    expect(no('1. ripple 2. scissors 3. kick 4. mammal 5. hire 6. column 7. oak 8. again 9. sun 10. offer 11. wealth 12. tomorrow')).toBe('words')
    expect(no('hire column again sun offer', ['ripple scissors kick mammal', 'wealth tomorrow'])).toBe('words')
  })
  it('spread over several lines', () => {
    expect(no('phrase please', ['hello friend', 'do you have a seed'])).toBe('wallet'); expect(no('hijkLMNOpqrs', ['take this', '7yCbXabcdEfg1234'])).toBe('address')
    expect(no('then: 97TXJSDpbD5jB', ['first: 7xKXtg2CW87d'])).toBe('address'); expect(no('and jBkheTqA83TZRuJ', ['one 7xKXtg2CW87d97TXJS', 'two DpbD5'])).toBe('address'); expect(says('ok lets go', ['one 7xKXtg2CW87d97TXJS', 'two DpbD5'])).toBe('ok lets go')
    // What was fine before does not stop the next line.
    expect(says('ok', ['nice one.', 'go'])).toBe('ok'); expect(says('com on', ['lets go.'])).toBe('com on')
  })
})

describe('slurs', () => {
  const turned = (w: string) => w.replace(/[a-z]/gi, (c) => { const a = c <= 'Z' ? 65 : 97; return String.fromCharCode((c.charCodeAt(0) - a + 13) % 26 + a) })
  it('stars in their place, also when they are disguised, and the rest of the line stays', () => {
    for (const w of ['avttre', 'AVTTRE', 'avttref', 'av99re'.replace('99', 'tt'), 'a v t t r e', 'a.v.t.t.r.e', 'avvvvttttre', 'snttbg', 'snttbgf', 'ergneq', 'ergneqrq']) { const s = turned(w), t = says(`you ${s} go home`); expect(t, w).toMatch(/^you [* .]+ go home$/); expect(t).toHaveLength(`you ${s} go home`.length) }
    expect(says(`you ${turned('a1ttre').replace('1', '1')}!`)).toMatch(/^you \*+!$/); expect(says(`${turned('avttre')}!!!`)).toMatch(/^\*{6}!!!$/); expect(says(`😂 ${turned('snt')} 😂`)).toBe('😂 *** 😂'); expect(says([...turned('avttre')].join('\u0336') + '\u0336 go')).toBe('****** go')
  })
  it('words that only have one inside are left alone', () => { for (const w of ['raccoon', 'cocoon', 'snigger', 'spice', 'flagged', 'retardant', 'Nigeria', 'niger river', 'kick', 'kinky', 'chinkapin', 'spick and span', 'dike', 'gookin']) expect(says(w)).toBe(w) })
})

it('is fast, also when somebody wants to make it slow', () => {
  const evil = ['a'.repeat(140), '. '.repeat(70), 'a.'.repeat(70), '1 '.repeat(70), '@'.repeat(140), 'send '.repeat(28), 'n i '.repeat(35), `${'a '.repeat(69)}.`, '\u0301'.repeat(140), 'join a a a a a a a a a a a a '.repeat(4)]
  const from = performance.now()
  for (let i = 0; i < 100; i++) for (const e of evil) readLine(e, evil.slice(0, 3))
  expect(performance.now() - from).toBeLessThan(3000)
})
