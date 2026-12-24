import type { Economy } from '@/lib/types'

// Rows that are made in the browser. The AI reads the ids of items and tiers, so they get
// readable ones before they are saved, and everything that points at them follows.

const FRESH = 'new-'
const random = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0')
export const newId = () => `${FRESH}${random()}`
/** The AI builds a rule in words by its id, so it is never reused and never renamed. */
export const newRuleId = () => `r-${random()}`

const slugify = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '')

/** The first free id that looks like `name`. */
function freeId(name: string, taken: Set<string>): string {
  const base = slugify(name) || 'extra'
  let id = base
  for (let n = 2; taken.has(id) || id.startsWith(FRESH); n++) id = `${base}-${n}`
  taken.add(id)
  return id
}

export function settleIds(e: Economy): Economy {
  const names = new Map<string, string>()
  const settle = (...lists: { id: string; name: string }[][]) => {
    const rows = lists.flat()
    const taken = new Set(rows.map((r) => r.id).filter((id) => !id.startsWith(FRESH)))
    for (const r of rows) if (r.id.startsWith(FRESH)) names.set(r.id, freeId(r.name, taken))
  }
  settle(e.items)
  settle(e.tiers, e.groups)
  settle(e.treasury.contests)
  settle((e.treasury.buybacks ?? []).map((b) => ({ id: b.id, name: b.on })))
  if (!names.size) return e
  const now = (id: string) => names.get(id) ?? id
  const perks = <T extends Economy['tiers'][number] | Economy['groups'][number]>(row: T): T => ({ ...row, id: now(row.id), perks: { ...row.perks, items: row.perks.items.map(now) } })
  return {
    items: e.items.map((i) => ({ ...i, id: now(i.id), ...(i.tier && { tier: now(i.tier) }) })),
    tiers: e.tiers.map(perks),
    groups: e.groups.map(perks),
    treasury: { ...e.treasury, contests: e.treasury.contests.map((c) => ({ ...c, id: now(c.id) })), ...(e.treasury.buybacks && { buybacks: e.treasury.buybacks.map((b) => ({ ...b, id: now(b.id) })) }) },
    rules: e.rules.map((r) => ({
      ...r,
      when: r.when.on === 'buy' && r.when.item ? { ...r.when, item: now(r.when.item) } : r.when,
      who: { ...(r.who.tier && { tier: now(r.who.tier) }), ...(r.who.group && { group: now(r.who.group) }) },
      then: r.then.map((t) => (t.do === 'item' ? { ...t, item: now(t.item) } : t)),
    })),
  }
}
