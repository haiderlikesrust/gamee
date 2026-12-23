import type { Brief, Offer, Topic } from '@/lib/brief'
import { api } from '@/lib/client'
import { isMeant } from '@/lib/lock'
import type { GameLook, Rule, TemplateId } from '@/lib/types'

export interface Read { says: string | null; cannot: string | null; /** The words it is about. */ quote?: string | null; rules: Rule[]; offers: Offer[]; /** Everything in it that has to be settled, see lock.ts. */ stops?: Meant[] }
export interface Meant { id: string; wish: string }
/** Why a line cannot be built. meant: what to remember when the creator says that they mean something else by it. */
export interface Problem { says: string; meant?: Meant[] }

/** What the server makes of somebody's own words. An answer that does not come stops nobody: everything is checked again at the launch. */
export const readOwn = (own: string, topic: Topic, template: TemplateId, look?: GameLook): Promise<Read> =>
  api<Read>('/api/ask/check', { body: { own, topic, template, look } }).catch(() => ({ says: null, cannot: null, rules: [], offers: [] }))

/** Reads a line of the brief for a game that starts from this base: why it cannot be built, or null. not: what was settled already. */
export const lineProblem = (template: TemplateId, look: GameLook | undefined, not: Brief['not']) => async (text: string): Promise<Problem | null> => {
  const r = await readOwn(text, 'must', template, look)
  if (!r.cannot) return null
  const stops = r.stops ?? [], ours = stops.some((s) => s.id === r.cannot)
  if (ours && stops.every((s) => isMeant(s.id, [s.wish], not))) return null
  return { says: `${r.quote ? `“${r.quote}”: ` : ''}${r.says}`, ...(ours && { meant: stops }) }
}
