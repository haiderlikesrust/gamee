'use client'

import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { api, ApiFailure, coins, errorText } from '@/lib/client'
import { gamePlayer, gameRule, practiceRules, type GameRule, type GameToHost, type HostToGame } from '@/lib/bridge'
import { serverNow } from '@/lib/clock'
import { payHours } from '@/lib/limits'
import { listed } from '@/lib/rules'
import type { GameDetail, PlayerState, RoundNews, RuleHit } from '@/lib/types'
import { againAt } from './contest-lines'
import { coinsIn, pays, waysOf, type RunResult } from './earn'
import { newsLine } from './paid'
import { ordinal } from './units'

// What the page reports to the server while somebody plays: runs, used items, and rules
// that came true. The server decides what any of it is worth.

/** A run uses one of each consumable. Anything faster than this is a broken game, and it is not listened to. */
const USES_PER_SECOND = 4
/** The same for rules. More than this never comes from an honest game: the server counts at most five a day of each. */
const RULES_PER_RUN = 40
/** Runs a player can start again within ten seconds. A game that starts more is broken, and it would use up all the requests this player has. */
const STARTS_IN_10_S = 6
const HOUR = 3_600_000

/** The rules a game carries out for this player. Without a wallet nothing can be kept, so only what happens inside the game is left. */
export function rulesFor(p: PlayerState, g: GameDetail): GameRule[] {
  if (p.wallet === null) return practiceRules(g.economy, [...g.waitingRules, ...(g.closedRules ?? [])])
  return g.economy.rules.filter((r) => (p.rules[r.id] ?? 0) > 0).map((r) => gameRule(r, p.rules[r.id]))
}

/**
 * What a player got from a rule, in one short line. Null when there is nothing to say. Coins are not there yet: how many it
 * will be is only certain when they are paid. most: what all rules can pay then, so a line never says more than there is.
 * paused: the owner has stopped payouts for a while, so nobody knows when. hours: how often rules are paid.
 */
export function describeHit(hit: RuleHit, symbol: string, most = Infinity, paused = false, hours = 24): string | null {
  const got = hit.given.flatMap((g) => (g.do === 'item' ? [`${g.name} for free`] : g.do === 'badge' ? [`the badge ${g.name}`] : []))
  const promised = coinsIn([hit])
  const coins = Math.min(promised, Math.floor(most))
  return [
    got.length > 0 && `You got ${listed(got)}.`,
    promised > 0 && (coins < 1 ? `It would pay ${symbol}, but the pot ${hours === 24 ? 'for today ' : ''}is still empty.` : `${got.length ? 'It is also worth' : 'That is worth'} up to ${coins.toLocaleString('en-US')} ${symbol}, paid ${paused ? 'when payouts run again' : hours === 24 ? 'when the day ends' : `within ${hours === 1 ? 'the hour' : `${hours} hours`}`}.`),
    hit.note,
  ].filter(Boolean).join(' ') || null
}

export interface RunLive { game: GameDetail; player: PlayerState | null; session: { id: string; player: PlayerState } | null }

export function useRuns({ mint, live, openSession, reopen, post, say, onChanged, onResult }: {
  mint: string
  live: RefObject<RunLive>
  openSession: () => Promise<{ id: string }>
  /** Loads the game again, with what the creator or an event has changed. */
  reopen: () => void
  post: (m: HostToGame) => void
  say: (text: string, tone?: 'plain' | 'bad') => void
  /** Coins, items or scores changed. */
  onChanged: () => void
  /** A run is over, and this is what it was worth. */
  onResult?: (r: RunResult) => void
}) {
  /** The run being played. Null inside when the server did not count it. A run belongs to the session that started it. */
  const current = useRef<Promise<{ sessionId: string; runId: string } | null> | null>(null)
  /** Items and rules of the run, reported one after another. */
  const queue = useRef({ last: Promise.resolve(), times: [] as number[], rules: 0, starts: [] as number[] })
  /** Why the server did not count this run. Told in full when it is over, because there is no room to read during one. */
  const uncounted = useRef<string | null>(null)

  /** Tells somebody who is playing for a prize that its time is nearly up, and then that it is over. */
  const bells = useRef<ReturnType<typeof setTimeout>[]>([])
  const quiet = useCallback(() => { bells.current.forEach(clearTimeout); bells.current = [] }, [])
  useEffect(() => quiet, [quiet])
  const ring = useCallback(() => {
    quiet()
    const { game: g, session: s } = live.current
    if (!s?.player.wallet || s.player.wallet === g.creator) return
    const at = (ts: number, text: string) => { const ms = ts - serverNow(); if (ms > 0 && ms < HOUR) bells.current.push(setTimeout(() => say(text), ms)) }
    for (const c of g.contests.filter((x) => x.state === 'running')) {
      at(c.endsAt - 60_000, `“${c.name}” ends in a minute. A run counts when it ends.`)
      at(c.endsAt, c.every !== 'event' && g.economy.treasury.contests.some((x) => x.id === c.id && againAt(c, x) === c.endsAt) ? `“${c.name}” is over. This run counts for its next round.` : `“${c.name}” is over. This run does not count for it.`)
    }
  }, [live, say, quiet])

  const start = useCallback(() => {
    uncounted.current = null
    const q = queue.current, now = Date.now()
    q.rules = 0
    q.starts = q.starts.filter((t) => now - t < 10_000)
    if (q.starts.length >= STARTS_IN_10_S) {
      current.current = null
      uncounted.current = 'It started right after many others.'
      return
    }
    q.starts.push(now)
    const begin = async (sessionId: string) => {
      const { runId, reload } = await api<{ runId: string; reload: boolean }>(`/api/games/${mint}/run`, { body: { sessionId, action: 'start' } })
      if (!reload) {
        ring()
        return { sessionId, runId }
      }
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
  }, [mint, live, openSession, reopen, say, ring])

  /** Tells the player about rules, inside the game where they are looking. */
  const tell = useCallback((hits: RuleHit[]) => {
    const { symbol, rulePot, payoutsPaused, economy } = live.current.game
    for (const h of hits) { const text = describeHit(h, symbol, rulePot?.coins, payoutsPaused, payHours(economy.treasury.rulePay)); if (text) post({ t: 'given', ruleId: h.rule, text }) }
  }, [live, post])

  const end = useCallback(async ({ score, plain, rules }: Extract<GameToHost, { t: 'runEnd' }>) => {
    const pending = current.current
    current.current = null
    const played = await pending
    quiet()
    const { game: g, session: s } = live.current
    const practice = !s?.player.wallet
    if (!played) {
      if (uncounted.current) say(`That run was not counted. ${uncounted.current}`, 'bad')
      if (score > 0) onResult?.({ score, practice, counted: false, coins: 0 })
      return
    }
    // A run that has ended takes no more items and rules, so what happened in it goes first.
    await queue.current.last
    try {
      const r = await api<{ accepted: boolean; reason?: string; rank?: number; hits?: RuleHit[]; news?: RoundNews[] }>(`/api/games/${mint}/run`, { body: { ...played, action: 'end', score, plain, rules } })
      // A run without points can still have fulfilled a rule.
      const brought = coinsIn(r.hits ?? [])
      if (score > 0 || brought > 0) onResult?.({ score, practice, counted: r.accepted, coins: brought })
      if (practice) {
        // Nothing went wrong, so this is not a refusal. A run without points has nothing to say.
        if (score > 0) say(waysOf(g).some(pays) ? `${coins(score)} points. With a wallet the next run can earn ${g.symbol}.` : `${coins(score)} points. With a wallet the next run is ranked.`)
      } else if (r.accepted && score > 0) {
        const news = newsLine(r.news)
        say(`${coins(score)} points${r.rank ? `. You are ${ordinal(r.rank)} today.` : ', saved.'}${news ? ` ${news}` : ''}`)
      }
      else if (!r.accepted) say(r.reason ?? 'That run was not ranked.')
      tell(r.hits ?? [])
      if (r.accepted) onChanged()
    } catch (e) {
      say(`Your score did not reach the leaderboard. ${errorText(e)}`, 'bad')
    }
  }, [mint, live, say, tell, quiet, onChanged, onResult])

  /** Sends one thing that belongs to the run, after everything before it. */
  const send = useCallback(<T,>(body: object, done: (r: T) => void, failed: (e: unknown) => void) => {
    const run = current.current
    if (!run) return
    queue.current.last = queue.current.last.then(async () => {
      // Often still on its way: a game uses its items the moment a run starts.
      const playing = await run
      if (!playing) return
      try { done(await api<T>(`/api/games/${mint}/run`, { body: { ...playing, ...body } })) } catch (e) { failed(e) }
    })
  }, [mint])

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
