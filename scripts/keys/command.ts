import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import type { Finder } from '../../src/lib/server/chain/find'
import { isAddress, keeperSecretKey, seeds, treasuryPair } from '../../src/lib/server/chain/keys'
import { seal, unseal, type Entry } from './book'
import { safePlace, writeSecret, type Terminal } from './terminal'

// The owner's way to every key, on their own computer. No part of the website uses this file, and none may: a key must
// never pass through a page, an API, a log or an error text. One address needs only the seed. No site, no database, no internet.

export const USAGE = `  npm run keys -- <coin>                  the treasury of a coin. <coin> is its address, which is also in the address of its page: /g/<coin>
  npm run keys -- <coin> --reveal         also its private key, for Phantom or Solflare. Asks before it shows anything
  npm run keys -- <coin> --file <file>    writes the private key into a new file instead of on the screen
  npm run keys -- all                     every treasury, without keys
  npm run keys -- export --to <file>      all keys in one file that a password locks
  npm run keys -- open <file>             looks into such a file. Add <coin> and --reveal for one key

  --ask-seed   type the seed instead of taking it from .env.local
  --old        the wallet of TREASURY_SEED_OLD, the seed before this one`

const WORD = 'SHOW'

export interface Setup {
  t: Terminal
  /** How to look on the chain. Only "all" and "export" ask, and they also work when it fails. */
  chain: () => Promise<{ finder: Finder; treasuryNow: typeof import('../../src/lib/server/chain/find').treasuryNow }>
}

interface Known { name: string; slug: string; mint: string; treasury: string }
const dataFile = () => path.resolve(process.env.DATA_DIR?.trim() || './data', 'ploot.db')
const isDemo = () => (process.env.CHAIN_MODE?.trim() || 'demo') === 'demo'
const addressOf = (pair: nacl.SignKeyPair) => bs58.encode(pair.publicKey)
const sol = (n: bigint) => `${(Number(n) / 1e9).toFixed(4)} SOL`

/** Reads the database without changing a byte of it, and never makes one. Null when there is none or it is broken. */
function readDatabase<T>(fn: (d: DatabaseSync) => T): T | null {
  const file = dataFile()
  if (!existsSync(file)) return null
  try {
    const d = new DatabaseSync(file, { readOnly: true })
    try { return fn(d) } finally { d.close() }
  } catch { return null }
}
const games = () => readDatabase((d) => d.prepare(`SELECT name, slug, mint, treasury FROM games WHERE mint IS NOT NULL AND status = 'live' ORDER BY launched_at`).all() as unknown as Known[])

/** Newest first. Says so when there is no real seed here at all: somebody on a new computer must not take a demo wallet for a real one. */
async function seedList(t: Terminal, typed: boolean): Promise<string[]> {
  const clean = (v: string | undefined) => v?.trim() || undefined
  const env = { TREASURY_SEED: clean(process.env.TREASURY_SEED), TREASURY_SEED_OLD: clean(process.env.TREASURY_SEED_OLD), CHAIN_MODE: isDemo() ? 'demo' : 'real' }
  if (typed || (!env.TREASURY_SEED && !isDemo())) {
    if (!t.real) throw new Error('TREASURY_SEED is not in .env.local. To type it, run this in a terminal window.')
    env.TREASURY_SEED = clean(await t.askHidden('TREASURY_SEED (it stays invisible while you type or paste): '))
    env.TREASURY_SEED_OLD = undefined
    if (!env.TREASURY_SEED) throw new Error('No seed was typed. Nothing was done.')
    // Only for this process: looking on the chain checks the settings first.
    process.env.TREASURY_SEED ||= env.TREASURY_SEED
  }
  if (!env.TREASURY_SEED) t.say('Demo mode: there is no TREASURY_SEED here, so these are the pretend wallets of the demo, with play money. For a real coin add --ask-seed.\n')
  return seeds(env)
}

interface Wallet { address: string; pair: nacl.SignKeyPair; mint: string; name: string | null; /** Whether the database says so too. Null without one. */ fits: boolean | null; old: boolean }

function walletOf(what: string, from: string[], wantOld: boolean): Wallet {
  const list = games()
  // The whole link of the coin's page, its studio or its game is fine too, and so is the short name that pages had before.
  const parts = what.split(/[\s/?#]+/).filter(Boolean)
  const said = parts.find(isAddress) ?? parts.at(-1) ?? ''
  const key = said.toLowerCase()
  const near = list?.filter((g) => g.mint.toLowerCase() === key) ?? []
  const game = list?.find((g) => g.mint === said || g.treasury === said) ?? list?.find((g) => g.slug === key) ?? (near.length === 1 && !isAddress(said) ? near[0] : undefined)
  const mint = game?.mint ?? (isAddress(said) ? said : null)
  if (!mint) throw new Error(list ? `There is no coin with the address "${what}" here. Copy it from the coin's page: it is the last part of the address in the browser.` : `No database can be read at ${dataFile()}. Use the address of the coin, with every letter as it is.`)
  const pairs = from.map((s) => treasuryPair(s, mint))
  const at = wantOld ? 1 : Math.max(0, game ? pairs.findIndex((p) => addressOf(p) === game.treasury) : 0)
  const pair = pairs[at]
  if (!pair) throw new Error('There is no TREASURY_SEED_OLD, so there is no older wallet.')
  return { address: addressOf(pair), pair, mint, name: game?.name ?? null, fits: game && !wantOld ? addressOf(pair) === game.treasury : null, old: at === 1 }
}

/** The way a wallet app wants it typed: every digit, no commas. */
const typed = (coin: string) => `${BigInt(coin) / 1_000_000n}.${String(BigInt(coin) % 1_000_000n).padStart(6, '0')}`.replace(/\.?0+$/, '')

/** Prizes that are won and not sent, so they can be sent by hand to the right wallets while nothing else works. */
function owed(t: Terminal, treasury: string) {
  const list = readDatabase((d) => {
    // A copy from before there were checks does not have that table.
    const held = d.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'fair_prizes'`).get() ? `EXISTS (SELECT 1 FROM fair_prizes p WHERE p.reward_id = r.id AND p.state = 'hand')` : '0'
    return d.prepare(`SELECT r.wallet, r.coin, ${held} held FROM rewards r JOIN games g ON g.id = r.game_id WHERE g.treasury = ? AND r.status = 'pending' ORDER BY held, r.created_at, r.rank`).all(treasury) as { wallet: string; coin: string; held: number }[]
  }) ?? []
  if (!list.length) return t.say('  No prize is waiting to be sent.')
  t.say(`\n  ${list.length === 1 ? 'One prize is' : `${list.length} prizes are`} won and not sent yet:`)
  for (const r of list.slice(0, 40)) t.say(`    ${r.wallet}  ${typed(r.coin)}${r.held ? '  (waits for your look on the admin page)' : ''}`)
  if (list.length > 40) t.say(`    and ${list.length - 40} more`)
  t.say('  To send one by hand, stop payouts first and send exactly this many coins. The site finds it on the chain and does not pay it again.')
}

const HOWTO = `In Phantom: Settings, Add Account, Import Private Key. In Solflare: Add wallet, Import, Private key. Paste the whole line.
Whoever has this line owns the wallet. Remove it from the wallet app again when you are done.
Stop payouts before you move anything: npm run stop -- payouts`

/** The only two ways a key leaves this program unlocked. */
async function handOver(t: Terminal, title: string, key: string, how: { reveal?: boolean; file?: string }): Promise<void> {
  if (how.file) {
    const where = writeSecret(how.file, `${key}\n`)
    return t.say(`\nThe private key is in ${where}. Only your user can open it. Delete it when you are done.\n${HOWTO}`)
  }
  if (!how.reveal) return
  if (!t.real) throw new Error('A key is only shown in a terminal window, never into a file or another program. Use --file <file> for a file.')
  t.say(`\nThe private key of ${title} is about to be on your screen. Make sure nobody else sees it: no screen sharing, no screenshot, no chat.`)
  if ((await t.ask(`Type ${WORD} and press Enter to see it: `)).trim() !== WORD) throw new Error('Nothing was shown.')
  t.say(`\n${key}\n\n${HOWTO}`)
  await t.ask('\nPress Enter to wipe the screen. ')
  t.wipe()
}

function keeper(): { path: string; address: string | null; why: string | null; key: Uint8Array | null } {
  const file = path.resolve(process.env.KEEPER_KEYPAIR_PATH?.trim() || './keys/keeper.json')
  try {
    const key = keeperSecretKey(file)
    return { path: file, address: addressOf(nacl.sign.keyPair.fromSecretKey(key)), why: null, key }
  } catch {
    return { path: file, address: null, why: existsSync(file) ? 'The file is there, but it is not a keeper key.' : isDemo() ? 'Demo mode needs none.' : 'There is no file. npm run chain:setup makes a new one, but the fees of old coins need the old one.', key: null }
  }
}

interface Row { name: string; mint: string; address: string; key: string; holds: string | null }

/** Every treasury the database or the chain knows of. */
async function everything({ t, chain }: Setup, from: string[]): Promise<{ rows: Row[]; notes: string[] }> {
  const rows = new Map<string, Row>()
  const notes: string[] = []
  const known = games()
  if (!known) notes.push(`No database can be read at ${dataFile()}.`)
  for (const g of known ?? []) {
    const pair = from.map((s) => treasuryPair(s, g.mint)).find((p) => addressOf(p) === g.treasury)
    if (!pair) { notes.push(`${g.name} (${g.mint}) has the treasury ${g.treasury}. This seed does not open it.`); continue }
    rows.set(g.treasury, { name: g.name, mint: g.mint, address: g.treasury, key: bs58.encode(pair.secretKey), holds: null })
  }
  if (isDemo()) {
    notes.push('CHAIN_MODE is not set or is demo, so no real chain was asked.')
    readDatabase((d) => {
      for (const r of rows.values()) {
        const of = (mint: string) => BigInt((d.prepare('SELECT amount FROM demo_balances WHERE owner = ? AND mint = ?').get(r.address, mint) as { amount: string } | undefined)?.amount ?? 0)
        r.holds = `${sol(of('SOL'))} and ${(Number(of(r.mint)) / 1e6).toLocaleString('en-US')} coins (play money)`
      }
    })
    return { rows: [...rows.values()], notes }
  }
  t.say('Asking the chain for balances and for coins the database does not know. This can take a few minutes.')
  try {
    const { finder, treasuryNow } = await chain()
    for (const coin of await finder.coins()) {
      const now = await treasuryNow(finder, coin, from)
      if (!now) continue
      const pair = from.map((s) => treasuryPair(s, coin.mint)).find((p) => addressOf(p) === now.address)
      if (!pair) continue
      const holds = `${sol(now.quote)} and ${(Number(now.coin) / 1e6).toLocaleString('en-US')} coins, ${sol(now.unclaimed)} of fees waiting`
      rows.set(now.address, { name: rows.get(now.address)?.name ?? coin.name ?? '?', mint: coin.mint, address: now.address, key: bs58.encode(pair.secretKey), holds })
    }
  } catch (e) {
    notes.push(`The chain could not be asked, so balances are missing${known ? '' : ' and coins cannot be found'}: ${(e as Error).message.split('\n')[0]}`)
  }
  return { rows: [...rows.values()], notes }
}

export async function keysCommand(argv: string[], setup: Setup): Promise<void> {
  const { t } = setup
  if (argv.some((a) => /^--?seed\b|^--password\b/i.test(a))) throw new Error('Never put a seed or a password into the command: the terminal remembers commands. Use --ask-seed and type it when you are asked. If you just did, treat it as seen.')
  let parsed
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { reveal: { type: 'boolean' }, file: { type: 'string' }, to: { type: 'string' }, old: { type: 'boolean' }, 'ask-seed': { type: 'boolean' } } })
  } catch {
    // The parser repeats what was typed, and that could be a key.
    throw new Error(`That is not how this command works. Nothing was done.\n\n${USAGE}`)
  }
  const { values: o, positionals: [what, second, third] } = parsed
  if (o.reveal && o.file) throw new Error('Use --reveal or --file, not both.')

  if (!what) {
    const k = keeper()
    return t.say(`${USAGE}

KEEPER   the wallet that pays network fees and collects both halves of every trading fee
  file      ${k.path}
  address   ${k.address ?? k.why}
  The file is the key itself. Keep a copy of it offline, in two places, together with TREASURY_SEED.

EXPENSES   ${process.env.OPS_WALLET?.trim() || (isDemo() ? 'a demo address' : 'OPS_WALLET is not set')}
  Only its address is known here. Its key is in the wallet app you made it with.`)
  }

  if (what === 'open') {
    if (!second) throw new Error('Say which file: npm run keys -- open <file>')
    if (!t.real) throw new Error('Opening a file with keys needs a terminal window, because you have to type its password.')
    const text = readFileSync(path.resolve(second), 'utf8')
    const book = unseal(text, await t.askHidden('Password of this file: '))
    if (!third) {
      t.say(`${book.entries.length} keys, saved on ${book.made.slice(0, 16).replace('T', ' ')} UTC\n`)
      for (const e of book.entries) t.say(`${e.name}\n  wallet  ${e.address}${e.mint ? `\n  coin    ${e.mint}` : ''}`)
      return t.say(`\nOne key: npm run keys -- open ${second} <wallet or coin> --reveal`)
    }
    const found = book.entries.filter((e) => e.address === third || e.mint === third || e.name.toLowerCase() === third.toLowerCase())
    if (found.length !== 1) throw new Error(found.length ? 'More than one key has that name. Use the address of the wallet.' : 'There is no such wallet in this file.')
    t.say(`${found[0]!.name}\n  wallet  ${found[0]!.address}`)
    return handOver(t, found[0]!.name, found[0]!.key, o)
  }

  if (what === 'export') {
    if (!o.to) throw new Error('Say where: npm run keys -- export --to <file>')
    if (!t.real) throw new Error('This needs a terminal window, because you have to type a password.')
    safePlace(o.to)
  }
  const from = await seedList(t, Boolean(o['ask-seed']))

  if (what === 'all' || what === 'export') {
    const { rows, notes } = await everything(setup, from)
    for (const r of rows) t.say(`${r.name}\n  treasury  ${r.address}\n  coin      ${r.mint}${r.holds ? `\n  holds     ${r.holds}` : ''}`)
    for (const n of notes) t.say(`\nNote: ${n}`)
    if (what === 'all') return t.say(`\n${rows.length} treasuries.${rows.length ? ' One key: npm run keys -- <coin> --reveal' : ' With the address of a coin this command always works: npm run keys -- <coin>'}`)
    const k = keeper()
    const entries: Entry[] = rows.map(({ name, mint, address, key }) => ({ name, mint, address, key }))
    if (k.key) entries.push({ name: 'Keeper', mint: null, address: k.address!, key: bs58.encode(k.key) })
    if (!entries.length) throw new Error('No keys were found, so no file was written.')
    t.say(`\nThe file will hold ${rows.length} treasury keys${k.key ? ' and the keeper key' : ' but not the keeper key, which was not found'}. The seed is not in it: keep that apart.\nCoins that launch later are missing, so make a new file now and then.`)
    const password = await t.askHidden('Choose a password for the file (12 characters or more, it stays invisible): ')
    const text = seal({ made: new Date().toISOString(), entries }, password)
    if ((await t.askHidden('The same password again: ')) !== password) throw new Error('The two passwords are not the same. No file was written.')
    return t.say(`\nWritten to ${writeSecret(o.to!, text, { sealed: true })}\nWithout the password nobody can open it, you neither. Try it now: npm run keys -- open ${o.to}`)
  }

  const w = walletOf(what, from, Boolean(o.old))
  t.say(`${w.name ?? 'Coin'}  ${w.mint}\n  treasury  ${w.address}${w.old ? '   (made with TREASURY_SEED_OLD)' : ''}`)
  if (w.fits === false) {
    throw new Error('This is not the treasury that the database names for this game, so TREASURY_SEED is not the seed it was made with. Look for the right seed. With --ask-seed you can try one without changing .env.local.')
  }
  t.say(w.fits ? '  The database names the same wallet.' : `  Compare it before you trust it: open https://solscan.io/account/${w.address}. A treasury of this site shows trades of this coin. An empty one means another seed.`)
  if (w.fits) owed(t, w.address)
  if (!w.old && !o.old && from.length > 1 && w.fits === null) t.say('  There is a TREASURY_SEED_OLD too. For the wallet of that one, add --old.')
  await handOver(t, `the treasury of ${w.name ?? w.mint}`, bs58.encode(w.pair.secretKey), o)
}
