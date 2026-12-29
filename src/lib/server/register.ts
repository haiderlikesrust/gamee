import { secondIn } from '../mix'
import { blankEconomy, runsByItself } from '../rules'
import { asSaid } from '../together'
import { COIN_SUPPLY, draftSchema, settingsSchema, type Draft, type Place } from '../types'
import { orderCover } from './ai/cover-orders'
import { lookAgain, untried } from './ai/base-state'
import { checkLock, noteMeant, promisesOf } from './ai/lock'
import { planFor } from './ai/plan'
import { readManifest } from './ai/policy'
import { templateDir } from './ai/templates'
import { publishTemplate } from './ai/versions'
import { saveBrief } from './brief'
import { chain } from './chain'
import { gameIdOf, isAddress, treasuryAddresses } from './chain/keys'
import { syncGame } from './chain/sync'
import type { OutsideCoin } from './chain/types'
import { checkBaseFit, checkEconomy, checkRulesFit, checkSettings } from './creator'
import { addEvent, get, run, tx, type GameRow } from './db'
import { env, isAdmin } from './env'
import { linkOf, plain, readDetails, type Links, type Web } from './foreign-picture'
import { fail, logError, parse } from './http'
import { freeSlug } from './launch'
import { creditStarter, usdMicros } from './ledger'
import { gameByAddress, gameById, isOlder } from './lookup'
import { onlyOff } from './off'
import { pinCoin, platformMint, unpinCoin } from './platform'
import { oneAtATime } from './rate'
import { imageFile, saveImage } from './uploads'

// The site's own coin. The owner launches it by hand on pump.fun, or here like everybody else, and then makes it the coin of
// the site on the admin page. A coin from outside gets a page, a chart, trading and a treasury here, and no game at first.
// Its creator fees belong to the wallet that launched it. Nothing in here sends a transaction or moves money.
//
// Each step has two halves: ready…() reads and checks, and go() of what it returns writes. The route lets the wallet sign in between.

/** In games.template as long as a coin has no game. No folder is called that. */
export const NO_GAME = 'none'
const LOGO = { width: 512, height: 512, minSide: 128 }
/** mint: the address for the message that is signed. */
export interface Ready { mint: string; go: () => Promise<GameRow> }
/** So that two tabs cannot do two things to the same coin. */
const alone = <T>(fn: () => Promise<T>) => oneAtATime('platform-coin', fn)

// ---- Looking ---------------------------------------------------------------

/** What the form shows before anybody signs. Name, ticker, wallets and prices come from the chain, the rest from a file that a stranger may have written. */
export interface Looked {
  mint: string; name: string; symbol: string
  /** Who earns its creator fees on pump.fun. */
  creator: string
  /** That wallet is in ADMIN_WALLETS. */
  ours: boolean
  place: Place
  priceUsd: number; marketCapUsd: number
  description: string; links: Links
  /** A picture that is on this site already, or null when it could not be read. */
  logo: string | null
  /** What could not be read, and why. */
  trouble: string | null
  /** Where creator fees or gifts for its game would go. */
  treasury: string
  /** It has a page here already, so only the pin is new. */
  here: GameRow['origin'] | null
  /** It is the coin of the site now. */
  pinned: boolean
}

/** Out of an address, or a link to a page about the coin. */
function mintIn(text: string): string {
  const found = [...new Set(text.slice(0, 400).match(/(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/g) ?? [])].filter(isAddress)
  if (found.length !== 1) fail(400, 'bad_address', 'That is not the address of a coin. It has 32 to 44 letters and numbers. Copy it from the page of the coin on pump.fun.')
  return found[0]!
}

/** One that has a page here. Null for a coin from outside. */
function known(mint: string): GameRow | null {
  const row = get<GameRow>('SELECT * FROM games WHERE mint = ?', mint)
  if (!row) return null
  if (isOlder(row)) fail(409, 'older_coin', 'This coin is from an older test and cannot be traded any more.')
  if (row.status !== 'live') fail(409, 'not_live', `${row.name} is not live yet. Its launch has to be finished first.`)
  if (row.off_at !== null) fail(409, 'taken_off', `${row.name} was taken off the site. Put it back first, below on this page.`)
  return row
}

async function outside(mint: string): Promise<OutsideCoin> {
  const coin = await chain().lookAt(mint)
  if ('refused' in coin) {
    const near = gameByAddress(mint) ?? gameByAddress(mint, true)
    return fail(409, 'refused', near && near.mint !== mint ? 'A coin here has the same letters, but some capitals are different. Copy the address from its page again.' : coin.refused)
  }
  // Coins of 2024 moved to Raydium when their curve was full. For us they would look like one that is moving for ever, with a price of long ago.
  if (coin.state.place === 'moving') fail(409, 'moving', 'The curve of this coin is full, and there is no pool on PumpSwap yet. When that has just happened, look again in a few minutes. Older coins trade somewhere else, and those cannot be used here.')
  // Its fees are ours, so entered as a stranger it would never be paid.
  if (treasuryAddresses(mint).includes(coin.creator)) fail(409, 'ours_lost', 'This coin was launched on this site, but the site does not know it any more. Bring it back on the server with: npm run recover')
  return coin
}

const nameOf = (coin: OutsideCoin) => plain(coin.name, 32) || coin.mint.slice(0, 6)
/** Longer than here, because pump.fun allows 13. Cut, it would be the ticker of another coin. */
const symbolOf = (coin: OutsideCoin) => plain(coin.symbol, 13) || 'COIN'

/** web: only for tests. */
export async function lookUp(text: string, web?: Web): Promise<Looked> {
  const mint = mintIn(text), row = known(mint), pinned = platformMint() === mint
  if (row) {
    return {
      mint, name: row.name, symbol: row.symbol, creator: row.creator, ours: isAdmin(row.creator), place: row.graduated_at ? 'pool' : 'curve', priceUsd: row.market_cap_usd / COIN_SUPPLY, marketCapUsd: row.market_cap_usd,
      description: row.description, links: JSON.parse(row.links) as Links, logo: row.logo || null, trouble: null, treasury: row.treasury, here: row.origin, pinned,
    }
  }
  const coin = await outside(mint), [solUsd, about] = await Promise.all([chain().solUsd(), readDetails(coin.uri, web)]), priceUsd = coin.state.priceQuote * solUsd
  let { trouble } = about, logo: string | null = null
  if (about.picture) {
    try {
      logo = await saveImage(about.picture, LOGO)
      if (onlyOff(logo)) { logo = null; trouble = 'Its picture belongs to a coin that was taken off this site.' }
    } catch (e) { trouble = `Its picture could not be used. ${(e as Error).message}` }
  }
  return {
    mint, name: nameOf(coin), symbol: symbolOf(coin), creator: coin.creator, ours: isAdmin(coin.creator), place: coin.state.place, priceUsd, marketCapUsd: priceUsd * COIN_SUPPLY,
    description: about.description, links: about.links, logo, trouble, treasury: chain().treasuryAddress(mint), here: null, pinned,
  }
}

// ---- The pin ---------------------------------------------------------------

/** What the owner can change on the form. Name and ticker are not among it: those stand on the chain. */
export interface Entered { mint: string; logo?: string; description?: string; links?: Links }

/** Whether this address can be a wallet that somebody has the key of. pump.fun also names accounts of its programs as creators. */
export function isWallet(address: string): boolean {
  if (!isAddress(address)) return false
  const P = 2n ** 255n - 19n, D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n
  const power = (b: bigint, e: bigint) => { let r = 1n; for (b %= P; e > 0n; e >>= 1n, b = b * b % P) if (e & 1n) r = r * b % P; return r }
  let n = 0n
  for (const c of address) n = n * 58n + BigInt('123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.indexOf(c))
  // 32 bytes, the lowest first. The highest bit is the sign of x.
  const y = Buffer.from(n.toString(16).padStart(64, '0'), 'hex').reduceRight((s, b) => (s << 8n) + BigInt(b), 0n) & (2n ** 255n - 1n)
  const xx = (y * y - 1n + P) % P * power(D * y * y + 1n, P - 2n) % P
  return y < P && (xx === 0n || power(xx, (P - 1n) / 2n) === 1n)
}

function cleanLinks(links: Links): Links {
  const out: Links = {}
  for (const [kind, name, like] of [['x', 'X', 'https://x.com/yourname'], ['telegram', 'Telegram', 'https://t.me/yourname'], ['website', 'website', 'https://example.com']] as const) {
    if (!links[kind]?.trim()) continue
    out[kind] = linkOf(kind, links[kind]) ?? fail(400, 'bad_link', `The ${name} link should look like ${like}.`)
  }
  return out
}

/** go() makes this coin the coin of the site. A second time changes nothing. */
export async function readyToPin(entered: Entered, wallet: string): Promise<Ready> {
  const mint = mintIn(entered.mint)
  // Asked once more when it is written, because in between it can have been taken off the site.
  if (known(mint)) return { mint, go: () => alone(async () => tx(() => { const row = known(mint)!; if (platformMint() !== mint) pinCoin(row, wallet); return row })) }
  const coin = await outside(mint), logo = entered.logo ?? ''
  if (!/^\/uploads\/[\w-]+\.webp$/.test(logo) || !imageFile(logo)) fail(400, 'no_logo', 'The picture of the coin is missing. Upload it here.')
  if (onlyOff(logo)) fail(409, 'picture_off', 'This picture belongs to a coin that was taken off this site. Use another one.')
  const links = cleanLinks(entered.links ?? {}), description = plain(entered.description, 500), solUsd = await chain().solUsd()
  return { mint, go: async () => {
    const id = await alone(async () => tx(() => {
      const id = known(mint)?.id ?? write(coin, { logo, links, description, solUsd }, wallet)
      if (platformMint() !== mint) pinCoin(gameById(id)!, wallet)
      return id
    }))
    // The worker does this too. Here it only makes the chart begin at once.
    await syncGame(id).catch((e: unknown) => logError(`sync ${id}`, e))
    return gameById(id)!
  } }
}

/** Only inside a transaction. */
function write(coin: OutsideCoin, o: { logo: string; links: Links; description: string; solUsd: number }, wallet: string): string {
  const id = gameIdOf(coin.mint), now = Date.now(), { state } = coin, name = nameOf(coin), symbol = symbolOf(coin)
  // With its fees given to an account of a program, nobody could sign in as its creator.
  const creator = isWallet(coin.creator) ? coin.creator : wallet
  // Nobody counted its trades before today, so its volume begins at nothing. No starter money and no picture: there is no game.
  run(`INSERT INTO games(id, slug, status, origin, prompt, template, builder, name, symbol, description, logo, links, economy, creator, mint, pool, damm_pool, treasury, target_usd,
         price_quote, market_cap_usd, quote_raised, quote_target, fee_bps, creator_bps, graduated_at, created_at, launched_at)
       VALUES(?,?,'live','registered','',?,'claude',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, freeSlug(name, symbol.replace(/[^A-Za-z0-9]/g, '') || 'coin'), NO_GAME, name, symbol, o.description, o.logo, JSON.stringify(o.links), JSON.stringify(blankEconomy()), creator,
    coin.mint, coin.pool, state.ammPool, chain().treasuryAddress(coin.mint), usdMicros(env().TARGET_BUDGET_USD),
    state.priceQuote, state.priceQuote * o.solUsd * COIN_SUPPLY, String(state.quoteRaised), String(state.quoteTarget), state.fees.totalBps, state.fees.creatorBps, state.place === 'pool' ? now : null, now, now)
  addEvent(id, 'info', 'registered', `${symbol} was launched on pump.fun and now has its page here. It has no game yet. What was traded before is not counted.`)
  return id
}

/** The coin of the site, as long as it is the one that is meant. */
function pinned(text: string): GameRow {
  const mint = mintIn(text), row = get<GameRow>('SELECT * FROM games WHERE mint = ?', mint)
  if (!row || platformMint() !== mint) fail(409, 'not_pinned', 'This is not the coin of this site any more. Reload the page.')
  return row
}

/** The coin gives its place up. Its page, its trading and its money stay. */
export function readyToUnpin(text: string): Ready {
  const { mint } = pinned(text)
  return { mint: mint!, go: () => alone(async () => tx(() => { const row = pinned(text); unpinCoin(); return row })) }
}

// ---- Its game ----------------------------------------------------------------

const gameSchema = draftSchema.pick({ prompt: true, start: true, mix: true })

/** The coin that the owner can give a game now. */
function without(text: string): GameRow {
  const row = known(pinned(text).mint!)!
  if (row.version_n !== null) fail(409, 'has_game', `${row.name} has a game already. Its creator changes it on its page.`)
  return row
}

/**
 * The same checks as for the game of a new coin, and then the same beginning: a game to play at once, and starter money for
 * the first version that the AI builds. Prizes open with that version, like everywhere.
 */
export async function readyForGame(text: string, input: unknown, wallet: string): Promise<Ready> {
  const { prompt, start, mix } = parse(gameSchema, input), row = without(text)
  const plan = await planFor(prompt, { mayUseModel: true, start, mix })
  const typed: Draft = {
    name: row.name, symbol: row.symbol, logo: row.logo, description: row.description, links: JSON.parse(row.links) as Links, prompt, ...(start && { start }),
    builder: 'claude', higgsfield: false, economy: blankEconomy(), settings: settingsSchema.omit({ build: true }).parse({}), plugins: {},
  }
  const draft = asSaid(plan.together, typed)
  checkEconomy(draft.economy)
  const base = readManifest(templateDir(plan.template))
  if ('manifest' in base && untried(plan.template, templateDir(plan.template), base.manifest.look)) fail(503, 'not_tried', 'The game it would start with has just been changed on this site and is being tried out right now. Try again in a few minutes.')
  const brief = await checkLock(draft, plan, wallet)
  checkRulesFit(draft.economy, plan.without, draft.symbol)
  const settings = checkSettings(draft.settings, plan.dials, plan.without, undefined, plan)
  checkBaseFit(plan.template, { economy: draft.economy, settings })
  const economy = runsByItself(draft.economy, false, plan.buyback, plan.asked)
  return { mint: row.mint!, go: () => alone(async () => {
    const { id } = without(text)
    // The starter money is booked once for each game. Here and not at the end, so that a crash in between cannot lose it: without
    // a version nothing spends it, and the next try finds it.
    const paid = tx(() => {
      run('UPDATE games SET prompt = ?, template = ?, second = ?, economy = ?, settings = ?, target_usd = ? WHERE id = ? AND version_n IS NULL', prompt, plan.template, secondIn(plan.mix), JSON.stringify(economy), JSON.stringify(settings), usdMicros(env().TARGET_BUDGET_USD), id)
      saveBrief(id, brief)
      noteMeant(id, promisesOf(draft))
      return creditStarter(id)
    })
    try {
      await publishTemplate(gameById(id)!)
    } catch (e) {
      logError(`first version for ${id}`, e)
      lookAgain(plan.template)
      // After a crash instead of this, the coin still counts as one without a game, and he can ask again.
      run(`UPDATE games SET prompt = '', template = ?, second = NULL WHERE id = ? AND version_n IS NULL`, NO_GAME, id)
      fail(503, 'not_built', 'The game it would start with could not be built just now. Nothing was changed. Try again in a few minutes, or pick another one to start from.')
    }
    if (paid) tx(() => orderCover(id))
    return gameById(id)!
  }) }
}
