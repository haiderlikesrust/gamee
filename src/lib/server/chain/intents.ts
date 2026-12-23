import { customAlphabet } from 'nanoid'
import { get, run, tx } from '../db'
import type { IntentKind } from './types'

// An intent is a thing the server prepared and is waiting for a wallet to sign.
// It holds what the server decided (amounts, mint, destination), so settling
// never has to trust anything the browser sends back.

const newId = customAlphabet('0123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz', 20)

export interface Intent {
  id: string
  kind: IntentKind
  gameId: string | null
  wallet: string
  data: Record<string, unknown>
  status: 'open' | 'done'
  signature: string | null
  createdAt: number
  expiresAt: number
}

interface IntentRow {
  id: string; kind: IntentKind; game_id: string | null; wallet: string; data: string
  status: string; signature: string | null; created_at: number; expires_at: number
}

/** Carries a plain sentence for the user plus a code for the UI. */
export class ChainError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'ChainError'
  }
}

/** data must be JSON. Store base-unit amounts as decimal strings. */
export function createIntent(i: { kind: IntentKind; gameId: string | null; wallet: string; data: Record<string, unknown>; ttlMs: number }): string {
  const id = newId()
  const now = Date.now()
  run('INSERT INTO intents(id, kind, game_id, wallet, data, created_at, expires_at) VALUES(?,?,?,?,?,?,?)',
    id, i.kind, i.gameId, i.wallet, JSON.stringify(i.data), now, now + i.ttlMs)
  return id
}

export function getIntent(id: string): Intent | undefined {
  const r = get<IntentRow>('SELECT * FROM intents WHERE id = ?', id)
  if (!r) return undefined
  return {
    id: r.id, kind: r.kind, gameId: r.game_id, wallet: r.wallet, data: JSON.parse(r.data) as Record<string, unknown>,
    status: r.status === 'done' ? 'done' : 'open', signature: r.signature, createdAt: r.created_at, expiresAt: r.expires_at,
  }
}

/** Adds fields to an open intent. */
export function extendIntent(id: string, data: Record<string, unknown>) {
  tx(() => {
    const i = getIntent(id)
    if (!i || i.status !== 'open') throw new ChainError('intent_closed', 'This request was already used. Start again.')
    run('UPDATE intents SET data = ? WHERE id = ?', JSON.stringify({ ...i.data, ...data }), id)
  })
}

/**
 * Marks an intent as settled by one signature. Returns true for the call that
 * closed it and false for a repeat with the same signature. One signature can
 * never close two intents.
 */
export function closeIntent(id: string, signature: string): boolean {
  return tx(() => {
    const i = getIntent(id)
    if (!i) throw new ChainError('intent_missing', 'We could not find that request. Start again.')
    if (i.status === 'done') {
      if (i.signature === signature) return false
      throw new ChainError('intent_closed', 'This request was already completed with a different transaction.')
    }
    if (get('SELECT 1 FROM intents WHERE signature = ?', signature)) {
      throw new ChainError('signature_used', 'That transaction was already used for something else.')
    }
    run(`UPDATE intents SET status = 'done', signature = ? WHERE id = ?`, signature, id)
    return true
  })
}
