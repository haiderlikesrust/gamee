'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { api, ApiFailure, coins, errorText } from '@/lib/client'
import { gamePlayer, gameRule, practiceRules, type GameRule, type GameToHost, type HostToGame } from '@/lib/bridge'
import { serverNow } from '@/lib/clock'
import { NOBODY_LINE, somebodyPlayed } from '@/lib/fair'
import type { FairAnswer } from '@/lib/fair-wire'
import { listed } from '@/lib/rules'
import type { GameDetail, PlayerState, RoundNews, RuleHit } from '@/lib/types'
import { againAt } from './contest-lines'
import { coinsIn, payHoursNow, pays, waysOf, type RunResult } from './earn'
import { Post, stoodStill } from './late'
import { newsLine } from './paid'
import { ordinal } from './units'
import type { Begun, Visit } from './visit'

// What the page reports to the server while somebody plays: runs, used items, and rules
// that came true. The server decides what any of it is worth.

/** A run uses one of each consumable. Anything faster than this is a broken game, and it is not listened to. */
const USES_PER_SECOND = 4
/** The same for rules. More than this never comes from an honest game: the server counts at most five a day of each. */
const RULES_PER_RUN = 40
/** Runs a player can start again within ten seconds. A game that starts more is broken, and it would use up all the requests this player has. */
const STARTS_IN_10_S = 6
/** Milliseconds in which something that happened during a run is tried again. The end of it is tried for longer. */
const DURING = 120_000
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

export function useRuns({ mint, live, visit, openSession, reopen, post, say, onChanged, onResult }: {
  mint: string
  live: RefObject<RunLive>
  /** Keeps the tapes. */
  visit: Pick<Visit, 'told'>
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
  /** Which run of which load that is. */
  const place = useRef<Begun | null>(null)
  /** Everything about a run goes through here, until the server has it. */
  const [mail] = useState(() => new Post())
  const still = useRef<() => number>(() => 0)
  useEffect(() => {
    const now = () => void mail.hurry()
    window.addEventListener('online', now)
    return () => window.removeEventListener('online', now)
  }, [mail])
  /** Items and rules of the run, reported one after another. */
  const queue = useRef({ last: Promise.resolve(), times: [] as number[], rules: 0, starts: [] as number[], nth: {} as Record<string, number> })
  /** Why the server did not count this run. Told in full when it is over, because there is no room to read during one. */
  const uncounted = useRef<string | null>(null)
  /** It goes on from saved progress, so it counts nowhere. */
  const carries = useRef(false)

  /** Tells somebody who is playing for a prize that its time is nearly up, and then that it is over. */
  const bells = useRef<ReturnType<typeof setTimeout>[]>([])
  const quiet = useCallback(() => { bells.current.forEach(clearTimeout); bells.current = [] }, [])
  useEffect(() => quiet, [quiet])
  const ring = useCallback(() => {
    quiet()
    const { game: g, session: s } = live.current
    if (!s?.player.wallet || s.player.wallet === g.creator) return
    const at = (ts: number, text: string) => { const ms = ts - serverNow(); if (ms > 0 && ms < HOUR) bells.current.push(setTimeout(() => say(text), ms)) }
    for (const c of g.contests.filter((x) => x.state === 'running' && !s.player.rests?.[x.id])) {
      at(c.endsAt - 60_000, `“${c.name}” ends in a minute. A run counts when it ends.`)
      at(c.endsAt, c.every !== 'event' && g.economy.treasury.contests.some((x) => x.id === c.id && againAt(c, x) === c.endsAt) ? `“${c.name}” is over. This run counts for its next round.` : `“${c.name}” is over. This run does not count for it.`)
    }
  }, [live, say, quiet])

  const start = useCallback((begun: Begun, carried = false) => {
    uncounted.current = null
    carries.current = carried
    place.current = begun
    const { sessionId: given, ...fair } = begun
    const q = queue.current, now = Date.now()
    q.rules = 0
    q.nth = {}
    still.current = stoodStill()
    q.starts = q.starts.filter((t) => now - t < 10_000)
    if (q.starts.length >= STARTS_IN_10_S) {
      current.current = null
      uncounted.current = 'It started right after many others.'
      return
    }
    q.starts.push(now)
    const begin = async (sessionId: string) => {
      const { runId, reload } = await api<{ runId: string; reload: boolean }>(`/api/games/${mint}/run`, { body: { sessionId, action: 'start', ...fair, ...(carried && { carried }) } })
      if (!reload) {
        if (!carried) ring()
        return { sessionId, runId }
      }
      // Nothing is lost yet, and this run would be played by the wrong rules.
      reopen()
      say('This game has just changed, so it opens again.')
      return null
    }
    current.current = (async () => {
      // The run belongs to the session its seed was given to.
      const id = given ?? live.current.session?.id
      if (!id) return null
      // The one before is still on its way, and the server would think that it was left.
      if (!await mail.hurry()) throw new ApiFailure('Your last score is not sent yet, because there is no connection.', 0, 'offline')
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
  }, [mint, live, openSession, reopen, say, ring, mail])

  /** Tells the player about rules, inside the game where they are looking. */
  const tell = useCallback((hits: RuleHit[]) => {
    const { game } = live.current, { symbol, rulePot, payoutsPaused } = game
    for (const h of hits) { const text = describeHit(h, symbol, rulePot?.coins, payoutsPaused, payHoursNow(game)); if (text) post({ t: 'given', ruleId: h.rule, text }) }
  }, [live, post])

  const end = useCallback(async ({ score, plain, rules, played: did }: Extract<GameToHost, { t: 'runEnd' }>) => {
    const pending = current.current, fair = place.current, slept = still.current(), carried = carries.current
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
      // Whoever closes the page now has still sent it.
      const r = await mail.send((late, signal) => api<{ accepted: boolean; reason?: string; rank?: number; hits?: RuleHit[]; news?: RoundNews[] } & FairAnswer>(`/api/games/${mint}/run`, { body: { ...played, action: 'end', score, plain, rules, played: did, lost: slept + late }, keepalive: true, signal }), {
        onWait: () => say('There is no connection right now. Leave this page open, and your score is sent as soon as it is back.', 'bad'),
      })
      if (fair) visit.told(r, { visit: fair.visit, sessionId: played.sessionId }, waysOf(g).length > 0)
      // A run without points can still have fulfilled a rule.
      const brought = coinsIn(r.hits ?? []), nobody = !r.accepted && did !== undefined && !somebodyPlayed(did)
      if (score > 0 || brought > 0) onResult?.({ score, practice, counted: r.accepted, coins: brought, ...(nobody && { nobody }), ...(carried && { carried: true as const }) })
      if (practice) {
        // Nothing went wrong, so this is not a refusal. A run without points has nothing to say.
        if (score > 0 && !carried) say(waysOf(g).some(pays) ? `${coins(score)} points. With a wallet the next run can earn ${g.symbol}.` : `${coins(score)} points. With a wallet the next run is ranked.`)
      } else if (r.accepted && score > 0) {
        const news = newsLine(r.news)
        say(`${coins(score)} points${r.rank ? `. You are ${ordinal(r.rank)} today.` : ', saved.'}${news ? ` ${news}` : ''}`)
      }
      else if (!r.accepted) say(nobody ? NOBODY_LINE : r.reason ?? 'That run was not ranked.')
      tell(r.hits ?? [])
      if (r.accepted) onChanged()
    } catch (e) {
      say(`Your score did not reach the leaderboard. ${errorText(e)}`, 'bad')
    }
  }, [mint, live, visit, say, tell, quiet, onChanged, onResult, mail])

  /** Sends one thing that belongs to the run, after everything before it. */
  const send = useCallback(<T,>(body: { action: string; itemId?: string; ruleId?: string }, done: (r: T) => void, failed: (e: unknown) => void) => {
    const run = current.current, what = `${body.action} ${body.itemId ?? body.ruleId}`, { nth } = queue.current
    if (!run) return
    const nr = nth[what] = (nth[what] ?? 0) + 1
    queue.current.last = queue.current.last.then(async () => {
      // Often still on its way: a game uses its items the moment a run starts.
      const playing = await run
      if (!playing) return
      try { done(await mail.send((_, signal) => api<T>(`/api/games/${mint}/run`, { body: { ...playing, ...body, nr }, signal }), { most: DURING })) } catch (e) { failed(e) }
    })
  }, [mint, mail])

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
    if (carries.current || !s?.player.wallet || !g.economy.rules.some((r) => r.id === ruleId) || queue.current.rules >= RULES_PER_RUN) return
    queue.current.rules++
    send<{ hits: RuleHit[] }>({ action: 'rule', ruleId }, ({ hits }) => {
      tell(hits)
      if (hits.some((h) => h.given.length)) onChanged()
    }, (e) => say(`What you earned just now was not saved. ${errorText(e)}`, 'bad'))
  }, [live, send, tell, say, onChanged])

  return { start, end, use, rule }
}
