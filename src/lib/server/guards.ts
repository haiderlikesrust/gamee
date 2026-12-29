import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { manifestSchema, TEMPLATE_IDS, type Manifest } from '../types'

// What keeps the money of a match safe stands in the manifest of our starting game: which moments mean "came in first",
// "is home" or "not before this second", how fast a lap can be, and what it can be worth. An AI writes the manifest of a
// game, and it can leave such a word out. So the server always takes them from the starting game.

const known = new Map<string, Manifest | null>()
function template(id: string): Manifest | null {
  if (!known.has(id)) {
    const file = path.resolve(/* turbopackIgnore: true */ process.cwd(), 'games', 'templates', id, 'manifest.json')
    known.set(id, TEMPLATE_IDS.some((t) => t === id) && existsSync(file) ? manifestSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) : null)
  }
  return known.get(id)!
}

export function withGuards(m: Manifest): Manifest {
  const ours = m.template ? template(m.template) : null
  if (!ours) return m
  const moments = m.moments.map((x) => {
    const t = ours.moments.find((o) => o.key === x.key)
    return t ? { ...x, ...(t.place !== undefined && { place: t.place }), ...(t.home && { home: t.home }), ...(t.after !== undefined && { after: t.after }) } : x
  })
  const least = m.match && ours.match?.least, together = ours.scoring.together
  return {
    ...m, moments,
    ...(least && { match: { ...m.match!, least } }),
    ...(together !== undefined && { scoring: { ...m.scoring, together: Math.min(m.scoring.together ?? together, together) } }),
  }
}
