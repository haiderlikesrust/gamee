import { calmly, factsWays, formatOf, meetOf, nearest, readyFor, togetherFor, type KnownId, type MatchFormat } from '../match'
import { FIT, matchSettingsSchema } from '../match-parts'
import type { Facts, RoomKind, RoomWayView } from '../rooms'
import type { Manifest, TemplateId } from '../types'

// How the free games of /try can be played together. A coin has its creator, who picks the ways. Here we have picked them, out of
// what the manifest of the base game says it can do. A ticket has room for FIT.formats of them.

/** `own:` is a way from `rooms` in the manifest, by its kind. The others are ids from KNOWN in match.ts. The first one is where somebody goes who has not chosen. */
type Wanted = KnownId | `own:${'team' | RoomKind}`
const PICKS: Partial<Record<TemplateId, readonly Wanted[]>> = {
  blocks: ['own:team', 'battle-royale', 'duos', 'squads', 'duel'],
  carball: ['one-on-one', 'two-on-two', 'three-on-three', 'four-on-four', 'golden-goal'],
  cards: ['own:turns'],
  dash: ['race', 'own:last', 'free-for-all'],
  football: ['one-on-one', 'two-on-two', 'three-on-three', 'four-on-four', 'five-on-five'],
  fps: ['own:team', 'battle-royale', 'free-for-all', 'team-deathmatch', 'squads'],
  boatrace: ['race'],
  planerace: ['race'],
  bikerace: ['race'],
  motorsport: ['race'],
  puzzle: ['free-for-all'],
  racer: ['race'],
  royale: ['battle-royale', 'duos', 'squads'],
  runner: ['race', 'own:last', 'free-for-all'],
  slasher: ['own:team', 'own:last', 'free-for-all', 'team-deathmatch', 'boss-raid'],
}

/** With one way: what the game itself says about it. With several the line of the first one would hide the others, so it says how many there are. */
export function wayLine(ways: readonly RoomWayView[], rooms: Manifest['rooms']): string | null {
  if (ways.length > 1) return `Up to ${Math.max(...ways.map((x) => x.most))} people. ${ways.length} ways to play.`
  const [w] = ways, same = (r: { way: string; as?: string | null }) => r.way === w?.way && (r.way === 'team' || (r.as ?? 'race') === (w.as ?? 'race'))
  return rooms.find(same)?.line.replaceAll('{n}', String(Math.max(...ways.filter(same).map((x) => x.most)))) ?? null
}

type Plays = { rooms: Manifest['rooms']; match?: Manifest['match']; params?: Manifest['params'] }
export interface TryWays { /** For the page. */ ways: RoomWayView[]; /** For a ticket. The same ways as the program needs them. */ facts: Pick<Facts, 'ways' | 'formats' | 'load' | 'least'> }

function make(kind: string, plays: Plays): TryWays | null {
  const { rooms, match } = plays
  // A way that a changed game cannot do any more is left out. The others stay.
  const own = (as: string): MatchFormat[] => {
    const r = rooms.find((x) => (x.way === 'team' ? 'team' : x.as ?? 'race') === as)
    const f = r && match && nearest(calmly(formatOf({ way: r.way, as: r.way === 'team' ? null : r.as ?? 'race', most: r.most, side: r.side ?? 1, bots: r.bots }), match), match)
    return f ? [f] : []
  }
  const ready = match ? readyFor(match) : [], picks = Object.hasOwn(PICKS, kind) ? PICKS[kind as TemplateId] : undefined
  const some = picks?.flatMap((id) => (id.startsWith('own:') ? own(id.slice(4)) : ready.filter((f) => f.known === id))) ?? rooms.flatMap((r) => own(r.way === 'team' ? 'team' : r.as ?? 'race'))
  const one = some.filter((f, i) => some.findIndex((x) => x.id === f.id) === i).slice(0, FIT.formats), good = matchSettingsSchema.safeParse({ formats: one })
  // Without formats: "as a team" and "against each other", like games from before there were any.
  const chosen = good.success ? { together: togetherFor(one), match: good.data } : { together: { way: 'both' as const } }
  // Every base game has passed its own room test before it is in games/templates. Nothing here is worth a prize, so nothing is said about one.
  const { ways } = meetOf(chosen, plays, 'works')
  return ways.length ? { ways: ways.map(({ points: _, ...w }) => w), facts: factsWays(chosen, plays, 'works') } : null
}

const known = new WeakMap<object, TryWays | null>()
/** null: this one is only for one player. */
export function tryWays(kind: string, manifest: Plays): TryWays | null {
  let w = known.get(manifest)
  if (w === undefined) known.set(manifest, w = make(kind, manifest))
  return w
}
