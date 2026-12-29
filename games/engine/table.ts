import { allEven, sharedPlace, type CameIn } from '../../src/lib/places'

// The places at the end of a match and what counted for them, without a picture and without a room, so every case can be tried.

/** What the places come from. finish: seconds until he came in. last: seconds until he was out. rounds, places: only whole sides have them. none: nothing that could be shown. */
export type What = 'beaten' | 'goals' | 'points' | 'finish' | 'last' | 'rounds' | 'places' | 'none'
/** Somebody who was in it. got: null when he never came in, or was never out. */
export interface Was { n: number; side: number; name: string; color: string; me: boolean; bot: boolean; place: number | null; got: number | null }
/** place: null for computers and while nobody knows. who: the people of a side. */
export interface Row { name: string; color: string; me: boolean; place: number | null; got: string; bot: boolean; who: string }
export interface Table { rows: Row[]; /** Computers, or sides of them, that had more than the best of the people, also those that are not in the rows. */ above: number }

/** So many of them are shown. The people are what everybody wants to see. */
const COMPUTERS = 3
const clock = (s: number, tenths: boolean) => { const t = tenths ? Math.round(s * 10) / 10 : Math.floor(s); return `${Math.floor(t / 60)}:${(t % 60).toFixed(tenths ? 1 : 0).padStart(tenths ? 4 : 2, '0')}` }
const number = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-US')
const worth = (what: What, got: number | null) => (what === 'finish' ? (got === null ? -Infinity : -got) : what === 'last' ? got ?? Infinity : got ?? 0)
function words(what: What, got: number | null): string {
  if (what === 'none') return ''
  if (what === 'finish') return got === null ? 'Did not come in' : clock(got, true)
  if (what === 'last') return got === null ? 'Not beaten' : `Out at ${clock(got, false)}`
  const n = number(got ?? 0)
  return what === 'beaten' ? `${n} beaten` : what === 'goals' ? `${n} ${n === '1' ? 'goal' : 'goals'}` : what === 'rounds' ? `${n} ${n === '1' ? 'round' : 'rounds'}` : `${n} ${n === '1' ? 'point' : 'points'}`
}
/** What a side has from its people and computers together. */
const together = (what: What, all: readonly Was[]): number | null => {
  const got = all.map((w) => w.got)
  if (what === 'finish') { const home = got.filter((g) => g !== null); return home.length ? Math.min(...home) : null }
  if (what === 'last') return got.includes(null) ? null : Math.max(...(got as number[]))
  return got.reduce<number>((n, g) => n + (g ?? 0), 0)
}
function names(what: What, all: readonly Was[]): string {
  const each = (got: number | null) => (what === 'beaten' || what === 'points' || what === 'goals' ? ` ${number(got ?? 0)}` : what === 'finish' && got !== null ? ` ${clock(got, true)}` : ''), bots = all.filter((w) => w.bot)
  const people = all.filter((w) => !w.bot).toSorted((a, b) => Number(b.me) - Number(a.me) || (what === 'rounds' ? 0 : worth(what, b.got) - worth(what, a.got))).map((w) => `${w.me ? 'You' : w.name}${each(w.got)}`)
  return [...people, ...(bots.length ? [`${bots.length} ${bots.length === 1 ? 'computer' : 'computers'}${each(together(what, bots))}`] : [])].join(', ')
}

/** One row for everybody, or one for each side. sideGot: what a side has when it is not simply what its people have. */
export function tableOf(what: What, all: readonly Was[], sided: boolean, sideName: (side: number) => string, sideGot?: (side: number) => number): Table {
  const groups = sided ? [...new Set(all.map((w) => w.side))].map((side) => all.filter((w) => w.side === side)) : all.map((w) => [w])
  const rows = groups.map((g) => {
    const one = g.length === 1 ? g[0]! : null, own = g.some((w) => w.me), got = sided && sideGot ? sideGot(g[0]!.side) : together(what, g)
    const row: Row = { name: one?.name ?? (own ? 'Your side' : sideName(g[0]!.side)), color: g[0]!.color, me: own, place: g.find((w) => w.place)?.place ?? null, got: words(what, got), bot: g.every((w) => w.bot), who: one ? '' : names(what, g) }
    return { row, worth: worth(what, got) }
  }).toSorted((a, b) => (a.row.place ?? 99) - (b.row.place ?? 99) || b.worth - a.worth)
  const best = Math.max(-Infinity, ...rows.filter((r) => !r.row.bot).map((r) => r.worth)), above = what === 'none' ? [] : rows.filter((r) => r.row.bot && r.worth > best)
  return { rows: [...above.slice(0, COMPUTERS), ...rows.filter((r) => !r.row.bot)].map((r) => r.row), above: above.length }
}

/** The one line over it. c: null when nobody knows the places. */
export function titleOf(what: What, all: readonly Was[], c: CameIn | null, above: number): string {
  // Nobody has a place where nobody has arrived.
  if (!c) return what === 'finish' && all.some((w) => !w.bot) && !all.some((w) => !w.bot && w.got) ? `${all.some((w) => w.bot && w.got) ? 'None of you' : 'Nobody'} came in, so nobody won` : 'The match is over'
  // Only computers were against him. They have no place, but whoever had less than one of them has not won.
  if (c.of < 2) { const place = Math.max(c.place, above + 1); return place > 1 ? `Place ${place}` : c.sided ? 'Your side won' : 'You won' }
  if (allEven(c)) {
    const some = (bot: boolean) => all.some((w) => w.bot === bot && w.got), nobody = !some(false) && (!c.sided || !some(true)), who = some(true) ? 'None of you' : 'Nobody'
    if (nobody && what === 'beaten') return `${who} beat anybody, so nobody won`
    if (nobody && what === 'goals') return `${who} scored, so nobody won`
    if (nobody && what === 'points') return `${who === 'Nobody' ? 'Nobody has' : 'None of you has'} a point, so nobody won`
    if (nobody && what === 'finish') return `${who} came in, so nobody won`
  }
  const shared = sharedPlace(c)
  return shared ? `${allEven(c) ? 'A draw. ' : ''}${shared}` : c.place > 1 ? (what === 'goals' && c.place === c.of ? c.sided ? 'Your side lost' : 'You lost' : `Place ${c.place}`) : c.sided ? 'Your side won' : 'You won'
}
