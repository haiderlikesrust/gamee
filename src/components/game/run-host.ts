'use client'

import { useCallback, useRef, type RefObject } from 'react'
import { api, ApiFailure, coins, errorText } from '@/lib/client'
import { gamePlayer, gameRule, practiceRules, type GameRule, type GameToHost, type HostToGame } from '@/lib/bridge'
import type { GameDetail, PlayerState, RuleHit } from '@/lib/types'
import { ordinal } from './units'

// What the page reports to the server while somebody plays: runs, used items, and rules
// that came true. The server decides what any of it is worth.

/** A run uses one of each consumable. Anything faster than this is a broken game, and it is not listened to. */
const USES_PER_SECOND = 4
/** The same for rules. More than this never comes from an honest game: the server counts at most five a day of each. */
const RULES_PER_RUN = 40

/** The rules a game carries out for this player. Without a wallet nothing can be kept, so only what happens inside the game is left. */
export function rulesFor(p: PlayerState, g: GameDetail): GameRule[] {
  if (p.wallet === null) return practiceRules(g.economy, g.waitingRules)
  return g.economy.rules.filter((r) => (p.rules[r.id] ?? 0) > 0).map((r) => gameRule(r, p.rules[r.id]))
}

/** What a player got from a rule, as one short line. Null when there is nothing to say. */
export function describeHit(hit: RuleHit, symbol: string): string | null {
  const got = hit.given.map((g) => (g.do === 'item' ? `${g.name} for free` : g.do === 'badge' ? `the badge ${g.name}` : `up to ${g.coins.toLocaleString('en-US')} ${symbol}, paid after today`))
  if (!got.length) return hit.note
  return `You got ${got.length > 1 ? `${got.slice(0, -1).join(', ')} and ` : ''}${got.at(-1)}${hit.note ? `. ${hit.note}` : ''}`
}

export interface RunLive { game: GameDetail; player: PlayerState | null; session: { id: string; player: PlayerState } | null }

export function useRuns({ slug, live, openSession, reopen, post, say, onChanged }: {
  slug: string
  live: RefObject<RunLive>
  openSession: () => Promise<{ id: string }>
  /** Loads the game again, with what the creator or an event has changed. */
  reopen: () => void
  post: (m: HostToGame) => void
  say: (text: string, tone?: 'plain' | 'bad') => void
  /** Coins, items or scores changed. */
  onChanged: () => void
}) {
  /** The run being played. Null inside when the server did not count it. A run belongs to the session that started it. */
  const current = useRef<Promise<{ sessionId: string; runId: string } | null> | null>(null)
  /** Items and rules of the run, reported one after another. */
  const queue = useRef({ last: Promise.resolve(), times: [] as number[], rules: 0 })
  /** Why the server did not count this run. Told in full when it is over, because there is no room to read during one. */
  const uncounted = useRef<string | null>(null)

  const start = useCallback(() => {
    uncounted.current = null
    queue.current.rules = 0
    const begin = async (sessionId: string) => {
      const { runId, reload } = await api<{ runId: string; reload: boolean }>(`/api/games/${slug}/run`, { body: { sessionId, action: 'start' } })
      if (!reload) return { sessionId, runId }
      // Nothing is lost yet, and this run would be played by the wrong rules.
      reopen()
      say('An event has changed this game, so it opens again.')
      return null
    }
    current.current = (async () => {
      const id = live.current.session?.id
      if (!id) return null
      try {
        return await begin(id)
      } catch (e) {
        // Sessions run out when a tab stays open for long. One new session is enough to go on.
        if (e instanceof ApiFailure && (e.status === 404 || e.status === 410)) return begin((await openSession()).id)
        throw e
      }
    })().catch((e: unknown) => {
      uncounted.current = errorText(e)
      say('This run is not being counted.', 'bad')
      return null
    })
  }, [slug, live, openSession, reopen, say])

  /** Tells the player about rules, inside the game where they are looking. */
  const tell = useCallback((hits: RuleHit[]) => {
    for (const h of hits) { const text = describeHit(h, live.current.game.symbol); if (text) post({ t: 'given', ruleId: h.rule, text }) }
  }, [live, post])

  const end = useCallback(async ({ score, plain, rules }: Extract<GameToHost, { t: 'runEnd' }>) => {
    const pending = current.current
    current.current = null
    const played = await pending
    if (!played) {
      if (uncounted.current) say(`That run was not counted. ${uncounted.current}`, 'bad')
      return
    }
    // A run that has ended takes no more items and rules, so what happened in it goes first.
    await queue.current.last
    try {
      const r = await api<{ accepted: boolean; reason?: string; rank?: number; hits?: RuleHit[] }>(`/api/games/${slug}/run`, { body: { ...played, action: 'end', score, plain, rules } })
      if (r.accepted && score > 0) say(r.rank ? `${coins(score)} points. You are ${ordinal(r.rank)} today.` : `${coins(score)} points, saved.`)
      else if (!r.accepted) say(r.reason ?? 'That run was not ranked.')
      tell(r.hits ?? [])
      if (r.accepted) onChanged()
    } catch (e) {
      say(`Your score did not reach the leaderboard. ${errorText(e)}`, 'bad')
    }
  }, [slug, say, tell, onChanged])

  /** Sends one thing that belongs to the run, after everything before it. */
  const send = useCallback(<T,>(body: object, done: (r: T) => void, failed: (e: unknown) => void) => {
    const run = current.current
    if (!run) return
    queue.current.last = queue.current.last.then(async () => {
      // Often still on its way: a game uses its items the moment a run starts.
      const playing = await run
      if (!playing) return
      try { done(await api<T>(`/api/games/${slug}/run`, { body: { ...playing, ...body } })) } catch (e) { failed(e) }
    })
  }, [slug])

  const use = useCallback((itemId: string) => {
    const { session: s, game: g, player: mine } = live.current
    const item = g.economy.items.find((i) => i.id === itemId && i.kind === 'consumable')
    const now = Date.now()
    const q = queue.current
    q.times = q.times.filter((t) => now - t < 1000)
    // Practice runs cost nothing, and nobody can use what they do not have.
    if (!current.current || !item || !s?.player.wallet || !(mine ?? s.player).inventory[itemId] || q.times.length >= USES_PER_SECOND) return
    q.times.push(now)
    send<{ player: PlayerState }>({ action: 'use', itemId }, ({ player }) => {
      post({ t: 'player', player: gamePlayer(player) })
      onChanged()
    }, (e) => {
      // The game used more than there was. Nothing is left to take, so there is nothing to tell.
      if (e instanceof ApiFailure && e.code === 'none_left') return
      say(`${item.name} was not taken from your items. ${errorText(e)}`, 'bad')
    })
  }, [live, send, post, say, onChanged])

  /** The game says that a rule came true. */
  const rule = useCallback((ruleId: string) => {
    const { session: s, game: g } = live.current
    if (!s?.player.wallet || !g.economy.rules.some((r) => r.id === ruleId) || queue.current.rules >= RULES_PER_RUN) return
    queue.current.rules++
    send<{ hits: RuleHit[] }>({ action: 'rule', ruleId }, ({ hits }) => {
      tell(hits)
      if (hits.some((h) => h.given.length)) onChanged()
    }, (e) => say(`What you earned just now was not saved. ${errorText(e)}`, 'bad'))
  }, [live, send, tell, say, onChanged])

  return { start, end, use, rule }
}
