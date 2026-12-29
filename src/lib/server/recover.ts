import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { blankEconomy } from '../rules'
import { manifestSchema, TEMPLATE_IDS, type Manifest, type TemplateId } from '../types'
import { templateFromWords } from './ai/plan'
import { nearestOf, templatesOnDisk } from './ai/templates'
import { versionDir } from './ai/versions'
import type { Birth, Coin, Finder, Holdings } from './chain/find'
import { treasuryNow } from './chain/find'
import { gameIdOf, treasuryAddresses } from './chain/keys'
import { addEvent, booksHeld, get, holdBooks, kvSet, run, tx } from './db'
import { dataPath, env } from './env'
import { freeSlug } from './launch'
import { usdMicros } from './ledger'
import { imageFile } from './uploads'

// Finds every coin of this site on the chain and puts the missing games back into the database. It needs the seed and the
// chain, nothing else, and it never sends a transaction. What only our database knew cannot come back this way: contests,
// shops, rules, scores, purchases and the books.

/** Nobody's wallet. Stands in for a creator that the chain does not name any more. */
const NOBODY = '11111111111111111111111111111111'
const NO_LOGO = '/brand/empty.png'

export interface Found { coin: Coin; id: string; treasury: Holdings & { address: string } }
export interface Look { ours: Found[]; /** Coins that do not name one of our treasuries. */ strangers: number }

export async function lookOnChain(finder: Finder): Promise<Look> {
  const out: Look = { ours: [], strangers: 0 }
  for (const coin of await finder.coins()) {
    const treasury = await treasuryNow(finder, coin)
    if (treasury) out.ours.push({ coin, id: gameIdOf(coin.mint), treasury })
    else out.strangers++
  }
  return out
}

/** What the coin's public details add to what is on the chain. They used to come from our own site, so they are often gone too. */
export interface Details { description?: string; image?: string; external_url?: string; extensions?: Record<string, unknown> }
export async function readDetails(uri: string): Promise<Details | null> {
  if (!/^https?:\/\//.test(uri)) return null
  try {
    const res = await fetch(uri, { signal: AbortSignal.timeout(8000), redirect: 'error' })
    const text = res.ok ? await res.text() : ''
    const v: unknown = text.length < 50_000 ? JSON.parse(text) : null
    return v && typeof v === 'object' ? (v as Details) : null
  } catch {
    return null
  }
}

/** The versions of a game that are still in the data folder, oldest first. */
function versionsOnDisk(id: string): { n: number; manifest: Manifest }[] {
  const dir = dataPath('games', id)
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const n = Number(/^v([1-9]\d{0,6})$/.exec(name)?.[1])
    if (!n || !existsSync(path.join(versionDir(id, n), 'main.js'))) return []
    try {
      return [{ n, manifest: manifestSchema.parse(JSON.parse(readFileSync(path.join(versionDir(id, n), 'manifest.json'), 'utf8'))) }]
    } catch { return [] }
  }).sort((a, b) => a.n - b.n)
}

function templateFor(words: string, last: Manifest | undefined): TemplateId {
  const known = TEMPLATE_IDS.find((t) => t === last?.template)
  const ready = templatesOnDisk()
  return known ?? nearestOf(templateFromWords(words).template, ready) ?? ready[0] ?? TEMPLATE_IDS[0]
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

function write({ coin, id, treasury }: Found, birth: Birth | null, opened: number | null, details: Details | null): string {
  const name = text(coin.name, 32) || coin.mint.slice(0, 6)
  const symbol = text(coin.symbol, 10) || 'COIN'
  const description = text(details?.description, 1000)
  const links = Object.fromEntries((['website', 'twitter', 'telegram'] as const).flatMap((k) => {
    const url = text(details?.extensions?.[k], 300)
    // Our own page stands there when the creator gave no website.
    return /^https?:\/\//.test(url) && !url.includes('/g/') ? [[k === 'twitter' ? 'x' : k, url]] : []
  }))
  const picture = URL.parse(text(details?.image, 300))?.pathname ?? ''
  const logo = imageFile(picture) ? picture : NO_LOGO
  const versions = versionsOnDisk(id)
  const last = versions.at(-1)
  const at = birth?.at || Date.now()
  return tx(() => {
    const slug = freeSlug(name, symbol)
    run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, links, economy, creator, mint, pool, damm_pool, treasury, target_usd, version_n, launch_signature, created_at, launched_at, fee_road, prizes_at)
         VALUES(?,?,'live',?,?,'claude',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, slug, description || name, templateFor(`${name}. ${description}`, last?.manifest), name, symbol, description, logo, JSON.stringify(links), JSON.stringify(blankEconomy()),
      birth?.wallet ?? NOBODY, coin.mint, coin.pool, coin.ammPool, treasury.address, usdMicros(env().TARGET_BUDGET_USD), last?.n ?? null, birth?.signature ?? null, at, at, coin.road, opened)
    for (const v of versions) {
      run('INSERT OR IGNORE INTO versions(game_id, n, status, notes, created_at) VALUES(?,?,?,?,?)', id, v.n, v === last ? 'live' : 'archived', 'Found in the data folder and put back.', at)
    }
    // Without its launch the day above is only the one of today, so nobody can say when it was traded. See traded.ts.
    kvSet(`recovered:${id}`, { at: Date.now(), ...(birth ? {} : { ageless: true }) } satisfies Recovered)
    addEvent(id, 'info', 'recovered', 'This game was put back from the chain after our records of it were lost. The coin and the treasury are untouched. Its contests, shop, rules and brief are empty until its creator sets them again.')
    // The treasury may have paid prizes that nothing here knows about.
    if (!booksHeld()) holdBooks({ why: 'recovered', madeAt: null })
    return slug
  })
}

/** kv `recovered:<game>`: put back from the chain alone. ageless: the chain no longer knows when it was launched. levelled: its books have what the chain forgot. */
export interface Recovered { at: number; ageless?: true; levelled?: boolean }
export interface Written { id: string; slug: string; mint: string; version: boolean; creator: boolean }

/** Puts the missing games into the database, oldest first, so that names go to whoever had them first. Safe to repeat. The worker adds price and progress a minute later. */
export async function putBack(found: Found[], finder: Finder, details: (uri: string) => Promise<Details | null> = readDetails): Promise<Written[]> {
  const missing: { game: Found; birth: Birth | null }[] = []
  for (const game of found) {
    // A copy was made in the second in which this launch got its coin. With its address the worker finishes the rest.
    run(`UPDATE games SET mint = ?, pool = ? WHERE id = ? AND mint IS NULL AND status = 'launching'`, game.coin.mint, game.coin.pool, game.id)
    // One that is still "launching" is finished by the worker, which knows more about it.
    if (!get('SELECT 1 FROM games WHERE mint = ? OR id = ?', game.coin.mint, game.id)) missing.push({ game, birth: await finder.birth(game.coin.mint) })
  }
  const out: Written[] = []
  for (const { game, birth } of missing.sort((a, b) => (a.birth?.at ?? Infinity) - (b.birth?.at ?? Infinity))) {
    // Half of a claim stays for prizes from the moment on in which they open, so the first of that kind tells when it was.
    const times = await Promise.all(treasuryAddresses(game.coin.mint).map((t) => finder.opened(game.coin, t))), opened = times.filter((t) => t !== null).sort((a, b) => a - b)[0] ?? null
    const slug = write(game, birth, opened, game.coin.uri ? await details(game.coin.uri) : null)
    out.push({ id: game.id, slug, mint: game.coin.mint, version: get('SELECT 1 FROM versions WHERE game_id = ?', game.id) !== undefined, creator: birth !== null })
  }
  return out
}
