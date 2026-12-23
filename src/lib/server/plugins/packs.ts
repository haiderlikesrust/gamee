import { z } from 'zod'
import { USDC_DECIMALS, type PackInfo, type SpotOrder } from '../../types'
import { env } from '../env'
import { fail, logError, redact } from '../http'
import { MINUTE, SECOND } from '../rate'

// Collector Crypt's pack API (docs.collectorcrypt.com/gacha/api, read 2026-12-22).
// Only live mode may call it. Their terms want written approval first, and
// env.ts refuses to start live mode on mainnet without it.
//
// None of these calls moves money. A payment is a transaction the player
// signed, and sending the same one again cannot pay twice.

export const PACK_SITE = 'https://collectorcrypt.com'
const HOSTS = {
  devnet: { api: 'https://dev-gacha.collectorcrypt.com', pictures: 'https://nft-dev.collectorcrypt.com' },
  mainnet: { api: 'https://gacha.collectorcrypt.com', pictures: 'https://nft.collectorcrypt.com' },
} as const

function hosts() {
  const mode = env().CHAIN_MODE
  if (mode === 'demo') throw new Error('Demo mode must never reach a real pack.')
  return HOSTS[mode]
}

/** The request may or may not have arrived. Whoever calls has to find out before doing anything new. */
export class NoAnswer extends Error {}

async function call(path: string, body?: unknown, timeout = 12 * SECOND): Promise<{ status: number; data: unknown }> {
  const key = env().COLLECTOR_CRYPT_API_KEY
  try {
    const res = await fetch(hosts().api + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { accept: 'application/json', ...(body !== undefined && { 'content-type': 'application/json' }), ...(key && { 'x-api-key': key }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
      cache: 'no-store',
    })
    return { status: res.status, data: await res.json() }
  } catch (e) {
    throw new NoAnswer(`${path.split('?')[0]}: ${e instanceof Error ? redact(e.message) : 'no answer'}`)
  }
}

function read<T>(schema: z.ZodType<T>, path: string, r: { status: number; data: unknown }): T {
  const ok = schema.safeParse(r.data)
  if (ok.success) return ok.data
  throw new NoAnswer(`${path} answered ${r.status} with something unexpected: ${JSON.stringify(r.data)?.slice(0, 200)}`)
}

const text = (max: number) => z.string().transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, max))
/** Their error bodies: {error, code?, details?}. */
const problem = (data: unknown) => {
  const d = (data ?? {}) as Record<string, unknown>
  return { code: String(d.code ?? ''), text: `${d.error ?? ''} ${d.details ?? ''}`.trim().slice(0, 200) }
}

// ---- What is for sale ---------------------------------------------------------

const TIERS = ['common', 'uncommon', 'rare', 'epic'] as const
const perTier = <T extends z.ZodType>(value: T) => z.object({ common: value, uncommon: value, rare: value, epic: value })
const machineSchema = z.object({
  code: z.string(), name: text(60), price: z.number().positive().max(100_000), contains: z.number().nullish(), lowThreshold: z.number().nullish(),
  odds: perTier(z.number().min(0).max(1)),
  tierRanges: perTier(z.object({ start: z.number().min(0), end: z.number().min(0) })),
  stock: perTier(z.number()),
})
const statusSchema = z.object({ machineStatus: z.string(), gachas: z.array(z.object({ code: z.string(), isOpen: z.boolean().nullish() })) })

export interface Machine { info: PackInfo; soldOut: boolean }

const seen = new Map<string, { at: number; value: Promise<Machine> }>()
/** For tests. */
export const forgetMachines = () => seen.clear()

/** Price, odds and stock, less than `maxAge` old. Zero always asks. */
export function machine(code: string, maxAge = 20 * SECOND): Promise<Machine> {
  const cached = seen.get(code)
  if (cached && Date.now() - cached.at < maxAge) return cached.value
  const value = readMachine(code)
  seen.set(code, { at: Date.now(), value })
  value.catch(() => { if (seen.get(code)?.value === value) seen.delete(code) })
  return value
}

async function readMachine(code: string): Promise<Machine> {
  const path = `/api/machines/${encodeURIComponent(code)}`
  const [one, all] = await Promise.all([call(path), call('/api/status')])
  if (one.status === 404) fail(409, 'no_pack', 'This pack is no longer offered. Pick another one.')
  const m = read(machineSchema, path, one)
  const status = read(statusSchema, '/api/status', all)
  const sum = TIERS.reduce((s, t) => s + m.odds[t], 0)
  // The sheet explains one card and four chances. Anything else must not be sold under that explanation.
  if (m.code !== code || (m.contains ?? 1) > 1 || Math.abs(sum - 1) > 0.001) throw new NoAnswer(`${path} describes a pack this site cannot explain.`)
  const open = status.machineStatus === 'running' && status.gachas.some((g) => g.code === code && g.isOpen === true)
  // Their own limits: below them generatePack answers "Machine is empty".
  const stocked = m.stock.common >= Math.max(1, m.lowThreshold ?? 50) && m.stock.uncommon >= 5 && m.stock.rare >= 5 && m.stock.epic >= 5
  return {
    info: {
      id: code, name: m.name, usdc: String(Math.round(m.price * 10 ** USDC_DECIMALS)),
      odds: TIERS.map((t) => ({ tier: t[0]!.toUpperCase() + t.slice(1), chance: m.odds[t], from: m.tierRanges[t].start, to: m.tierRanges[t].end })),
    },
    soldOut: !open || !stocked,
  }
}

// ---- Buying -------------------------------------------------------------------

const packSchema = z.object({ memo: z.string().regex(/^[\w-]{8,100}$/), payMemo: z.string().max(300), transaction: z.string().min(100).max(4000) })
export interface PreparedPack { memo: string; payMemo: string; base64: string }

/** Asks for a payment transaction. Nothing is bought until the player signs it and it is sent. `kept` is added when it is sold out. */
export async function generatePack(wallet: string, code: string, kept = ''): Promise<PreparedPack> {
  const r = await call('/api/generatePack', { playerAddress: wallet, packType: code })
  if (r.status === 200) {
    const p = read(packSchema, '/api/generatePack', r)
    // payMemo fixes the odds and the card list. It has to belong to this memo.
    if (!new RegExp(`^${p.memo}:open:v\\d+:c[0-9a-f]{64}$`).test(p.payMemo)) throw new NoAnswer('/api/generatePack sent a memo in an unknown form.')
    return { memo: p.memo, payMemo: p.payMemo, base64: p.transaction }
  }
  const p = problem(r.data)
  if (r.status === 403) fail(409, 'wallet_refused', 'Collector Crypt does not sell packs to this wallet. Nothing was sent.')
  if (r.status === 429) fail(429, 'busy', 'You prepared this pack many times without paying. Try again in a few minutes.')
  if (r.status === 503) fail(503, 'busy', 'Many packs are being opened right now. Try again in a moment.')
  if (/machine is (?:empty|low)/i.test(p.text)) return soldOut(kept)
  // "Machine is off" and "Machine is off balance". The cards are still there, and it often passes within minutes.
  if (/machine is off/i.test(p.text)) fail(409, 'paused', `This pack is paused for a moment. Nothing was sent.${kept} Try again soon or pick another one.`)
  if (r.status === 400) {
    // Says that something in our own request is wrong, not that the pack is gone.
    logError('pack request refused', `${code}: ${p.code} ${p.text}`)
    fail(409, 'refused', 'The seller could not use this request. Nothing was sent.')
  }
  throw new NoAnswer(`/api/generatePack answered ${r.status}: ${p.text}`)
}

export const soldOut = (kept = ''): never => fail(409, 'sold_out', `This pack is sold out right now. Nothing was sent.${kept} Pick another one or come back later.`)

/** Hands over the signed payment. Neither a yes nor a no from them is proof. The chain decides. */
export async function submitPayment(base64: string): Promise<void> {
  const r = await call('/api/submitTransaction', { signedTransaction: base64 }, 40 * SECOND)
  const d = (r.data ?? {}) as Record<string, unknown>
  if (r.status !== 200 || d.success !== true) logError('pack payment not taken', `${r.status} ${problem(r.data).code} ${problem(r.data).text}`)
}

// ---- Opening ------------------------------------------------------------------

export type Card = NonNullable<SpotOrder['card']>
const attribute = z.object({ trait_type: z.string(), value: z.union([z.string(), z.number(), z.boolean(), z.null()]).transform((v) => String(v ?? '')) })
const openedSchema = z.object({
  success: z.literal(true), nft_address: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/), transactionSignature: z.string().max(120).nullish(),
  nftWon: z.object({ content: z.object({ metadata: z.object({ name: text(120), attributes: z.array(attribute).catch([]) }) }) }).nullish().catch(null),
  insuredValue: z.coerce.number().min(0).catch(0), rarity: text(20).catch(''), hyperTier: z.object({ label: text(20) }).nullish().catch(null),
})

export type Opening =
  | { state: 'opened'; card: Card; signature: string | null }
  /** Not opened yet. The same call may work later. */
  | { state: 'waiting' | 'not_covered' }
  /** Unknown, or past the deadline. */
  | { state: 'gone' }

/** Opens a paid pack. It never charges and never sends a second card: a repeat gets the same card back. */
export async function openPack(memo: string): Promise<Opening> {
  const r = await call('/api/openPack', { memo }, 25 * SECOND)
  const d = (r.data ?? {}) as Record<string, unknown>
  if (r.status === 200 && typeof d.nft_address === 'string') {
    const o = read(openedSchema, '/api/openPack', r)
    const facts = new Map((o.nftWon?.content.metadata.attributes ?? []).map((a) => [a.trait_type, a.value]))
    return {
      state: 'opened', signature: o.transactionSignature ?? null,
      card: {
        mint: o.nft_address, name: o.nftWon?.content.metadata.name || 'Graded card',
        grade: [facts.get('Grading Company'), facts.get('The Grade')].filter(Boolean).join(' ').slice(0, 40),
        valueUsd: o.insuredValue, tier: o.hyperTier?.label || o.rarity, rarity: o.rarity,
        image: `${hosts().pictures}/front/${o.nft_address}?width=512`,
      },
    }
  }
  if (r.status === 409 && d.code === 'PACK_NOT_COVERED') return { state: 'not_covered' }
  if (r.status === 400) return { state: 'gone' }
  if (r.status === 200 || r.status === 404) return { state: 'waiting' }
  throw new NoAnswer(`/api/openPack answered ${r.status}: ${problem(r.data).text}`)
}

const recordSchema = z.object({
  pack: z.object({ status: z.string().nullish(), webhook_received: z.boolean().nullish(), refunded: z.boolean().nullish(), refund_transaction_signature: z.string().nullish(), transaction_signature: z.string().nullish() }).nullable(),
  send: z.object({ nft_address: z.string().nullish(), transaction_signature: z.string().nullish(), status: z.string().nullish(), webhook_sent: z.boolean().nullish() }).nullable(),
})

export interface PackRecord {
  paid: boolean
  /** The card is on its way or there. Ask openPack for it. */
  sent: boolean
  refunded: boolean
  refundSignature: string | null
}

/** Everything the seller has on record for one memo. */
export async function packRecord(memo: string): Promise<PackRecord> {
  const path = '/api/pack/status'
  const r = await call(`${path}?memo=${encodeURIComponent(memo)}`)
  if (r.status !== 200) throw new NoAnswer(`${path} answered ${r.status}.`)
  const { pack, send } = read(recordSchema, path, r)
  return {
    paid: pack?.status === 'confirmed' || pack?.webhook_received === true,
    sent: send?.status === 'confirmed' || send?.webhook_sent === true || !!send?.transaction_signature,
    refunded: pack?.refunded === true, refundSignature: pack?.refund_transaction_signature ?? null,
  }
}

/** This route is one of the few that refuse a wrong key. */
export async function packKeyWorks(): Promise<boolean> {
  const r = await call('/api/v1/machines', undefined, 20 * SECOND)
  if (r.status === 401 || r.status === 403) return false
  if (r.status === 200) return true
  throw new NoAnswer(`/api/v1/machines answered ${r.status}.`)
}

export const LINKS = {
  pack: (code: string) => `${PACK_SITE}/gacha/${code}`,
  card: (mint: string) => `${PACK_SITE}/assets/solana/${mint}`,
  proof: (memo: string) => `${hosts().api}/verify/${memo}`,
}
/** A pack paid for has to be opened within this time, counted from generatePack. */
export const OPEN_WITHIN = 120 * MINUTE
