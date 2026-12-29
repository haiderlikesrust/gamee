import { createHash } from 'node:crypto'
import { customAlphabet } from 'nanoid'
import { secondIn } from '../mix'
import { runsByItself } from '../rules'
import { asSaid } from '../together'
import { draftSchema, TEMPLATES, type Draft, type GamePlan, type QuoteView, type RuleHit, type Signable } from '../types'
import { orderCover } from './ai/cover-orders'
import { planFor } from './ai/plan'
import { lookAgain, untried } from './ai/base-state'
import { checkLock, noteMeant, promisesOf } from './ai/lock'
import { readManifest } from './ai/policy'
import { templateDir } from './ai/templates'
import { publishTemplate, removeGameFiles } from './ai/versions'
import { saveBrief } from './brief'
import { chain } from './chain'
import { gameIdOf, newCoin, treasuryAddress } from './chain/keys'
import { closeIntent, extendIntent, getIntent, type Intent } from './chain/intents'
import { syncGame } from './chain/sync'
import { checkBaseFit, checkEconomy, checkLaunchEvents, checkRulesFit, checkSettings } from './creator'
import { addEvent, all, booksHeld, get, kvGet, kvSet, run, tx, type GameRow } from './db'
import { startNext } from './direct'
import { env, isAdmin } from './env'
import { fail, logError, parse, siteOrigin } from './http'
import { creditStarter, usdMicros } from './ledger'
import { economyOf, forgetBalance, gameById, gameBySlug, gameRef, higgsfieldOn } from './lookup'
import { owns } from './players'
import { checkPlugins, savePlugins } from './plugins/settings'
import { HOUR, MINUTE, oneAtATime } from './rate'
import { forgetGame } from './saves'
import { starterClash } from './starters'
import { noticePurchase } from './rulebook'
import { recordPurchase } from './shop'
import { stopped } from './stops'
import { imageFile } from './uploads'
import { checkWords, coinProblem, nameProblem } from './wording'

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

/** At most 31 letters before a number is added, so a short name never looks like the address of a coin, which has 32 or more. */
export function freeSlug(name: string, symbol: string): string {
  const base = (name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || symbol.toLowerCase()).slice(0, 31)
  if (!gameBySlug(base)) return base
  for (let i = 2; i <= 9; i++) if (!gameBySlug(`${base}-${i}`)) return `${base}-${i}`
  return `${base}-${suffix()}`
}

// ---- Launch ---------------------------------------------------------------

/** live: this coin is on the chain already, so there is nothing left to sign. firstBuy: what the dev buy brings and costs, to the unit. Null without one. */
export interface PreparedLaunch { gameId: string; slug: string; mint: string; signable: Signable; firstBuy: QuoteView | null; live?: true }

const baseNote = ({ template, chosen, mix }: GamePlan) => secondIn(mix) ? `This game starts from the ${TEMPLATES[template].name} base and gets parts of our ${TEMPLATES[mix!.second].name}, as its prompt asks.` : `This game starts from the ${TEMPLATES[template].name} base, ${chosen ? 'which its creator chose' : 'the closest match to its prompt'}.`

/** A launch nobody signed leaves nothing behind, no files either. */
const forget = (gameId: string) => {
  if (!get(`SELECT 1 FROM games WHERE id = ? AND status = 'launching'`, gameId)) return
  // Files first: when one of them is busy, the row stays and the next sweep tries again.
  removeGameFiles(gameId)
  tx(() => {
    for (const table of ['versions', 'events']) run(`DELETE FROM ${table} WHERE game_id = ?`, gameId)
    run(`DELETE FROM games WHERE id = ? AND status = 'launching'`, gameId)
  })
  forgetGame(gameId)
}

/** The game people play from the first minute, built before anybody signs. When it does not build there is no coin, and nothing was paid. */
async function buildFirst(gameId: string) {
  const row = gameById(gameId)!
  try {
    await publishTemplate(row)
  } catch (e) {
    logError(`first version for ${row.slug}`, e)
    // The worker looks at this base again, and takes it off the list when it is broken for everybody.
    lookAgain(row.template)
    fail(503, 'not_built', 'The game your coin would start with could not be built just now. Nothing was launched and nothing was charged. Pick another game to start from, or try again in a few minutes.')
  }
}

const WORKER_SEED = 'worker.seed'
/** The worker leaves the address of one wallet of its seed when it starts. Only an address, as on the chain. */
export const noteSeed = () => kvSet(WORKER_SEED, treasuryAddress(WORKER_SEED))
/** Whether this process and the worker make the same wallets. They read their settings separately, and a coin launched with the wrong seed keeps its treasury for good. */
export const sameSeed = () => (kvGet<string>(WORKER_SEED) ?? treasuryAddress(WORKER_SEED)) === treasuryAddress(WORKER_SEED)

const mayLaunch = () => {
  const other = !sameSeed()
  if (other) logError('launch', new Error('The website and the worker have different values of TREASURY_SEED, so nobody can launch. Stop both, check .env.local and start them again.'))
  if (other || stopped('launches')) fail(503, 'launches_stopped', 'New launches are paused on this site right now. Nothing was charged. Keep this page open and try again later.')
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * The launch of exactly this draft that this wallet has begun in the last hour. Its transaction may be signed and on its way
 * without anybody here having heard of it, and a second one beside it would make a second coin. So they get the same one to
 * sign, or the coin itself. Null when it never happened and never will.
 */
async function sameLaunch(wallet: string, of: string): Promise<PreparedLaunch | null> {
  const known = get<{ id: string; game_id: string }>(`SELECT id, game_id FROM intents WHERE wallet = ? AND kind = 'launch' AND created_at > ? AND json_extract(data, '$.of') = ? ORDER BY created_at DESC LIMIT 1`, wallet, Date.now() - HOUR, of)
  if (!known) return null
  return oneAtATime(`launch:${known.game_id}`, async () => {
    const row = gameById(known.game_id)
    if (!row?.mint) return null
    const same = { gameId: row.id, slug: row.slug, mint: row.mint, firstBuy: (getIntent(known.id)?.data.buys as QuoteView | undefined) ?? null }
    const live = { ...same, signable: { kind: 'demo' as const, intent: known.id }, live: true as const }
    if (row.status === 'live') return live
    let open = await chain().openLaunch(known.id)
    if (await chain().pool(gameRef(row))) {
      await goLive(row.id, getIntent(known.id)?.signature ?? null)
      return live
    }
    if (open?.fresh) return { ...same, signable: open.signable }
    for (let i = 0; open && i < 12; i++) {
      await wait(2000)
      open = await chain().openLaunch(known.id)
    }
    if (open) fail(503, 'pending', 'Your last try can still arrive on Solana for a few seconds. Try again in half a minute.')
    if (await chain().pool(gameRef(row))) {
      await goLive(row.id, null)
      return live
    }
    forget(row.id)
    return null
  })
}

/** One after the other for a wallet, so that two tabs cannot prepare the same coin twice. */
export const prepareLaunch = (input: unknown, wallet: string, firstBuy: bigint): Promise<PreparedLaunch> => oneAtATime(`prepare:${wallet}`, () => prepare(input, wallet, firstBuy))

async function prepare(input: unknown, wallet: string, firstBuy: bigint): Promise<PreparedLaunch> {
  mayLaunch()
  const typed = parse(draftSchema, input)
  if (firstBuy < 0n) fail(400, 'invalid', 'The first buy cannot be negative.')
  const of = createHash('sha256').update(JSON.stringify([typed, String(firstBuy)])).digest('hex')
  const same = await sameLaunch(wallet, of)
  if (same) return same
  let draft = typed
  if (!imageFile(draft.logo)) fail(400, 'no_logo', 'The logo is missing. Upload it again.')
  const links = cleanLinks(draft.links)
  // Only a wallet from ADMIN_WALLETS may launch the coin of the site itself. The wallet is the one that signed in.
  const ours = isAdmin(wallet)
  const badName = nameProblem(draft.name, ours)
  if (badName) fail(400, 'bad_name', `This name does not work. ${badName}`)
  const badSymbol = nameProblem(draft.symbol, ours)
  if (badSymbol) fail(400, 'bad_symbol', `This ticker does not work. ${badSymbol}`)
  checkWords([['The description', draft.description]], (text) => coinProblem(text, ours))
  checkEconomy(draft.economy)
  const plugins = draft.plugins ?? {}
  checkPlugins(plugins, draft)
  const clash = starterClash(draft.name, draft.symbol)
  if (clash) fail(400, clash.code, clash.text)
  if (draft.higgsfield && !higgsfieldOn()) fail(409, 'no_higgsfield', 'Higgsfield pictures are not available right now. Untick "Use Higgsfield" and launch again.')
  // Last, because it is the only check that can cost money. The template is decided here, whatever the page showed.
  const plan = await planFor(draft.prompt, { mayUseModel: true, start: draft.start, mix: draft.mix })
  // Whoever writes "last one to survive wins" and presses Launch gets that, without answering the question about it.
  draft = asSaid(plan.together, typed)
  checkEconomy(draft.economy)
  // Nor for a game that nobody has seen running yet, as long as somebody is about to look.
  const base = readManifest(templateDir(plan.template))
  if ('manifest' in base && untried(plan.template, templateDir(plan.template), base.manifest.look)) fail(503, 'not_tried', 'The game your coin starts with has just been changed on this site and is being tried out right now. That takes a few minutes. Nothing was launched and nothing was charged. Keep this page open and launch again then.')
  // No coin for a game that cannot be built. The same text gets the same answer here and on the page.
  const brief = await checkLock(draft, plan, wallet)
  checkRulesFit(draft.economy, plan.without, draft.symbol)
  const settings = checkSettings(draft.settings, plan.dials, plan.without, undefined, plan)
  checkBaseFit(plan.template, { economy: draft.economy, settings })
  const events = checkLaunchEvents(draft.events ?? [], plan.dials, plan.without)
  // What nobody has decided about the money runs by itself. The page has shown the same.
  const economy = runsByItself(draft.economy, events.length > 0, plan.buyback, plan.asked)

  // Once more, because the planner can take a while.
  mayLaunch()
  // The coin comes first: its address decides which wallet is the treasury and what the game is called in here, so both can
  // be worked out again from the chain and the seed alone. Its key is made here and never kept. A launch that is tried
  // again or given up has a coin of its own, and nobody outside can choose one.
  const coin = newCoin()
  const id = gameIdOf(coin.mint)
  const treasury = chain().treasuryAddress(coin.mint)
  // Choosing the slug and taking it happen in one transaction, so two launches cannot pick the same one.
  const slug = tx(() => {
    const free = freeSlug(draft.name, draft.symbol)
    run(`INSERT INTO games(id, slug, status, prompt, template, builder, higgsfield, name, symbol, description, logo, links, economy, settings, launch_events, creator, treasury, target_usd, created_at)
         VALUES(?,?,'launching',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, free, draft.prompt, plan.template, draft.builder, draft.higgsfield ? 1 : 0, draft.name, draft.symbol, draft.description, draft.logo,
      JSON.stringify(links), JSON.stringify(economy), JSON.stringify(settings), events.length ? JSON.stringify(events) : null, wallet, treasury, usdMicros(env().TARGET_BUDGET_USD), Date.now())
    savePlugins(id, plugins)
    saveBrief(id, brief)
    noteMeant(id, promisesOf(draft))
    return free
  })
  try {
    await buildFirst(id)
    // The chain layer adds the coin's address after the slash.
    const p = await chain().prepareLaunch({ gameId: id, coin, creator: wallet, name: draft.name, symbol: draft.symbol, metadataUri: `${siteOrigin()}/m/`, firstBuy })
    // Fees go to the wallet the signed launch names, so a page that shows another one would be a lie about money.
    if (p.mint !== coin.mint || p.treasury !== treasury) throw new Error('The launch was prepared for another coin or another treasury.')
    tx(() => {
      extendIntent(p.signable.intent, { of, buys: p.firstBuy })
      run('UPDATE games SET mint = ?, pool = ?, quote_target = ?, second = ? WHERE id = ?', p.mint, p.pool, String(p.quoteTarget), secondIn(plan.mix), id)
      addEvent(id, 'info', 'base', baseNote(plan))
    })
    return { gameId: id, slug, mint: p.mint, signable: p.signable, firstBuy: p.firstBuy }
  } catch (e) {
    // Nobody has signed anything yet, so there is nothing to keep. What a busy file keeps back is swept later.
    try { forget(id) } catch (x) { logError(`forget ${id}`, x) }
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
  // It was built before the signature. Only a launch that was prepared by an older version of the site builds it here.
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
    // One that came back from the chain alone has had its own long ago. When today's are used up, the coin gets its starter
    // money and its picture later, see ledger.ts.
    const paid = kvGet(`recovered:${gameId}`) ? true : creditStarter(gameId)
    // Only now, because a launch that nobody paid for must not cost a picture.
    if (paid) orderCover(gameId)
    if (first) addEvent(gameId, 'good', 'launch', `${row.symbol} is live. Its creator fees now pay the AI that builds the game.`)
    if (first && broken) addEvent(gameId, 'bad', 'launch', 'The starter version did not publish. Ploot will keep trying.')
    return first
  })
  if (launched && version) startFirst(gameId)
  if (launched) await refresh(gameId)
}

/** The creator is watching, so the first build is in line at once. The worker does the same every few seconds, so nothing is lost when it does not work here. */
function startFirst(gameId: string) {
  if (booksHeld() || kvGet(`recovered:${gameId}`)) return
  try { tx(() => startNext(gameById(gameId)!)) } catch (e) { logError(`first build of ${gameId}`, e) }
}

/** The worker syncs on its own schedule. This only makes the new price show up right away. */
async function refresh(gameId: string) {
  await syncGame(gameId).catch((e: unknown) => logError(`sync ${gameId}`, e))
}

/** Without a signature: the wallet never said whether it signed, so only the chain knows. */
export async function confirmLaunch(gameId: string, signature?: string): Promise<{ slug: string; mint: string }> {
  return oneAtATime(`launch:${gameId}`, async () => {
    const row = gameById(gameId)
    if (!row) fail(404, 'not_found', 'This launch has expired. Start it again. No coins were created.')
    if (row.status === 'live' && row.version_n) return { slug: row.slug, mint: row.mint! }
    const intent = launchIntent(gameId)
    if (row.status === 'live') await goLive(gameId, intent?.signature ?? null)
    else {
      if (!intent) fail(409, 'no_intent', 'This launch was never prepared. Start it again.')
      if (signature || intent.signature) await goLive(gameId, await settleOnChain(intent, signature ?? ''))
      else {
        // On the demo chain nothing happens before the page has said so.
        const open = chain().mode === 'demo' ? null : await chain().openLaunch(intent.id)
        if (await chain().pool(gameRef(row))) await goLive(gameId, null)
        else if (open) fail(503, 'pending', 'This launch is not on Solana yet. If you signed it, it can still arrive for about a minute. Check again then.')
        else {
          forget(gameId)
          fail(404, 'not_found', 'That launch never reached Solana. No coin was made and nothing was spent. You can launch again.')
        }
      }
      forgetBalance(row.creator, row.mint)
    }
    return { slug: row.slug, mint: row.mint! }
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
  const rows = all<GameRow>(`SELECT * FROM games WHERE origin = 'launched' AND (status = 'launching' OR (status = 'live' AND version_n IS NULL)) ORDER BY created_at LIMIT 200`)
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
        const pool = fresh.mint && fresh.pool && fresh.config === null ? await chain().pool(gameRef(fresh)) : null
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
