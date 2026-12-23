import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'
import { afterAll, beforeEach, expect, test } from 'vitest'
import type { Finder } from '../src/lib/server/chain/find'

// npm run keys: the owner's way to every key. It has to work with nothing but the seed, and a key may only ever come out
// where the owner asked for it.

const DATA = mkdtempSync(path.join(tmpdir(), 'coinop-keys-'))
// Everything but the seed is missing or wrong, as on a day when it is needed.
const SEED = 'seed one for this test, long enough to be one'
const OLD = 'seed two for this test, long enough to be one'
Object.assign(process.env, { DATA_DIR: path.join(DATA, 'data'), CHAIN_MODE: 'mainnet', TREASURY_SEED: `  ${SEED}  `, TREASURY_SEED_OLD: '', OPS_WALLET: '', KEEPER_KEYPAIR_PATH: path.join(DATA, 'keeper.json') })
const { keysCommand } = await import('../scripts/keys/command')
const { read } = await import('../scripts/keys/terminal')
const { seal, unseal } = await import('../scripts/keys/book')
const { treasuryPair, newCoin } = await import('../src/lib/server/chain/keys')
const { treasuryNow } = await import('../src/lib/server/chain/find')
const { SCHEMA } = await import('../src/lib/server/schema')
afterAll(() => rmSync(DATA, { recursive: true, force: true }))

let said: string[] = []
let offline = true
let coins: string[] = []
const finder = { coins: async () => coins.map((mint) => ({ mint, pool: '', config: '', dammPool: null, creator: addr(SEED, mint), name: 'From the chain', symbol: 'C', uri: null })), holdings: async () => ({ quote: 1_500_000_000n, coin: 2_000_000n, unclaimed: 0n, weight: 1n }) } as unknown as Finder
beforeEach(() => { said = []; offline = true; coins = []; process.env.TREASURY_SEED = `  ${SEED}  `; process.env.TREASURY_SEED_OLD = '' })

/** Types these answers. real: false is a pipe or a log. */
async function type(args: string[], answers: string[] = [], real = true): Promise<string> {
  const next = async (q: string) => { said.push(q); if (!answers.length) throw new Error(`nobody answers: ${q}`); return answers.shift()! }
  try {
    await keysCommand(args, {
      t: { real, say: (l) => said.push(l), ask: next, askHidden: next, wipe: () => said.push('<wiped>') },
      chain: async () => { if (offline) throw new Error('fetch failed'); return { finder, treasuryNow } },
    })
  } catch (e) { said.push(`ERROR ${(e as Error).message}`) }
  return said.join('\n')
}
const addr = (seed: string, mint: string) => bs58.encode(treasuryPair(seed, mint).publicKey)
const secret = (seed: string, mint: string) => bs58.encode(treasuryPair(seed, mint).secretKey)
const secrets = (text: string) => [...text.matchAll(/[1-9A-HJ-NP-Za-km-z]{80,90}/g)].map((m) => m[0])

const [a, b] = [newCoin().mint, newCoin().mint]
function database(rows: [slug: string, mint: string, treasury: string][]) {
  const file = path.join(DATA, 'data', 'coinop.db')
  mkdirSync(path.dirname(file), { recursive: true })
  rmSync(file, { force: true })
  const d = new DatabaseSync(file)
  d.exec(SCHEMA)
  for (const [slug, mint, treasury] of rows) d.prepare(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, mint, treasury, target_usd, created_at, launched_at) VALUES(?,?,'live','','racer','claude',?,'X','','','{}','',?,?,1,1,1)`).run(slug, slug, slug.toUpperCase(), mint, treasury)
  d.close()
}

test('the address needs nothing but the seed, and the key opens exactly that wallet in Phantom and Solflare', async () => {
  expect(existsSync(path.join(DATA, 'data'))).toBe(false)
  const plain = await type([a])
  expect(plain).toContain(addr(SEED, a))
  expect(secrets(plain)).toEqual([])
  expect(existsSync(path.join(DATA, 'data'))).toBe(false)

  said = []
  const shown = await type([a, '--reveal'], ['SHOW', ''])
  const [key] = secrets(shown)
  expect(secrets(shown)).toHaveLength(1)
  expect(bs58.decode(key!)).toHaveLength(64)
  // The library that wallets are built on accepts it, and it checks that both halves belong together.
  expect(Keypair.fromSecretKey(bs58.decode(key!)).publicKey.toBase58()).toBe(addr(SEED, a))
  expect(said.at(-1)).toBe('<wiped>')
})

test('no key without the typed word, outside of a terminal, or for a word that is no coin', async () => {
  for (const answer of ['', 'show', 'yes']) expect(secrets(await type([a, '--reveal'], [answer]))).toEqual([])
  expect(await type([a, '--reveal'], ['SHOW', ''], false)).toMatch(/only shown in a terminal/)
  expect(await type(['neon'], [])).toMatch(/Use the address of the coin/)
  expect(secrets(said.join())).toEqual([])
})

test('a seed in the command is refused and never repeated, and one that is typed works', async () => {
  for (const bad of [['--seed', SEED], [`--seed=${SEED}`], ['-seed', SEED], [a, `--reveal=${SEED}`], [a, '--what', SEED]]) expect(await type(bad)).toMatch(/ERROR/)
  delete process.env.TREASURY_SEED
  expect(await type([a], [], false)).toMatch(/run this in a terminal/)
  expect(await type([a], [` ${OLD} `])).toContain(addr(OLD, a))
  process.env.TREASURY_SEED = SEED
  said = []
  expect(await type([a, '--ask-seed'], [OLD])).toContain(addr(OLD, a))
  expect(said.join('\n')).not.toContain(OLD)
  expect(said.join('\n')).not.toContain(SEED)
})

test('--file writes the key into a new file that only this user can open, never into the project', async () => {
  const file = path.join(DATA, 'one.txt')
  const out = await type([a, '--file', file], [], false)
  expect(secrets(out)).toEqual([])
  expect(readFileSync(file, 'utf8').trim()).toBe(secret(SEED, a))
  if (process.platform === 'win32') expect(execFileSync('icacls', [file]).toString().match(/:\(/g)).toHaveLength(1)
  else expect(statSync(file).mode & 0o077).toBe(0)
  said = []
  expect(await type([a, '--file', file])).toMatch(/already a file/)
  for (const bad of ['key.txt', 'data/key.txt', 'public/key.txt']) expect(await type([a, '--file', bad])).toMatch(/Not inside the project/)
  expect(await type([a, '--file', file, '--reveal'])).toMatch(/not both/)
})

test('with a database short names work, and a seed that does not fit is noticed before any key', async () => {
  database([['neon', a, addr(SEED, a)], ['rain', b, addr(OLD, b)]])
  expect(await type(['neon'])).toContain('names the same wallet')
  said = []
  expect(secrets(await type(['rain', '--reveal'], ['SHOW', '']))).toEqual([])
  expect(said.join('\n')).toMatch(/not the treasury that the database names/)
  // While games move to a new seed, the wallet in use is found by itself, and --old asks for the other one.
  process.env.TREASURY_SEED_OLD = OLD
  said = []
  expect(secrets(await type(['rain', '--reveal'], ['SHOW', '']))).toEqual([secret(OLD, b)])
  said = []
  expect(secrets(await type(['neon', '--old', '--reveal'], ['SHOW', '']))).toEqual([secret(OLD, a)])
})

test('a coin is named by its address, also by the link of its page and in small letters', async () => {
  database([['neon', a, addr(SEED, a)], ['rain', b, addr(OLD, b)]])
  for (const link of [a, `https://coinop.test/g/${a}`, `/play/${a}/`, `http://localhost:3101/g/${a}/studio?tab=rules#top`]) {
    said = []
    const text = await type([link])
    expect(text, link).toContain(addr(SEED, a))
    expect(text, link).toContain('names the same wallet')
  }
  said = []
  // Somebody types it from paper and forgets the capitals. No key comes out for a coin that only looks like it.
  if (!/^[1-9a-km-z]{32,44}$/.test(a.toLowerCase())) expect(await type([a.toLowerCase()])).toContain(addr(SEED, a))
  said = []
  expect(await type([a.slice(0, 20)])).toMatch(/There is no coin with the address/)
  expect(secrets(said.join())).toEqual([])
  // Without a database the link still has everything in it.
  rmSync(path.join(DATA, 'data', 'coinop.db'), { force: true })
  said = []
  expect(await type([`https://coinop.test/g/${a}`])).toContain(addr(SEED, a))
})

test('prizes that nobody has sent yet are listed the way a wallet app wants them typed', async () => {
  database([['neon', a, addr(SEED, a)]])
  expect(await type(['neon'])).toContain('No prize is waiting to be sent.')
  const d = new DatabaseSync(path.join(DATA, 'data', 'coinop.db'))
  const [one, two, three] = [newCoin().mint, newCoin().mint, newCoin().mint]
  const add = (id: string, who: string, coin: string, status: string) => d.prepare(`INSERT INTO rewards(id, game_id, round, pot, wallet, rank, coin, status, created_at) SELECT ?, id, ?, 'prizes', ?, 1, ?, ?, ? FROM games`).run(id, `round ${id}`, who, coin, status, Number(id))
  add('1', one, '1234567890000', 'pending'); add('2', two, '70000001', 'pending'); add('3', three, '5000000', 'paid'); add('4', three, '10000000', 'pending')
  d.close()
  said = []
  const text = await type(['neon'])
  expect(text).toContain(`3 prizes are won and not sent yet:\n    ${one}  1234567.89\n    ${two}  70.000001\n    ${three}  10\n`)
  expect(secrets(text)).toEqual([])
})

test('all: from the database, from the chain, and still something when either is broken', async () => {
  database([['neon', a, addr(SEED, a)], ['rain', b, addr(OLD, b)]])
  const file = path.join(DATA, 'data', 'coinop.db')
  const before = readFileSync(file)
  let out = await type(['all'])
  expect(out).toContain(addr(SEED, a))
  expect(out).toMatch(/This seed does not open it/)
  expect(out).toMatch(/chain could not be asked.*fetch failed/)
  expect(out).toContain('1 treasuries')
  expect(readFileSync(file).equals(before)).toBe(true)

  writeFileSync(file, 'this is no database any more')
  offline = false
  coins = [a, newCoin().mint]
  said = []
  out = await type(['all'])
  expect(out).toMatch(/No database can be read/)
  expect(out).toContain('2 treasuries')
  expect(out).toContain('1.5000 SOL')
  expect(secrets(out)).toEqual([])
})

test('export locks every key and the keeper into one file, and only the password opens it', async () => {
  database([['neon', a, addr(SEED, a)]])
  const keeper = Keypair.generate()
  writeFileSync(path.join(DATA, 'keeper.json'), JSON.stringify([...keeper.secretKey]))
  const file = path.join(DATA, 'all.coinop')
  const password = 'correct horse battery staple'
  expect(await type(['export', '--to', file], ['short', 'short'])).toMatch(/at least 12/)
  expect(await type(['export', '--to', file], [password, `${password}!`])).toMatch(/not the same/)
  expect(await type(['export', '--to', file], [password, password], false)).toMatch(/terminal/)
  expect(existsSync(file)).toBe(false)
  said = []
  await type(['export', '--to', file], [password, password])
  const text = readFileSync(file, 'utf8')
  for (const no of [secret(SEED, a), addr(SEED, a), 'NEON', SEED]) expect(text).not.toContain(no)

  delete process.env.TREASURY_SEED
  const list = await type(['open', file], [password])
  expect(list).toContain(addr(SEED, a))
  expect(list).toContain(keeper.publicKey.toBase58())
  expect(secrets(said.join('\n'))).toEqual([])
  expect(secrets(await type(['open', file, a, '--reveal'], [password, 'SHOW', '']))).toEqual([secret(SEED, a)])
  said = []
  expect(await type(['open', file, a, '--reveal'], ['wrong horse battery staple', 'SHOW', ''])).toMatch(/password is wrong/)
  expect(secrets(said.join('\n'))).toEqual([])
}, 60_000)

test('what is typed for a password or a seed never shows up on the screen', async () => {
  for (const hidden of [true, false]) {
    const [keyboard, screen] = [new PassThrough(), new PassThrough()]
    let seen = ''
    screen.on('data', (d: Buffer) => { seen += d.toString() })
    const answer = read('Password: ', hidden, keyboard, screen)
    for (const key of 'pass wort\x7fd\r') keyboard.write(key)
    expect(await answer).toBe('pass word')
    expect(seen).toContain('Password: ')
    expect(/pass|w|rt/.test(seen.replaceAll('Password: ', ''))).toBe(!hidden)
    const stopped = read('Password: ', hidden, keyboard, screen)
    keyboard.write('\x03')
    await expect(stopped).rejects.toThrow(/Stopped/)
  }
})

test('one changed byte, another cost or another format is refused', () => {
  const cheap = { N: 2 ** 10, r: 8, p: 1 }
  const book = { made: 'now', entries: [] }
  const file = JSON.parse(seal(book, 'a long enough password', cheap)) as { locked: string; salt: string; scrypt: { N: number } }
  expect(unseal(JSON.stringify(file), 'a long enough password')).toEqual(book)
  const locked = Buffer.from(file.locked, 'base64')
  locked[0]! ^= 1
  for (const bad of [{ ...file, locked: locked.toString('base64') }, { ...file, scrypt: { ...file.scrypt, N: 2 ** 11 } }, { ...file, scrypt: { ...file.scrypt, N: 2 ** 30 } }, { ...file, format: 'x' }]) {
    expect(() => unseal(JSON.stringify(bad), 'a long enough password')).toThrow(/password is wrong|damaged|not a file/)
  }
  expect(() => unseal('nonsense', 'x')).toThrow(/not a file/)

  // A stick that lost its end, or one sign anywhere: it opens as it was or not at all, and never says what it is about.
  const whole = seal({ made: 'now', entries: [{ name: 'Neon', mint: null, address: 'where', key: 'never say this' }] }, 'a long enough password', cheap)
  const opened = (text: string) => { try { return JSON.stringify(unseal(text, 'a long enough password')) } catch (e) { return (e as Error).message } }
  const fine = opened(whole)
  expect(fine).toContain('never say this')
  for (let i = 0; i < whole.length - 2; i += 7) {
    expect(opened(whole.slice(0, i))).toMatch(/not a file|damaged/)
    const other = opened(`${whole.slice(0, i)}${whole[i] === 'A' ? 'B' : 'A'}${whole.slice(i + 1)}`)
    if (other !== fine) expect(other).toMatch(/^(This is not a file with keys from this command\.|This file is damaged\.|The password is wrong, or the file is damaged\.)$/)
  }
})

test('no page, route, worker or other module of the site can reach a key', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [path.join(dir, f.name).replaceAll('\\', '/')] : []))
  const using = (re: RegExp) => [...files('src'), ...files('worker')].filter((f) => re.test(readFileSync(f, 'utf8')))
  expect(using(/scripts\/keys/)).toEqual([])
  expect(using(/\b(treasurySecretKey|treasuryPair)\b/).sort()).toEqual(['src/lib/server/chain/keys.ts', 'src/lib/server/chain/meteora.ts', 'src/lib/server/chain/move-real.ts'])
  // Texts may name the setting. This is where its value is read.
  expect(using(/[.{[]\s*'?TREASURY_SEED\b/).sort()).toEqual(['src/lib/server/chain/keys.ts', 'src/lib/server/env.ts'])
  // The site cannot send a treasury to another wallet either. Only the script can.
  expect(using(/chain\/move'|\/move-treasuries'|\.\/move-real'|\.\/move'/).sort()).toEqual(['src/lib/server/chain/move-real.ts', 'src/lib/server/chain/move.ts', 'src/lib/server/move-treasuries.ts'])
})
