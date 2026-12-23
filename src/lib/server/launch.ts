import { customAlphabet } from 'nanoid'
import { draftSchema, TEMPLATES, type Draft, type GamePlan, type RuleHit, type Signable } from '../types'
import { planFor } from './ai/plan'
import { publishTemplate } from './ai/versions'
import { chain } from './chain'
import { closeIntent, getIntent, type Intent } from './chain/intents'
import { syncGame } from './chain/sync'
import { checkEconomy, checkSettings } from './creator'
import { addEvent, all, get, run, tx, type GameRow } from './db'
import { env } from './env'
import { fail, logError, parse, siteOrigin } from './http'
import { creditStarter, usdMicros } from './ledger'
import { economyOf, forgetBalance, gameById, gameBySlug, gameRef, higgsfieldOn } from './lookup'
import { owns } from './players'
import { checkPlugins, savePlugins } from './plugins/settings'
import { HOUR, MINUTE, oneAtATime } from './rate'
import { openRounds } from './rounds'
import { noticePurchase } from './rulebook'
import { recordPurchase } from './shop'
import { imageFile } from './uploads'

// Lowercase only: the id is also a folder name, and Windows ignores case.
const newId = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 16)
const suffix = customAlphabet('23456789abcdefghjkmnpqrstuvwxyz', 4)

// ---- Draft checks ---------------------------------------------------------

function social(raw: string | undefined, hosts: string[], label: string): string | undefined {
  const text = raw?.trim()
  if (!text) return undefined
  const handle = /^@?([A-Za-z0-9_]{1,32})$/.exec(text)?.[1]
  if (handle) return `https://${hosts[0]}/${handle}`
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  if (!url || !hosts.includes(url.hostname.replace(/^www\./, '')) || url.pathname.length < 2) return fail(400, 'bad_link', `The ${label} link should look like https://${hosts[0]}/yourname.`)
  return `https://${url.hostname}${url.pathname}`
}

/** These end up in links on the site and in coin metadata, so only plain web addresses get through. */
function cleanLinks(links: Draft['links']): Draft['links'] {
  const out: Draft['links'] = {}
  const x = social(links.x, ['x.com', 'twitter.com'], 'X')
  const telegram = social(links.telegram, ['t.me', 'telegram.me'], 'Telegram')
  if (x) out.x = x
  if (telegram) out.telegram = telegram
  const site = links.website?.trim()
  if (site) {
    const url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(site) ? site : `https://${site}`)
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname.includes('.') || url.username) fail(400, 'bad_link', 'The website link should look like https://example.com.')
    out.website = url.href
  }
  return out
}

export function freeSlug(name: string, symbol: string): string {
  const base = (name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || symbol.toLowerCase()).slice(0, 32)
  if (!gameBySlug(base)) return base
  for (let i = 2; i <= 9; i++) if (!gameBySlug(`${base}-${i}`)) return `${base}-${i}`
  return `${base}-${suffix()}`
}

// ---- Launch ---------------------------------------------------------------

export interface PreparedLaunch { gameId: string; slug: string; mint: string; signable: Signable }

const baseNote = ({ template, fit }: GamePlan) => fit === 'good'
  ? `This game starts from the ${TEMPLATES[template].name} base, the closest match to its prompt.`
  : `No base in the library plays quite like this prompt. The game starts from ${TEMPLATES[template].name}, the closest one, and the AI rebuilds more of it.`

/** A launch nobody signed leaves nothing behind. */
const forget = (gameId: string) => tx(() => {
  if (run(`DELETE FROM games WHERE id = ? AND status = 'launching'`, gameId).changes) run('DELETE FROM events WHERE game_id = ?', gameId)
})

export async function prepareLaunch(input: unknown, wallet: string, firstBuy: bigint): Promise<PreparedLaunch> {
  const draft = parse(draftSchema, input)
  if (firstBuy < 0n) fail(400, 'invalid', 'The first buy cannot be negative.')
  if (!imageFile(draft.logo)) fail(400, 'no_logo', 'The logo is missing. Upload it again.')
  const links = cleanLinks(draft.links)
  checkEconomy(draft.economy)
  const plugins = draft.plugins ?? {}
  checkPlugins(plugins, draft)
  if (draft.higgsfield && !higgsfieldOn()) fail(409, 'no_higgsfield', 'Higgsfield pictures are not available right now. Untick "Use Higgsfield" and launch again.')
  // Last, because it is the only check that can cost money. The template is decided here, whatever the page showed.
  const plan = await planFor(draft.prompt, { mayUseModel: true })
  const settings = checkSettings(draft.settings, plan.dials)

  const id = newId()
  const treasury = chain().treasuryAddress(id)
  // Choosing the slug and taking it happen in one transaction, so two launches cannot pick the same one.
  const slug = tx(() => {
    const free = freeSlug(draft.name, draft.symbol)
    run(`INSERT INTO games(id, slug, status, prompt, template, builder, higgsfield, name, symbol, description, logo, links, economy, settings, creator, treasury, target_usd, created_at)
         VALUES(?,?,'launching',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, free, draft.prompt, plan.template, draft.builder, draft.higgsfield ? 1 : 0, draft.name, draft.symbol, draft.description, draft.logo,
      JSON.stringify(links), JSON.stringify(draft.economy), JSON.stringify(settings), wallet, treasury, usdMicros(env().TARGET_BUDGET_USD), Date.now())
    savePlugins(id, plugins)
    return free
  })
  try {
    // The chain layer picks the mint address and adds it after the slash.
    const p = await chain().prepareLaunch({ gameId: id, creator: wallet, name: draft.name, symbol: draft.symbol, metadataUri: `${siteOrigin()}/api/metadata/`, firstBuy })
    tx(() => {
      run('UPDATE games SET mint = ?, pool = ?, config = ?, quote_target = ? WHERE id = ?', p.mint, p.pool, p.config, String(p.quoteTarget), id)
      addEvent(id, 'info', 'base', baseNote(plan))
    })
    return { gameId: id, slug, mint: p.mint, signable: p.signable }
  } catch (e) {
    // Nobody has signed anything yet, so there is nothing to keep.
    forget(id)
    throw e
  }
}

function launchIntent(gameId: string): Intent | undefined {
  const id = get<{ id: string }>(`SELECT id FROM intents WHERE game_id = ? AND kind = 'launch' ORDER BY created_at DESC LIMIT 1`, gameId)?.id
  return id ? getIntent(id) : undefined
}

/** Settles on-chain once. A repeat finds the stored signature instead of sending again. */
async function settleOnChain(intent: Intent, signature: string): Promise<string> {
  if (intent.signature) return intent.signature
  const done = await chain().settle(intent.id, signature)
  closeIntent(intent.id, done.signature)
  return done.signature
}

/**
 * Everything after the coin exists. Each step can be repeated, so a crash
 * anywhere in here is repaired by the next confirm or by sweepLaunches().
 */
async function goLive(gameId: string, signature: string | null): Promise<void> {
  const row = gameById(gameId)
  if (!row) return
  let version = row.version_n
  let broken = false
  if (!version) {
    try {
      version = await publishTemplate(row)
    } catch (e) {
      // The coin is real by now. Hiding its page would be worse than a late game.
      broken = true
      logError(`publish template for ${row.slug}`, e)
    }
  }
  const launched = tx(() => {
    if (version) run('UPDATE games SET version_n = COALESCE(version_n, ?) WHERE id = ?', version, gameId)
    const first = run(`UPDATE games SET status = 'live', launched_at = ?, launch_signature = COALESCE(launch_signature, ?), error = NULL WHERE id = ? AND status = 'launching'`,
      Date.now(), signature, gameId).changes === 1
    creditStarter(gameId)
    if (first) addEvent(gameId, 'good', 'launch', `${row.symbol} is live. Trading fees now pay for the game.`)
    if (first && broken) addEvent(gameId, 'bad', 'launch', 'The starter version did not publish. Coinop will keep trying.')
    // The first rounds start together with the coin.
    if (first) openRounds(gameId)
    return first
  })
  if (launched) await refresh(gameId)
}

/** The worker syncs on its own schedule. This only makes the new price show up right away. */
async function refresh(gameId: string) {
  await syncGame(gameId).catch((e: unknown) => logError(`sync ${gameId}`, e))
}

export async function confirmLaunch(gameId: string, signature: string): Promise<{ slug: string }> {
  return oneAtATime(`launch:${gameId}`, async () => {
    const row = gameById(gameId)
    if (!row) fail(404, 'not_found', 'This launch has expired. Start it again. No coins were created.')
    if (row.status === 'live' && row.version_n) return { slug: row.slug }
    const intent = launchIntent(gameId)
    if (row.status === 'live') await goLive(gameId, intent?.signature ?? null)
    else {
      if (!intent) fail(409, 'no_intent', 'This launch was never prepared. Start it again.')
      await goLive(gameId, await settleOnChain(intent, signature))
      forgetBalance(row.creator, row.mint)
    }
    return { slug: row.slug }
  })
}

const ABANDONED_AFTER = HOUR
const LOOK_EVERY = 5 * MINUTE
const looked = new Map<string, number>()

// Paid launches seen by the previous sweep. Finishing one takes a second or two,
// so only the ones that are still stuck a sweep later need help.
const stuck = new Set<string>()

/**
 * Finishes launches that were paid for but never confirmed (closed tab, crash)
 * and removes the ones nobody signed. The worker calls it every minute.
 */
export async function sweepLaunches(): Promise<void> {
  const now = Date.now()
  const rows = all<GameRow>(`SELECT * FROM games WHERE status = 'launching' OR (status = 'live' AND version_n IS NULL) ORDER BY created_at LIMIT 200`)
  for (const row of rows) {
    try {
      await oneAtATime(`launch:${row.id}`, async () => {
        const fresh = gameById(row.id)
        if (!fresh || (fresh.status === 'live' && fresh.version_n)) return
        const intent = launchIntent(row.id)
        if (fresh.status === 'live' || intent?.signature) {
          if (!stuck.has(row.id)) return void stuck.add(row.id)
          stuck.delete(row.id)
          return goLive(row.id, intent?.signature ?? null)
        }
        const abandoned = fresh.created_at <= now - ABANDONED_AFTER
        if (!abandoned && (looked.get(row.id) ?? fresh.created_at) > now - LOOK_EVERY) return
        looked.set(row.id, now)
        // Only our own half-signed transaction can create this mint, so a pool on-chain means the launch went through.
        const pool = fresh.mint && fresh.pool && fresh.config ? await chain().pool(gameRef(fresh)) : null
        if (pool || abandoned) looked.delete(row.id)
        if (pool) return goLive(row.id, null)
        if (!abandoned) return
        forget(row.id)
      })
    } catch (e) {
      logError(`launch sweep ${row.id}`, e)
    }
  }
}

// ---- Settling what a wallet signed ----------------------------------------

/** hits: what rules gave for a purchase. */
export interface Settled { ok: true; signature: string; hits?: RuleHit[] }

/** One entry point for launches, swaps and purchases. Only the wallet it was prepared for may call it. */
export async function settleIntent(intentId: string, signature: string, wallet: string): Promise<Settled> {
  return oneAtATime(`intent:${intentId}`, async () => {
    const intent = getIntent(intentId)
    if (!intent) fail(404, 'no_intent', 'This request has expired. Start again.')
    if (intent.wallet !== wallet) fail(403, 'wrong_wallet', 'This was prepared for a different wallet. Switch back to that wallet and try again.')
    if (intent.kind === 'launch') {
      if (!intent.gameId) fail(409, 'no_game', 'This launch has no game attached. Start it again.')
      await confirmLaunch(intent.gameId, signature)
      return { ok: true, signature: getIntent(intentId)?.signature ?? signature }
    }
    const row = intent.gameId ? gameById(intent.gameId) : undefined
    if (!row) fail(404, 'not_found', 'This game no longer exists.')

    if (intent.kind === 'swap') {
      const done = await settleOnChain(intent, signature)
      forgetBalance(wallet, row.mint)
      if (!intent.signature) await refresh(row.id)
      return { ok: true, signature: done }
    }
    if (intent.kind === 'purchase') {
      const purchase = intent.data.purchase as { itemId: string; price: string } | undefined
      if (!purchase) fail(409, 'bad_intent', 'This purchase was not prepared by the shop. Start again.')
      return oneAtATime(`buy:${row.id}:${wallet}`, async () => {
        const item = economyOf(row).items.find((i) => i.id === purchase.itemId)
        // When the payment is only sent from here, a second copy can still be refused.
        // A wallet that sent it itself has already paid, and a payment is always recorded.
        const unsent = !intent.signature && (chain().mode === 'demo' || signature.length > 100)
        if (unsent && item && item.kind !== 'consumable' && owns(row, wallet, item)) fail(409, 'owned', `You already own ${item.name}.`)
        const done = await settleOnChain(intent, signature)
        recordPurchase(row, intent.id, wallet, purchase.itemId, BigInt(purchase.price), done)
        forgetBalance(wallet, row.mint)
        // The item is there. A rule that cannot be looked up now must not make it look as if the payment failed.
        const hits = await noticePurchase(row, wallet, purchase.itemId, intent.id).catch((e: unknown) => { logError(`rules for a purchase in ${row.slug}`, e); return [] })
        return { ok: true as const, signature: done, ...(hits.length ? { hits } : {}) }
      })
    }
    return fail(409, 'bad_intent', 'This request cannot be completed here. Start again.')
  })
}
