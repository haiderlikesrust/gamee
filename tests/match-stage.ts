import { expect } from 'vitest'
import type { kit } from './kit'
import { oldWay, type MatchFormat } from '../src/lib/match'
import { roomMatchSchema, readMatches, type Receipt, type RoomMatch } from '../src/lib/rooms'

// Matches with others for tests about money. A stage plays them: this one with a pretend program that says whatever a test
// wants to hear, the one in match-real.ts with the real program of rooms/.

export const SECOND = 1000, MINUTE = 60_000, HOUR = 60 * MINUTE
export type Kit = Awaited<ReturnType<typeof kit>>
export type Matches = typeof import('../src/lib/server/matches')

export interface Who { w: string | null; from?: string; link?: boolean; session?: string }
export type Sat = Partial<Omit<Receipt['seats'][number], 'run' | 'seat'>>
export interface Begin { /** Seconds nobody can be faster than, as the ticket says it. */ least?: number; as?: 'last' | 'race' | 'fight'; way?: 'team' | 'versus'; met?: 'open' | 'link'; side?: number; /** Only the pretend program: a format of a creator, the side of each one and with whom he came. */ format?: MatchFormat; sides?: number[]; parties?: (number | null)[]; /** Nobody tells the site that it begins. */ quiet?: boolean; runs?: string[]; /** Right before the site is asked. */ then?: () => unknown }
export interface End { length?: number; seats?: Sat[]; why?: Receipt['why']; /** What the program has written down about each round. */ rounds?: Receipt['rounds']; /** false: every page is closed, so nobody tells the site. */ ask?: boolean; during?: () => unknown; /** The receipt is as long as it really took, also when much has happened since it began. dones are then counted from where it was a moment ago. */ whole?: boolean }
export interface Match {
  id: string
  runs: { sessionId: string; runId: string }[]
  worth(i: number): ReturnType<Matches['worthOfMatch']>
  got(i: number): ReturnType<Matches['matchGot']>
  /** dones: seconds at which each one was out, null for whoever stands. The match is a second longer than the last of them. */
  end(dones: (number | null)[], o?: End): Promise<void>
}
export interface Stage {
  /** Everybody goes in, the countdown runs, a page asks the site, and the match begins. */
  begin(game: string, who: Who[], o?: Begin): Promise<Match>
  /** It does not answer. */
  down(is: boolean): void
  /** It has started again and knows nothing any more. */
  kill(): void
  reset(): void
}

let count = 0
export const freshAddress = () => { count++; return `10.${count >> 16}.${(count >> 8) & 255}.${count & 255}` }

interface Going { m: RoomMatch; from: number }
/** ask: what the program answers, for a second copy of the server's modules. */
export function pretendStage(k: Kit, M: Matches): Stage & { program: Map<string, Going>; ask: Parameters<Matches['askWith']>[0] & {} } {
  const program = new Map<string, Going>()
  let down = false, n = 0
  const ask = async (ids: string[]) => {
    if (down) return null
    // Through text and the parser, like over the network.
    return readMatches(JSON.stringify({ matches: ids.map((id) => { const g = program.get(id); return g ? { ...g.m, ms: g.m.phase === 'countdown' ? Math.max(0, g.from - Date.now()) : Math.max(0, Date.now() - g.from) } : null }) }), ids)
  }
  M.askWith(ask)
  return {
    program, ask,
    down: (is) => { down = is },
    kill: () => program.clear(),
    reset: () => { down = false; program.clear() },
    async begin(game, who, o = {}) {
      const runs: Match['runs'] = [], old = o.format && oldWay(o.format), side = old?.side ?? o.side ?? 1, sides = o.format && (o.sides ?? who.map((_, i) => i)), parties = o.format && (o.parties ?? who.map(() => null))
      for (const p of who) { const { session, runId } = await M.enterMatch(k.row(game), p.w, p.from ?? freshAddress(), p.link ?? o.met === 'link', p.session); runs.push({ sessionId: session.sessionId, runId }) }
      const m = { id: `match${String(++n).padStart(20, '0')}`, game, version: k.row(game).version_n!, way: old?.way ?? o.way ?? 'versus', as: old ? old.as : o.way === 'team' ? null : o.as ?? 'last', side, met: o.met ?? 'open', ...(o.least !== undefined && { least: o.least }), ...(o.format && { format: o.format }) } as const
      k.pass(2 * SECOND)
      const g: Going = { m: { ...m, phase: 'countdown', ms: 0, runs: o.runs ?? runs.map((r) => r.runId), receipt: null, ...(sides && { sides, parties }) }, from: Date.now() + 5 * SECOND }
      program.set(m.id, g)
      await o.then?.()
      if (!o.quiet) await M.startMatch(k.row(game), m.id)
      k.pass(5 * SECOND)
      g.m = { ...g.m, phase: 'match' }; g.from = Date.now()
      const began = g.from
      return {
        id: m.id, runs,
        worth: (i) => M.worthOfMatch(m.id, runs[i]!.runId), got: (i) => M.matchGot(m.id, runs[i]!.runId),
        async end(dones, e = {}) {
          const rest = (e.length ?? Math.max(...dones.map((d) => d ?? 0)) + 1) * SECOND
          k.pass(rest / 2); await e.during?.(); k.pass(rest / 2)
          const length = e.whole ? Math.min(HOUR, Date.now() - began) : rest
          const receipt: Receipt = { ...m, length, why: e.why ?? 'last', ...(e.rounds && { rounds: e.rounds }), seats: runs.map((r, i) => ({ run: r.runId, seat: i, side: sides ? sides[i]! : Math.floor(i / side), ...(parties && { party: parties[i]!, role: null }), in: 0, out: null, away: 0, done: dones[i] == null ? null : dones[i]! * SECOND + length - rest, score: 10, says: null, ...e.seats?.[i] })) }
          g.m = { ...g.m, phase: 'over', receipt }; g.from = Date.now()
          expect(roomMatchSchema.safeParse(g.m).error).toBeUndefined()
          program.set(m.id, g)
          if (e.ask !== false) await M.overMatch(k.row(game), m.id)
        },
      }
    },
  }
}
