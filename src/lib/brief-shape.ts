import { z } from 'zod'
import { HOWS } from './lock'
import type { MilestoneId } from './types'

// What a brief looks like. In a file of its own, because types.ts needs it for the draft of a launch, and everything
// else about the brief needs types.ts. Import it from brief.ts.

// ---- The brief -----------------------------------------------------------------

/** The steps that build something. Upkeep only repairs. */
export const BUILD_STEPS = ['playable', 'core', 'world', 'economy', 'depth', 'polish'] as const satisfies readonly MilestoneId[]
export type BuildStep = (typeof BUILD_STEPS)[number]

export const BRIEF_LIMITS = { game: 900, line: 180, must: 12, never: 8, not: 20, coins: 8 } as const

const line = z.string().trim().min(2).max(BRIEF_LIMITS.line)
export const mustSchema = z.object({
  /** Stays with the words. New words are a new line that has to be built. */
  id: z.string().regex(/^[a-z0-9-]{1,24}$/),
  text: line,
  /** The build step it comes with. */
  step: z.enum(BUILD_STEPS),
})
export type Must = z.infer<typeof mustSchema>

export const briefSchema = z.object({
  /** The game in a few sentences. */
  game: z.string().trim().max(BRIEF_LIMITS.game).default(''),
  must: z.array(mustSchema).max(BRIEF_LIMITS.must).default([]),
  never: z.array(line).max(BRIEF_LIMITS.never).default([]),
  /** Wishes this site cannot do, in the creator's words, with the id from the list in can.ts. The list says what is told about them. how: what the creator said about it, see lock.ts. "kind" is the kind of game itself. */
  not: z.array(z.object({ wish: line, id: z.string().max(24), how: z.enum(HOWS).optional(), instead: line.optional() })).max(BRIEF_LIMITS.not).default([]),
  /** What the creator said about who earns coins. The studio reminds of it as long as nobody can earn any. The builder never reads it, and it pays nothing. */
  coins: z.array(line).max(BRIEF_LIMITS.coins).default([]),
})
export type Brief = z.infer<typeof briefSchema>
/** What can be kept of a brief that does not fit. One bad line must not cost the others, and none of them stops a launch. */
export function fittingBrief(raw: unknown): Brief | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const { shape } = briefSchema
  const from = raw as Record<string, unknown>
  const lines = (key: 'must' | 'never' | 'not' | 'coins') => {
    const one = shape[key].unwrap().element
    return (Array.isArray(from[key]) ? from[key].slice(0, 50) as unknown[] : []).flatMap((x) => { const r = one.safeParse(x); return r.success ? [r.data] : [] }).slice(0, BRIEF_LIMITS[key])
  }
  const kept = briefSchema.safeParse({ game: typeof from.game === 'string' ? from.game.trim().slice(0, BRIEF_LIMITS.game) : '', must: lines('must'), never: lines('never'), not: lines('not'), coins: lines('coins') })
  return kept.success && !isEmpty(kept.data) ? kept.data : undefined
}
export const isEmpty = (b: Brief) => !b.game && !b.must.length && !b.never.length && !b.not.some((n) => n.how)
