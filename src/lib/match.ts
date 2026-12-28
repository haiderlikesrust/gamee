import { byGoals, FIT, problemsOf, restOf, TOGETHER, type Goal, type GoalId, type ManifestMatch, type MatchDraft, type MatchFormat, type MatchSettings, type Sides } from './match-parts'
import { ANIMALS, KIND_NAMES, lastOf, SEAT_COLORS, TIMES, WAY_MOST, waysOf, type Facts, type ManifestRoom, type RoomKind, type RoomsTested, type RoomWay, type RoomWayView, type Together, type TogetherView } from './rooms'
export * from './match-parts'

// src/lib/match.ts: what a match IS. One FORMAT made of parts that can be combined freely, for the site, the rooms program
// and the engine. The parts themselves stand in match-parts.ts. Like rooms.ts: no Node and no page.
//
// "team", "versus" and the four kinds of rooms.ts stay as they are. A game without a format is played like before, and every
// format knows its old way (oldWay), so tables, tickets, games and tests that know nothing of this file go on working.
// A new idea is a new value of a part, or a goal in the creator's own words. It is never a new kind of room.

// ---- Names everybody knows --------------------------------------------------------------------------------------
// Only settings of the same parts. Nothing in the program, the engine or the site asks for one of these names.

const known = (name: string, d: MatchDraft): MatchDraft => ({ name, ...d })
const squad = (of: number): Pick<MatchDraft, 'sides' | 'beaten'> => ({ sides: { as: 'equal', of }, beaten: { then: 'out', help: true } })
export const KNOWN = /* @__PURE__ */ (() => ({
  'battle-royale': known('Battle royale', { goal: { is: 'last' }, ring: 'normal', kit: { find: true, climb: false } }),
  solo: known('Solo', { sides: { as: 'each' }, goal: { is: 'last' }, ring: 'normal', kit: { find: true, climb: false }, people: { least: 2, most: 16 } }),
  duos: known('Duos', { ...squad(2), goal: { is: 'last' }, ring: 'normal', kit: { find: true, climb: false }, people: { least: 2, most: 24 } }),
  squads: known('Squads', { ...squad(4), goal: { is: 'last' }, ring: 'normal', kit: { find: true, climb: false }, people: { least: 2, most: 24 } }),
  'team-deathmatch': known('Team deathmatch', { goal: { is: 'first', of: 'beaten', to: 30 }, beaten: { then: 'back', after: 3, help: false } }),
  'free-for-all': known('Free for all', { sides: { as: 'each' }, goal: { is: 'most', of: 'points' }, beaten: { then: 'back', after: 3, help: false } }),
  duel: known('Duel', { sides: { as: 'equal', of: 1, count: 2 }, goal: { is: 'last' }, people: { least: 2, most: 2 }, rounds: { of: 3, win: 'best', swap: false } }),
  'capture-the-flag': known('Capture the flag', { goal: { is: 'carry', times: 3, from: 'others' }, beaten: { then: 'back', after: 5, help: false } }),
  'king-of-the-hill': known('King of the hill', { goal: { is: 'hold', seconds: 90, places: 1, moves: false }, beaten: { then: 'back', after: 3, help: false } }),
  'search-and-destroy': known('Search and destroy', { goal: { is: 'plant', seconds: 40 }, beaten: { then: 'out', help: false }, rounds: { of: 7, win: 'best', swap: true }, time: { minutes: 2, up: 1 } }),
  'gun-game': known('Gun game', { sides: { as: 'each' }, goal: { is: 'first', of: 'beaten', to: 12 }, beaten: { then: 'back', after: 2, help: false }, kit: { find: false, climb: true } }),
  infection: known('Infection', { sides: { as: 'uneven', sizes: [1, 0] }, goal: { is: 'last' }, beaten: { then: 'side', help: false }, ring: null, roles: [{ name: 'Infected', side: 0, count: 1, given: 'chance', speed: 1.15 }], time: { minutes: 4, up: 1 } }),
  'hide-and-seek': known('Hide and seek', { sides: { as: 'uneven', sizes: [2, 0] }, goal: { is: 'last' }, beaten: { then: 'out', help: false }, ring: null, roles: [{ name: 'Seeker', side: 0, count: 2, given: 'turns' }, { name: 'Hider', side: 1, count: FIT.side, given: 'chance', armed: false }], time: { minutes: 4, up: 1 } }),
  juggernaut: known('Juggernaut', { sides: { as: 'uneven', sizes: [1, 0] }, goal: { is: 'last' }, beaten: { then: 'out', help: false }, roles: [{ name: 'Juggernaut', side: 0, count: 1, given: 'turns', health: 6, strength: 1.5, speed: 0.8 }], people: { least: 3, most: 8 } }),
  'boss-raid': known('Boss raid', { sides: { as: 'together' }, goal: { is: 'boss' }, beaten: { then: 'out', help: true } }),
  survival: known('Survival', { sides: { as: 'together' }, goal: { is: 'waves', n: 10 }, beaten: { then: 'out', help: true } }),
  'one-on-one': known('1 v 1', { sides: { as: 'equal', of: 1, count: 2 }, goal: { is: 'most', of: 'goals' } }),
  'two-on-two': known('2 v 2', { sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'most', of: 'goals' } }),
  'three-on-three': known('3 v 3', { sides: { as: 'equal', of: 3, count: 2 }, goal: { is: 'most', of: 'goals' } }),
  'four-on-four': known('4 v 4', { sides: { as: 'equal', of: 4, count: 2 }, goal: { is: 'most', of: 'goals' }, time: { minutes: 6, up: 'best', halves: true } }),
  'five-on-five': known('5 v 5', { sides: { as: 'equal', of: 5, count: 2 }, goal: { is: 'most', of: 'goals' }, time: { minutes: 4, up: 'best', halves: true } }),
  'golden-goal': known('Golden goal', { sides: { as: 'equal', of: 1, count: 2 }, goal: { is: 'first', of: 'goals', to: 1 }, time: { minutes: 5, up: 'best' } }),
  relay: known('Relay race', { goal: { is: 'finish', counts: 'relay' } }),
  race: known('Race', { sides: { as: 'each' }, goal: { is: 'finish', counts: 'first' } }),
  'time-attack': known('Time attack', { sides: { as: 'each' }, goal: { is: 'most', of: 'time' }, time: { minutes: 5, up: 'best' } }),
  tournament: known('Tournament', { sides: { as: 'each' }, rounds: { of: 3, win: 'knockout', swap: false } }),
}) as const satisfies Record<string, MatchDraft>)()
export type KnownId = keyof typeof KNOWN

// ---- What was not said ---------------------------------------------------------------------------------------------

/** A question with buttons, for the questions before the launch (ask/) and for the editor. Each answer is a piece of a draft. */
export interface MatchAsk { part: 'sides' | 'goal' | 'people'; question: string; answers: { label: string; set: MatchDraft }[] }
/** shown: what we took because nobody said it. The page lists it with a button to change it. ask: what nobody may guess. */
export interface Settled { format: MatchFormat; shown: { part: keyof MatchFormat; text: string }[]; ask: MatchAsk[] }

const SIDE_NAMES: Record<number, string> = { 1: 'one', 2: 'duo', 3: 'trio', 4: 'squad' }
export const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '') || 'match'

/**
 * A complete format out of what was said. Who is on whose side and what wins are asked when nobody said them: they make the
 * match. Everything else gets the usual value of its goal, and stands in `shown`.
 */
export function settle(d: MatchDraft, most: number = FIT.people): Settled {
  const shown: Settled['shown'] = [], ask: MatchAsk[] = [], take = <K extends keyof MatchFormat>(part: K, value: MatchFormat[K], text: string): MatchFormat[K] => { if (d[part] !== undefined) return d[part] as MatchFormat[K]; if (text) shown.push({ part, text }); return value }
  const goal: Goal = d.goal ?? (d.sides?.as === 'together' ? { is: 'game' } : { is: 'last' })
  if (!d.goal && d.sides?.as !== 'together') ask.push({ part: 'goal', question: 'What wins the match?', answers: [
    { label: 'The last one that stands', set: { goal: { is: 'last' } } }, { label: 'Most points when the time is up', set: { goal: { is: 'most', of: 'points' } } }, { label: 'The first with 20 beaten rivals', set: { goal: { is: 'first', of: 'beaten', to: 20 } } },
  ] })
  const forAll = TOGETHER.includes(goal.is), sides: Sides = d.sides ?? (forAll ? { as: 'together' } : byGoals({ goal }) ? { as: 'equal', of: 2, count: 2 } : goal.is === 'plant' ? { as: 'equal', of: 4, count: 2 } : { as: 'each' })
  if (!d.sides && !forAll) ask.push({ part: 'sides', question: 'Who plays with whom?', answers: goal.is === 'plant' || goal.is === 'carry' || byGoals({ goal })
    ? (byGoals({ goal }) ? [1, 2, 3] : [2, 3, 4]).map((n) => ({ label: `${n} against ${n}`, set: { sides: { as: 'equal' as const, of: n, count: 2 } } }))
    : [{ label: 'Everybody for himself', set: { sides: { as: 'each' as const } } }, { label: 'In twos', set: { sides: { as: 'equal' as const, of: 2 } } }, { label: 'In squads of four', set: { sides: { as: 'equal' as const, of: 4 } } }] })
  const full = sides.as === 'equal' && sides.count ? sides.of * sides.count : 0, turns = d.turns ?? false
  // Squads fill a match completely, or the last ones would be a side of one.
  const whole = (n: number) => (sides.as === 'equal' && !full && n >= sides.of * 2 ? n - (n % sides.of) : n), top = turns ? 2 : full ? Math.min(full, Math.max(most, 2)) : whole(most)
  const people = d.people ? { least: Math.min(d.people.least, top), most: whole(Math.min(d.people.most, Math.max(top, 1))) } : take('people', { least: sides.as === 'together' ? 1 : 2, most: top }, `Up to ${top} people.`)
  const usual = goal.is === 'last' || goal.is === 'plant' || goal.is === 'boss' || goal.is === 'waves' ? 'out' as const : 'back' as const, side = sides.as !== 'each' && !(sides.as === 'equal' && sides.of === 1)
  const beaten = goal.is === 'finish' || goal.is === 'game' || byGoals({ goal }) ? d.beaten ?? { then: 'back' as const, help: false } : take('beaten', usual === 'out' ? { then: 'out', help: side && !forAll ? goal.is === 'last' : forAll } : { then: 'back', after: 3, help: false },
    usual === 'out' ? `Whoever is beaten is out${side ? ', and a friend can help him up' : ''}.` : 'Whoever is beaten is back after 3 seconds.')
  const rounds = take('rounds', { of: 1, win: 'best', swap: false }, ''), needs = goal.is === 'most' || goal.is === 'hold' || goal.is === 'carry' || goal.is === 'first', knockout = rounds.win === 'knockout'
  const many = rounds.of > 1, time = take('time', { minutes: needs ? 5 : many ? 3 : 0, up: 'best' }, needs ? 'It ends after 5 minutes at the latest.' : many ? 'A round ends after 3 minutes at the latest.' : '')
  const computers = !(goal.is === 'own' || turns), fill = Math.min(top, sides.as === 'equal' && !full ? sides.of * 3 : 8)
  const format: MatchFormat = {
    id: d.id ?? slug(d.name ?? nameFor(sides, goal)), name: d.name ?? nameFor(sides, goal), ...(d.known && { known: d.known }), ...(d.variant && { variant: d.variant }), sides, people, goal, beaten, rounds, time, turns,
    ring: take('ring', goal.is === 'last' && !turns ? 'normal' : null, goal.is === 'last' && !turns ? 'A ring closes, so nobody can hide forever.' : ''), friendlyFire: take('friendlyFire', false, side ? 'You cannot hurt your own side.' : ''), roles: d.roles ?? [],
    fill: take('fill', computers ? fill : 0, computers ? 'Computers stand in empty places, so nobody has to wait.' : ''), kit: d.kit ?? { find: false, climb: false },
    late: d.late ?? (goal.is === 'last' || goal.is === 'plant' || goal.is === 'finish' || knockout || turns || rounds.of > 1 ? 'next' : 'now'), join: d.join ?? (side && !turns ? ['alone', 'party', 'link'] : ['alone', 'link']),
  }
  return { format, shown: shown.filter((s) => s.text), ask }
}
/** What it is called as long as its creator gives it no name. */
export function nameFor(sides: Sides, goal: Goal): string {
  const s = sides.as === 'equal' ? (sides.count === 2 ? `${sides.of} v ${sides.of}` : ({ 2: 'Duos', 3: 'Trios', 4: 'Squads' } as Record<number, string>)[sides.of] ?? `Sides of ${sides.of}`) : sides.as === 'uneven' ? sides.sizes.map((n) => n || 'all').join(' v ') : sides.as === 'together' ? 'Together' : ''
  const g: Record<GoalId, string> = { last: 'Last standing', most: byGoals({ goal }) ? 'Most goals' : 'Most points', first: byGoals({ goal }) ? 'First to score' : 'First to win', hold: 'Hold it', carry: 'Bring it home', plant: 'Plant it', finish: 'Race', waves: 'Survive', reach: 'Get there', boss: 'Boss', game: 'Together', own: 'Own rules' }
  return s || g[goal.is]
}

/** The whole format in a few plain sentences: for the menu, the studio and the countdown. Every part that decides something is in it. */
export function linesOf(f: MatchFormat): string[] {
  const { sides: s, goal: g, rounds: r, beaten: b, time: t } = f, one = s.as === 'each' || (s.as === 'equal' && s.of === 1) ? 'one' : 'side', roles = f.roles.map((x) => x.name.toLowerCase()).join(' and ')
  const who = s.as === 'each' ? 'Everybody for himself' : s.as === 'together' ? 'All together' : s.as === 'uneven' ? s.sizes.map((n) => (n ? `${n}` : 'all others')).join(' against ') : s.count === 2 ? `${s.of} against ${s.of}` : s.count ? `${s.count} sides of ${s.of}` : `Sides of ${s.of}${SIDE_NAMES[s.of] && s.of > 1 ? ` (${SIDE_NAMES[s.of]}s)` : ''}`
  const counted = 'of' in g && g.of === 'beaten' ? 'beaten rivals' : byGoals(f) ? 'goals' : 'points'
  const what: Record<GoalId, () => string> = {
    last: () => `The last ${one} that is left wins.`, most: () => (g.is === 'most' && g.of === 'time' ? 'The best time wins.' : `Most ${counted} ${byGoals(f) ? 'win' : 'wins'}.`),
    first: () => (g.is === 'first' ? `The first ${one} with ${g.to} ${byGoals(f) && g.to === 1 ? 'goal' : counted} wins.` : ''), hold: () => (g.is === 'hold' ? `Whoever holds ${g.places > 1 ? `${g.places} places` : 'the place'} for ${g.seconds} seconds wins.${g.moves ? ' It moves.' : ''}` : ''),
    carry: () => (g.is === 'carry' ? `Bring ${g.from === 'others' ? 'theirs' : 'it'} home ${g.times} ${g.times === 1 ? 'time' : 'times'}.` : ''), plant: () => (g.is === 'plant' ? `One side plants, the other one stops it. ${g.seconds} seconds after that it is won.` : ''),
    finish: () => (g.is === 'finish' ? { first: `The first ${one} at the finish wins.`, all: 'The places of a side count together.', relay: 'One after the other, and the last one brings it home.' }[g.counts] : ''),
    waves: () => (g.is === 'waves' ? `Survive ${g.n} waves.` : ''), reach: () => 'Everybody has to get there.', boss: () => 'Beat the boss.', game: () => 'Play the game together.', own: () => (g.is === 'own' ? g.words : ''),
  }
  const out = [`${who}, ${f.people.most > f.people.least ? `up to ${f.people.most}` : `${f.people.most}`} people.`, what[g.is]()]
  if (b.then === 'side') out.push('Whoever is beaten goes on with the other side.')
  else if (b.then === 'out' && g.is !== 'last') out.push(r.of > 1 ? 'Whoever is beaten is back in the next round.' : 'Whoever is beaten is out.')
  if (b.then === 'back' && b.after && g.is !== 'finish' && g.is !== 'game' && !byGoals(f)) out.push(`Whoever is beaten is back after ${b.after} ${b.after === 1 ? 'second' : 'seconds'}.`)
  if (b.lives) out.push(`Everybody has ${b.lives} lives.`)
  if (b.help) out.push('Friends help each other up.')
  if (r.of > 1) out.push(r.win === 'knockout' ? `${r.of} rounds, and after each one the worse half is out.` : `${r.win === 'best' ? 'Best of' : 'All of'} ${r.of} rounds${r.swap ? ', and the sides change' : ''}.`)
  if (f.ring) out.push(`The ring closes${f.ring === 'normal' ? '' : f.ring === 'fast' ? ' fast' : ' late'}.`)
  if (roles) out.push(`There is a ${roles}.`)
  if (f.kit.climb) out.push('A new weapon for everybody you beat.')
  if (f.friendlyFire) out.push('You can hurt your own side.')
  if (t.minutes) out.push(`${t.minutes} ${t.minutes === 1 ? 'minute' : 'minutes'}${r.of > 1 ? ' a round' : ''}${byGoals(f) && t.halves ? ' in two halves' : ''}${byGoals(f) && t.extra !== false ? ', and a draw goes on until the next goal' : t.up === 'nobody' ? ', then nobody has won' : typeof t.up === 'number' ? `, then ${s.as === 'uneven' ? (s.sizes[t.up] ? 'the smaller side' : 'the others') : t.up === 1 ? 'the ones who stop it' : 'the first side'} won` : ''}.`)
  return out.filter(Boolean)
}

// ---- What a game can do -------------------------------------------------------------------------------------------


/** The closest goal when a game does not have this one. */
const INSTEAD: Record<GoalId, GoalId[]> = { last: ['most', 'first', 'game'], most: ['first', 'last', 'finish'], first: ['most', 'last', 'finish'], hold: ['most', 'first', 'last', 'finish'], carry: ['first', 'most', 'last', 'finish'], plant: ['last', 'most', 'first', 'finish'], finish: ['first', 'most', 'last', 'game'], waves: ['game', 'last', 'most', 'finish'], reach: ['finish', 'game', 'last'], boss: ['game', 'last', 'most', 'finish'], game: ['last', 'most', 'finish'], own: ['most', 'last', 'finish'] }

/** now: the game does it. no: it does not, and nobody promises that somebody builds it (AI_BUILDS_ROOMS). instead: the same wish as close as this game gets. */
export interface Fits { can: 'now' | 'no'; /** Said to the creator, finished sentences. */ says: string[]; instead: MatchFormat | null }
/** has: abilityOf() of the version that is live or lies in the template. */
export function fits(f: MatchFormat, has: ManifestMatch | null): Fits {
  if (!has) return { can: 'no', says: ['This kind of game is for one player so far.'], instead: null }
  const lacks = missing(f, has)
  if (!lacks.length) return { can: 'now', says: [], instead: null }
  const other = lacks.filter((l) => !l.startsWith('room for ')), says = other.length ? [`This game cannot do that yet: ${other.length > 1 ? `${other.slice(0, -1).join(', ')} and ${other.at(-1)}` : other[0]}.`] : []
  const most = mostOf(f, has)
  if (f.people.most > most) says.push(`Up to ${most} people fit into one match of this game. More can play in several matches at the same time.`)
  return { can: 'no', says, instead: nearest(f, has) }
}
/** People in one match of this format. */
export const mostOf = (f: Pick<MatchFormat, 'sides'>, has: Pick<ManifestMatch, 'most' | 'together'>) => (f.sides.as === 'together' ? Math.min(has.most, has.together ?? has.most) : has.most)
/** The same wish with everything left out that this game cannot do. null: then nothing is left of it. */
export function nearest(f: MatchFormat, has: ManifestMatch): MatchFormat | null {
  const can = (x: ManifestMatch['has'][number]) => has.has.includes(x), there = (g: GoalId) => has.goals.some((x) => x.is === g), same = there(f.goal.is), is = same ? f.goal.is : INSTEAD[f.goal.is].find(there)
  if (!is) return null
  let goal: Goal = same ? f.goal : GOAL[is]
  if (goal.is === 'finish' && ((goal.counts === 'relay' && !can('relay')) || (goal.counts === 'all' && !can('all')))) goal = { is: 'finish', counts: can('all') && f.sides.as !== 'each' ? 'all' : 'first' }
  if (goal.is === 'most' && (goal.of === 'time' || (goal.of === 'beaten' && !has.beaten.length))) goal = { is: 'most', of: 'points' }
  goal = countedIn(goal, has)
  const all = TOGETHER.includes(is), top = mostOf({ sides: all ? { as: 'together' } : f.sides }, has), most = Math.min(f.people.most, top), { sides: s } = f
  const of = s.as === 'equal' ? Math.min(s.of, has.side, Math.floor(most / (s.count ?? 2))) : 1
  const sides: Sides = all ? { as: 'together' } : byGoals({ goal }) ? { as: 'equal', of: s.as === 'equal' ? Math.max(1, of) : Math.max(1, Math.min(has.side, Math.floor(most / 2))), count: Math.min(4, s.as === 'equal' ? s.count ?? 2 : 2) } : s.as === 'equal' ? (of > 1 || s.count ? { ...s, of: Math.max(1, of) } : { as: 'each' }) : s.as === 'uneven' && can('uneven') ? s : { as: 'each' }
  const then = !has.beaten.length ? { then: 'back' as const, help: false } : has.beaten.includes(f.beaten.then) ? f.beaten : has.beaten.includes('back') && is !== 'last' ? { then: 'back' as const, after: 3, help: false } : { then: 'out' as const, help: f.beaten.help }
  const rounds = f.rounds.of > 1 && is === 'last' && can('rounds') ? { of: f.rounds.of | 1, win: 'best' as const, swap: false } : { of: 1, win: 'best' as const, swap: false }
  const { format } = settle({
    ...(has.variants && { variant: (has.variants.find((v) => v.id === f.variant) ?? has.variants[0]!).id }),
    // With another goal it is another game, so it must not be called like the one that cannot be had. And "11 v 11" with five on a side is "5 v 5".
    ...(same && !(!f.known && s.as === 'equal' && s.count === 2 && f.name === nameFor(s, f.goal) && f.name !== nameFor(sides, goal)) ? { id: f.id, name: f.name, ...(f.known && { known: f.known }) } : { name: nameFor(sides, goal) }), goal, sides, people: { least: Math.min(f.people.least, most), most: sides.as === 'equal' && sides.count ? Math.min(most, sides.of * sides.count) : most },
    ...(is !== 'finish' && !all && (is !== 'last' || then.then !== 'back' || then.lives !== undefined) && { beaten: { ...then, help: then.help && can('help') && sides.as !== 'each' } }), rounds,
    ring: can('ring') && is === 'last' ? f.ring : null, friendlyFire: f.friendlyFire && sides.as !== 'each', roles: can('roles') && sides.as === 'uneven' ? f.roles : [], fill: can('bots') ? Math.min(f.fill, most) : 0,
    kit: { find: f.kit.find && can('find'), climb: f.kit.climb && can('climb') }, ...(same && byGoals(f) === byGoals({ goal }) && { time: typeof f.time.up === 'number' && sides.as === 'each' ? { ...f.time, up: 'best' as const } : f.time }), join: f.join.filter((j) => j !== 'party' || sides.as !== 'each'),
  }, top)
  return problemsOf(format).length || missing(format, has).length ? null : format
}
/** In a game with a ball "most" and "first" mean goals, in every other one they never do. */
export const countedIn = (goal: Goal, has: Pick<ManifestMatch, 'has'>): Goal => (goal.is !== 'most' && goal.is !== 'first' ? goal : has.has.includes('goals') === byGoals({ goal }) ? goal : byGoals({ goal }) ? (goal.is === 'most' ? { is: 'most', of: 'points' } : { is: 'first', of: 'points', to: goal.to }) : goal.is === 'most' ? { is: 'most', of: 'goals' } : { is: 'first', of: 'goals', to: goal.to > 15 ? 5 : goal.to })
/** One goal of each sort, for buttons and for `instead`. */
export const GOAL: Record<GoalId, Goal> = { last: { is: 'last' }, most: { is: 'most', of: 'points' }, first: { is: 'first', of: 'beaten', to: 20 }, hold: { is: 'hold', seconds: 90, places: 1, moves: false }, carry: { is: 'carry', times: 3, from: 'others' }, plant: { is: 'plant', seconds: 40 }, finish: { is: 'finish', counts: 'first' }, waves: { is: 'waves', n: 10 }, reach: { is: 'reach' }, boss: { is: 'boss' }, game: { is: 'game' }, own: { is: 'own', id: 'own', words: 'Own rules.' } }

/** What a game with this ability lacks for this format. The AI gets these lines as its task, and the room test looks for them. */
export function missing(f: MatchFormat, m: ManifestMatch): string[] {
  // A game in which nobody can be beaten has nothing to say about it, and nobody counts who has beaten whom.
  const calm = !m.beaten.length
  if (calm && f.beaten.then === 'back' && !f.beaten.lives) m = { ...m, beaten: ['back'] }
  const no: string[] = calm && 'of' in f.goal && f.goal.of === 'beaten' ? ['beating each other'] : [], has = (x: ManifestMatch['has'][number]) => m.has.includes(x), side = f.sides.as === 'equal' ? f.sides.of : f.sides.as === 'uneven' ? restOf(f.sides.sizes, f.people.most) : 1
  if (!m.goals.some((g) => g.is === f.goal.is && (f.goal.is !== 'own' || g.id === f.goal.id))) no.push(`the goal: ${(linesOf(f)[1] ?? f.goal.is).replace(/\..*$/, '')}`)
  if (f.variant !== undefined && !m.variants?.some((v) => v.id === f.variant)) no.push(`a match with “${f.variant}”`)
  if (f.people.most > mostOf(f, m)) no.push(`room for ${f.people.most} people`)
  if (f.sides.as === 'equal' && side > m.side) no.push(`places where ${side} people begin beside each other`)
  if (f.sides.as === 'uneven' && !has('uneven')) no.push('sides that are not equal')
  if (f.goal.is !== 'finish' && f.goal.is !== 'game' && !m.beaten.includes(f.beaten.then)) no.push({ out: 'being out when beaten', back: 'coming back after being beaten', side: 'changing the side when beaten' }[f.beaten.then])
  if (f.beaten.help && !has('help')) no.push('helping a friend up')
  if (f.rounds.of > 1 && !has('rounds')) no.push('rounds')
  if (f.ring && !has('ring')) no.push('a ring that closes')
  if (f.roles.length && !has('roles')) no.push(`the roles: ${f.roles.map((r) => r.name).join(', ')}`)
  if (f.fill && !has('bots')) no.push('computer players')
  if (f.kit.climb && !has('climb')) no.push('a new weapon for everybody one beats')
  if (f.kit.find && !has('find')) no.push('things to find')
  if (f.turns && !has('turns')) no.push('moving one after the other')
  if (f.goal.is === 'finish' && f.goal.counts !== 'first' && !has(f.goal.counts)) no.push(f.goal.counts === 'relay' ? 'a relay, in which one drives after the other' : 'places of a side that count together')
  if ((f.goal.is === 'most' || f.goal.is === 'first') && f.goal.of !== 'time' && byGoals(f) !== has('goals')) no.push(byGoals(f) ? 'goals that decide the match' : 'a match that something else than goals decides')
  // What neither the engine nor the program does yet, whatever a manifest says.
  if (f.goal.is === 'most' && f.goal.of === 'time') no.push('the best time in a match with an end')
  if (f.rounds.of > 1 && f.goal.is !== 'last') no.push('rounds in which nobody is the last one')
  if (f.rounds.of > 1 && f.rounds.win !== 'best') no.push(f.rounds.win === 'knockout' ? 'going out round by round' : 'adding up all rounds')
  if (f.ring && oldWay(f).as !== 'last') no.push('a ring in a match that the last one does not win')
  if (f.kit.start) no.push(`a start with something else in the hands (${f.kit.start})`)
  if (f.rounds.swap) no.push('changing sides after half of the rounds')
  if (f.beaten.then === 'side') no.push('changing the side when beaten')
  if (f.roles.some((r) => r.armed === false)) no.push('people without a weapon')
  return [...new Set(no)]
}

/** What a manifest without `match` can do: its old `rooms`, in the new words. */
export function abilityOf(rooms: readonly ManifestRoom[], match?: ManifestMatch): ManifestMatch | null {
  if (match) return match
  if (!rooms.length) return null
  const kinds = rooms.map((r) => (r.way === 'team' ? 'team' : r.as ?? 'race')), goals: Record<string, GoalId> = { team: 'game', race: 'finish', fight: 'most', last: 'last', turns: 'last' }
  const team = rooms.find((r) => r.way === 'team')
  return {
    ...(team && { together: team.most }), most: Math.max(...rooms.map((r) => r.most)), side: Math.max(...rooms.map((r) => r.side ?? 1)), goals: [...new Set(kinds.map((k) => goals[k]!))].map((is) => ({ is })),
    beaten: [...(kinds.includes('last') || kinds.includes('turns') ? ['out' as const] : []), ...(kinds.includes('fight') ? ['back' as const] : [])],
    has: [...(rooms.some((r) => r.bots) ? ['bots' as const] : []), ...(kinds.includes('last') ? ['ring' as const, 'find' as const] : []), ...(kinds.includes('turns') ? ['turns' as const] : [])],
  }
}

// ---- Old and new ----------------------------------------------------------------------------------------------------

/**
 * The same format without a word about what goes by itself in this game: being beaten, where nobody can be, and moving one
 * after the other at a table. A game whose cards are dealt by the program has no other way, whatever the wish says.
 * And with a word about what it is played with, where nobody has said it: that is the first of its kinds.
 */
export const calmly = (f: MatchFormat, m: Pick<ManifestMatch, 'beaten' | 'has' | 'variants'>): MatchFormat => (m.variants && f.variant === undefined ? { ...plainly(f, m), variant: m.variants[0]!.id } : plainly(f, m))
const plainly = (f: MatchFormat, { beaten, has }: Pick<ManifestMatch, 'beaten' | 'has'>): MatchFormat =>
  (!beaten.length ? { ...f, beaten: { then: 'back', help: false } } : has.includes('turns') ? { ...f, turns: true, ring: null } : f)
/** The old way of a format: for matches.kind, sessions.room, `counts` of rules, games that only know ctx.room.as, and everything else that stays. */
export function oldWay(f: MatchFormat): { way: RoomWay; as: RoomKind | null; most: number; side: number; bots: boolean } {
  const { sides, goal } = f, side = sides.as === 'equal' && goal.is === 'last' && !f.turns ? sides.of : 1
  return { way: sides.as === 'together' ? 'team' : 'versus', as: sides.as === 'together' ? null : f.turns ? 'turns' : goal.is === 'last' ? 'last' : goal.is === 'finish' || (goal.is === 'most' && goal.of === 'time') ? 'race' : 'fight', most: f.people.most, side, bots: f.fill > 0 }
}
/** A way of today as a format. oldWay() of it is the same way again. */
export function formatOf(w: Omit<RoomWayView, 'line'>): MatchFormat {
  const goal: Goal = w.way === 'team' ? { is: 'game' } : ({ race: { is: 'finish', counts: 'first' }, fight: { is: 'most', of: 'points' }, last: { is: 'last' }, turns: { is: 'last' } } as const)[w.as ?? 'race']
  const { format } = settle({
    id: w.way === 'team' ? 'team' : w.as ?? 'race', name: w.way === 'team' ? 'As a team' : KIND_NAMES[w.as ?? 'race'].slice(0, 24), goal, turns: w.as === 'turns', people: { least: w.way === 'team' ? 1 : 2, most: w.most }, fill: w.bots ? Math.min(w.most, 8) : 0,
    sides: w.way === 'team' ? { as: 'together' } : w.side > 1 ? { as: 'equal', of: w.side } : { as: 'each' }, ring: w.as === 'last' ? 'normal' : null, late: w.way === 'team' || w.as === 'fight' ? 'now' : 'next', time: { minutes: w.as === 'fight' ? 5 : 0, up: 'best' },
    beaten: w.as === 'last' || w.as === 'turns' ? { then: 'out', help: false } : { then: 'back', after: 3, help: false }, kit: { find: w.as === 'last', climb: false },
  }, FIT.people)
  return format
}

export interface FormatView { format: MatchFormat; line: string; old: RoomWayView }
export interface MatchView { formats: FormatView[]; /** Chosen, and the live version cannot do it yet. */ waits: MatchFormat[]; rests: 'fault' | 'away' | null }
/**
 * The only place that decides what can be played together, like waysOf() until now. Without `match` in the settings it IS waysOf().
 * A format is there when the version has everything it needs (missing) and the room test has passed for it.
 */
export function formatsOf(chosen: { together?: Together | undefined; match?: MatchSettings | undefined }, game: { rooms: readonly ManifestRoom[]; match?: ManifestMatch | undefined }, tested: RoomsTested): MatchView {
  if (!chosen.match) {
    const { ways, waits, rests } = waysOf(chosen.together, game.rooms, tested)
    return { formats: ways.map((old) => ({ format: formatOf(old), line: old.line, old })), waits: waits.map((w) => formatOf({ ...w, most: 8, side: 1, bots: false })), rests }
  }
  // A game that says nothing of formats was built before there were any, and its code would play something else.
  const has = game.match, can = (chosen.match.formats as MatchFormat[]).filter((f) => has && !missing(f, has).length)
  return {
    formats: tested === 'works' ? can.map((f) => { const format = calmly(f, has!), line = linesOf(format).slice(0, 2).join(' '); return { format, line, old: { ...oldWay(format), line } } }) : [],
    waits: (chosen.match.formats as MatchFormat[]).filter((f) => !can.includes(f)), rests: can.length && tested !== 'works' ? 'fault' : null,
  }
}

// ---- What the pages and the tickets take from it ----------------------------------------------------------------------------

/** What a game says about playing together in its manifest. match is left out by games from before there were formats. */
export type Plays = { rooms: readonly ManifestRoom[]; match?: ManifestMatch | undefined; params?: Readonly<Record<string, unknown>> }
type Chosen = { together?: Together | undefined; match?: MatchSettings | undefined; dials?: Readonly<Record<string, number>> | undefined }
/** People on the side of a winner, at most. Not the `side` of oldWay(), which is 1 wherever an old program would not know what to do with sides. */
export const onSide = ({ sides, people }: Pick<MatchFormat, 'sides' | 'people'>) => (sides.as === 'equal' ? sides.of : sides.as === 'uneven' ? Math.max(...sides.sizes, restOf(sides.sizes, people.most)) : 1)

/** waysOf() for settings that can have formats: each of them is a way of its own, with a name. For GameDetail.together, the studio and every sentence about it. */
export function meetOf(chosen: Chosen, game: Plays, tested: RoomsTested): TogetherView {
  if (!chosen.match || chosen.together?.way === 'alone') return waysOf(chosen.together, game.rooms, tested)
  const { formats, waits, rests } = formatsOf(chosen, game, tested)
  return {
    ways: formats.map(({ format: f, line, old }) => ({ ...old, line, side: onSide(f), format: f.id, name: f.name, lines: linesOf(f), ...(old.way === 'versus' && forPoints(f) && { points: true }) })), rests,
    waits: waits.map((f) => { const { way, as } = oldWay(f); return { way, as, name: f.name } }),
  }
}
/** settings.together next to formats. It only says whether people meet, and everything that asks for "as a team" or "against each other" goes on working. */
export const togetherFor = (formats: readonly MatchFormat[]): Together => { const ways = new Set(formats.map((f) => oldWay(f).way)); return { way: ways.size === 2 ? 'both' : [...ways][0] ?? 'alone' } }

/** For a ticket. Next to the formats stand the old ways, one of each sort and no larger than a program from before takes them. */
export function factsWays(chosen: Chosen, game: Plays, tested: RoomsTested): Pick<Facts, 'ways' | 'formats' | 'load' | 'least'> {
  const { formats } = formatsOf(chosen, game, tested), ways = formats.map(({ old: { way, as, most, side, bots } }) => ({ way, as, most, side, bots })), { load: long, least } = game.match ?? {}, times = least?.per === undefined ? 1 : Number(chosen.dials?.[least.per] ?? game.params?.[least.per] ?? 1)
  const load = { ...(long !== undefined && { load: long }), ...(least && { least: least.seconds * (times > 0 ? times : 1) }) }
  if (!chosen.match) return { ways, ...load }
  return { ...load, ways: ways.filter((w, i) => ways.findIndex((x) => x.way === w.way) === i).map((w) => ({ ...w, most: Math.min(w.most, WAY_MOST), side: Math.min(w.side, WAY_MOST / 2) })), formats: formats.map((v) => v.format) }
}

/** The ready-made formats this game can play, for the buttons. The others are not shown: nobody picks what does not work. */
export const readyFor = (has: ManifestMatch): MatchFormat[] => {
  const all = (Object.keys(KNOWN) as KnownId[]).flatMap((id) => {
    const d: MatchDraft = KNOWN[id], sides = d.sides ?? USUAL(d.goal, has)
    const { format } = settle({ ...d, id, known: id, sides }, mostOf({ sides }, has))
    if (missing(format, has).length || problemsOf(format).length) return []
    // With several kinds there is one of each: "Car race", "Boat race". With one kind nobody hears a word about it.
    const kinds = has.variants ?? []
    return kinds.length < 2 ? [calmly(format, has)] : kinds.map((v): MatchFormat => { const name = `${v.name} ${format.name.toLowerCase()}`.slice(0, 24).trim(); return { ...format, id: slug(`${id}-${v.id}`), name, variant: v.id } })
  })
  // Two names for the same match with another number of people are one button.
  return all.filter((f, i) => !all.slice(0, i).some((x) => x.variant === f.variant && JSON.stringify(x.sides) === JSON.stringify(f.sides) && linesOf(x).slice(1).join() === linesOf(f).slice(1).join()))
}
/** Who plays with whom behind a name that everybody knows, where the name does not say it: two sides wherever somebody has to reach a number or bring something home. */
const USUAL = (goal: Goal | undefined, has: ManifestMatch): Sides => (goal && ['first', 'carry', 'hold', 'plant'].includes(goal.is) ? { as: 'equal', of: Math.min(4, has.side, Math.floor(has.most / 2)), count: 2 } : { as: 'each' })
/** Another name when this one is taken, so that both can stand next to each other. */
export function withOwnId(f: MatchFormat, others: readonly Pick<MatchFormat, 'id' | 'name'>[]): MatchFormat {
  for (let n = 1; ; n++) {
    const name = n === 1 ? f.name : `${f.name.slice(0, 21)} ${n}`, id = slug(name)
    if (!others.some((o) => o.id === id || o.name.toLowerCase() === name.toLowerCase())) return { ...f, id, name }
  }
}
/**
 * One that is there with something changed about it, for the editor. What hangs on the change and makes no sense any more goes
 * back to the usual value of the game, everything else stays. It always comes out as something this game can play.
 */
export function reshape(f: MatchFormat, set: MatchDraft, has: ManifestMatch): MatchFormat {
  const goal = countedIn(set.goal ?? f.goal, has), sides = set.sides ?? f.sides, other = goal.is !== f.goal.is, can = (x: ManifestMatch['has'][number]) => has.has.includes(x)
  const d: MatchDraft = { ...f, ...set, goal }, drop = (...keys: (keyof MatchFormat)[]) => { for (const k of keys) if (set[k] === undefined) delete d[k] }
  drop('late', 'join')
  if (other) drop('beaten', 'ring', 'time', 'rounds')
  // A ball has goals at two ends, or at four.
  if (byGoals({ goal }) && (sides.as !== 'equal' || !sides.count || sides.count > 4)) d.sides = { as: 'equal', of: Math.min(has.side, sides.as === 'equal' ? sides.of : 2), count: 2 }
  if (sides.as !== 'uneven') drop('roles')
  // Sides of a fixed number fill a match completely. Without a number there can be more of them.
  if (set.sides && (sides.as !== f.sides.as || sides.as === 'equal')) drop('people')
  if (other || set.sides) {
    drop('known')
    if (f.name === nameFor(f.sides, f.goal) || (f.known && f.name === KNOWN[f.known as KnownId]?.name)) { if (!set.name) d.name = nameFor(sides, goal) }
  }
  const { format: n } = settle(d, mostOf({ sides }, has)), side = sides.as === 'uneven' || sides.as === 'together' || (sides.as === 'equal' && sides.of > 1), back = goal.is !== 'last' && goal.is !== 'game' && goal.is !== 'finish' && !n.time.minutes
  const next: MatchFormat = {
    ...n, ring: can('ring') && goal.is === 'last' ? n.ring : null, fill: can('bots') ? Math.min(n.fill, n.people.most) : 0, friendlyFire: n.friendlyFire && side && sides.as !== 'together', beaten: { ...n.beaten, help: n.beaten.help && side && can('help') },
    time: { ...(byGoals({ goal }) ? n.time : {}), minutes: back ? 5 : n.time.minutes, up: typeof n.time.up === 'number' && set.sides ? 'best' : n.time.up }, people: { ...n.people, least: Math.min(n.people.least, n.people.most) },
  }
  return problemsOf(next).length || missing(next, has).length ? nearest(next, has) ?? f : next
}

// ---- Who is on which side ----------------------------------------------------------------------------------------------

export interface Comes { seat: number; /** Everybody with the same one came together. From the signed ticket. */ party: string | null }
/**
 * The side of each person, in the order of `people`. Friends who came together are never torn apart, and whoever came alone
 * goes where the fewest are. The program does it, with its own dice, so nobody can choose whom he meets.
 * turn: seats in the order in which they have waited for the smaller side, only for "uneven".
 */
export function sidesFor(f: Pick<MatchFormat, 'sides'>, people: readonly Comes[], dice: () => number, turn: readonly number[] = []): number[] {
  const { sides } = f, out = people.map(() => 0)
  if (sides.as === 'together') return out
  if (sides.as === 'each') return people.map((_, i) => i)
  const mix = <T>(l: T[]) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(dice() * (i + 1)); [l[i], l[j]] = [l[j]!, l[i]!] } return l }
  const groups = new Map<string, number[]>()
  people.forEach((p, i) => { const k = p.party ?? `alone ${i}`; groups.set(k, [...groups.get(k) ?? [], i]) })
  const all = mix([...groups.values()]).sort((a, b) => b.length - a.length)
  if (sides.as === 'uneven') {
    const rest = sides.sizes.indexOf(0), left = [...sides.sizes]
    // The small sides first, from those who have waited longest. Friends stay together, so a pair does not get half a place.
    const waited = (g: number[]) => Math.min(...g.map((i) => { const n = turn.indexOf(people[i]!.seat); return n < 0 ? Infinity : n }))
    const order = all.toSorted((a, b) => waited(a) - waited(b) || a.length - b.length), taken = new Set<number[]>()
    left.forEach((_, s) => { if (s === rest) return; for (const g of order) if (!taken.has(g) && g.length <= left[s]! && people.length - taken.size > 1) { taken.add(g); left[s]! -= g.length; for (const i of g) out[i] = s } })
    for (const g of order) if (!taken.has(g)) for (const i of g) out[i] = Math.max(0, rest)
    return out
  }
  const { of, count } = sides, most = count ?? Math.floor(FIT.people / of)
  const room: number[] = Array.from({ length: Math.min(most, Math.max(2, Math.ceil(people.length / of))) }, () => of)
  for (const g of all) {
    let best = -1
    room.forEach((free, s) => { if (free >= g.length && (best < 0 || free > room[best]!)) best = s })
    if (best < 0 && room.length < most) best = room.push(of) - 1
    // Too many friends for one side: the lobby never lets that happen (partyFits). Then each goes where there is room.
    if (best < 0) { for (const i of g) { let s = room.indexOf(Math.max(...room)); if (s < 0) s = 0; room[s]!--; out[i] = s } continue }
    room[best]! -= g.length; for (const i of g) out[i] = best
  }
  return out
}
/** Whether friends can stay together in it. A party never gets into a format in which they would be rivals. */
export const partyFits = (f: Pick<MatchFormat, 'sides' | 'people'>, size: number) => size <= 1 || (f.sides.as === 'equal' ? size <= f.sides.of : f.sides.as === 'uneven' ? size <= Math.max(...f.sides.sizes, restOf(f.sides.sizes, f.people.most)) : f.sides.as === 'together' && size <= f.people.most)

/** The sides of the computers: first every side gets as many as the largest one, then come new sides, until `fill` bodies stand there. */
export function computersFor(f: Pick<MatchFormat, 'sides' | 'fill' | 'people'>, sides: readonly number[]): number[] {
  const want = Math.min(f.fill, f.people.most), out: number[] = [], room = () => sides.length + out.length < want && out.length < FIT.computers, on = new Map<number, number>()
  if (f.sides.as === 'together') { while (room()) out.push(0); return out }
  if (f.sides.as === 'each') { for (let s = sides.length; room(); s++) out.push(s); return out }
  for (const s of sides) on.set(s, (on.get(s) ?? 0) + 1)
  const uneven = f.sides.as === 'uneven' ? f.sides.sizes : null, of = f.sides.as === 'equal' ? f.sides.of : 0, count = uneven ? uneven.length : Math.min((f.sides as { count?: number }).count ?? Math.max(2, Math.floor(want / of)), Math.floor(f.people.most / of))
  const free = (s: number) => (uneven ? (uneven[s] || Infinity) : of) - (on.get(s) ?? 0)
  while (room()) {
    // The smaller side of "uneven" is never made stronger by more than its size, and both sides of a pair grow alike.
    let best = -1; for (let s = 0; s < Math.max(count, 2); s++) if (free(s) > 0 && (best < 0 || (on.get(s) ?? 0) < (on.get(best) ?? 0))) best = s
    if (best < 0) break
    on.set(best, (on.get(best) ?? 0) + 1); out.push(best)
  }
  return out
}

/**
 * Which role each body has, a place in format.roles or null. first: seats in the order in which they get one, for "turns" and
 * "best". By chance the order is drawn. A computer only gets what no person is left for.
 */
export function rolesFor(f: Pick<MatchFormat, 'roles'>, bodies: readonly { seat: number; side: number; bot: boolean }[], dice: () => number, first: readonly number[] = []): (number | null)[] {
  const out: (number | null)[] = bodies.map(() => null), luck = bodies.map(() => dice())
  f.roles.forEach((role, r) => {
    const rank = (i: number) => { const n = first.indexOf(bodies[i]!.seat); return role.given === 'chance' || n < 0 ? first.length : n }
    for (const side of new Set(bodies.map((b) => b.side))) {
      if (role.side !== undefined && role.side !== side) continue
      const can = bodies.flatMap((b, i) => (b.side === side && out[i] === null ? [i] : [])).toSorted((a, b) => Number(bodies[a]!.bot) - Number(bodies[b]!.bot) || rank(a) - rank(b) || luck[a]! - luck[b]!)
      for (const i of can.slice(0, role.count)) out[i] = r
    }
  })
  return out
}

// ---- One table for all formats of a game -----------------------------------------------------------------------------------

/**
 * Formats that can share a room: a duel for two does not stand in one line with squads for twenty-four, and whoever wants to race
 * boats never lands among cars. The first list has the
 * format that takes the most. One line is one kind of room in the program.
 */
export function queuesOf(formats: readonly MatchFormat[]): MatchFormat[][] {
  const out: MatchFormat[][] = []
  for (const f of formats.toSorted((a, b) => b.people.most - a.people.most)) { const q = out.find((l) => l[0]!.variant === f.variant && f.people.most * 2 >= l[0]!.people.most); if (q) q.push(f); else out.push([f]) }
  return out.map((l) => l.toSorted((a, b) => formats.indexOf(a) - formats.indexOf(b)))
}
export interface Wish { party: string | null; /** Id of a format, or null: whatever comes. */ wants: string | null; /** Matches in which he did not get his wish. */ waited: number }
/**
 * What the people of an open room play next. formats: one list of queuesOf(). There is ONE line per game and not one per format, so ten people never stand in
 * five empty rooms. The most wished format wins, and whoever did not get his wish counts more the next time, so everybody's
 * turn comes. A format counts only when enough people for it are there, or computers may fill it.
 */
export function nextFormat(formats: readonly MatchFormat[], people: readonly Wish[]): MatchFormat | null {
  const party = new Map<string, number>()
  for (const p of people) if (p.party) party.set(p.party, (party.get(p.party) ?? 0) + 1)
  const could = formats.filter((f) => [...party.values()].every((n) => partyFits(f, n)) && people.length <= f.people.most && (people.length >= f.people.least || f.fill > 0))
  const votes = (f: MatchFormat) => people.reduce((n, p) => n + (p.wants === f.id ? 1 + p.waited : 0), 0)
  // The same number of votes: the one in which more people meet people, then the creator's order.
  const real = (f: MatchFormat) => (f.sides.as === 'equal' && people.length <= f.sides.of && f.sides.of > 1 ? 0 : 1)
  return could.toSorted((a, b) => votes(b) - votes(a) || real(b) - real(a) || formats.indexOf(a) - formats.indexOf(b))[0] ?? null
}
export interface Table { people: number; /** What it plays next or now. */ format: string; /** Milliseconds until its next match, Infinity: he would only watch. */ inMs: number; most: number; /** People of the largest party, and whether this party fits. */ takes: boolean }
/**
 * The room for somebody who presses Play, or null: a new one. The fullest one that starts soon. His own format decides only
 * between rooms that both have company: two others there (GOOD), or everybody of his wish in one. picked: he has pressed this way on
 * the list of public lobbies, so one person who waits in it is enough.
 */
export function tableFor<T extends Table>(tables: readonly T[], wants: string | null, picked = false): T | null {
  const fit = tables.filter((t) => t.takes && t.people < t.most && t.inMs < Infinity), his = fit.filter((t) => t.format === wants)
  const best = (l: T[]) => l.toSorted((a, b) => Number(b.inMs <= TIMES.soon) - Number(a.inMs <= TIMES.soon) || b.people - a.people || a.inMs - b.inMs)[0] ?? null
  return best(his.filter((t) => t.people >= (picked ? 1 : GOOD))) ?? best(fit) ?? tables.filter((t) => t.takes && t.people < t.most).toSorted((a, b) => b.people - a.people)[0] ?? null
}
const GOOD = 2

// ---- Who has won --------------------------------------------------------------------------------------------------------------

/**
 * fallen: everybody who is beaten says it himself, and the program puts its clock on it. Nobody has to believe a winner.
 * screens: more than half of the people of the OTHER sides have seen it. together: nobody is beaten by a person.
 */
export type JudgedBy = 'fallen' | 'screens' | 'together'
export const judgedBy = (f: Pick<MatchFormat, 'sides' | 'goal' | 'turns'>): JudgedBy => (f.sides.as === 'together' ? 'together' : f.goal.is === 'last' && !f.turns ? 'fallen' : 'screens')

/** proofs: how often all screens of a match with bad connections said the same about who won, in our own room test. */
export interface Proof { agreed: number; of: number }
export const PROOF = { matches: 10 } as const
/**
 * What a win can bring. prize: coins from the pot, "players beaten", rules with "won". points: only what a run alone brings too.
 * A goal in the creator's own words is worth a prize when our test has seen all screens agree every time. Else the people play
 * it, and the page says "for points".
 */
export function worthOf(f: MatchFormat, proof: Proof | null, met: 'open' | 'link'): 'prize' | 'points' {
  if (judgedBy(f) === 'together' || met === 'link') return 'points'
  return f.goal.is !== 'own' || (proof !== null && proof.of >= PROOF.matches && proof.agreed === proof.of) ? 'prize' : 'points'
}

/**
 * Whether a win against strangers brings no coins in this format. Nobody has counted ten agreeing matches of a build yet, our test
 * plays one of each kind, so there is no proof for any goal of its own and it has no prize. When the count is stored with a
 * version, it goes in here, and into the match when it begins.
 */
export const forPoints = (f: MatchFormat | null | undefined, proof: Proof | null = null) => f != null && worthOf(f, proof, 'open') === 'points'

/** One person of a match, for placeSides. */
export interface SideRow {
  side: number
  /** When he was beaten or left. null: until the end. */
  out: number | null
  /** He left and did not come back, so his word is missing and his side has one less. */
  left: boolean
  /** The place of each side on his screen, 1 is the best. Missing or 0: that side was not there. null: his screen said nothing. */
  says: Readonly<Record<number, number>> | null
  /** His connection. null: his word counts for nobody (a guest, somebody without coins, the creator). */
  from: string | null
}
/** timeUp: the time was over before somebody had won. up: who has won then, see format.time. */
export interface Ends { by: JudgedBy; timeUp: boolean; up: MatchFormat['time']['up'] }
/**
 * The place of every side. null: the screens say different things, or nobody has said anything, and then nobody has won.
 * One vote for each connection. Nobody who sits behind a connection of the side in question is a witness for it.
 */
export function placeSides(rows: readonly SideRow[], { by, timeUp, up }: Ends): Map<number, number | null> {
  const sides = [...new Set(rows.map((r) => r.side))].sort((a, b) => a - b), out = new Map<number, number | null>()
  if (by === 'together') return new Map(sides.map((s) => [s, null]))
  if (by === 'fallen') {
    const { places, left } = lastOf(rows.map((r) => ({ side: r.side, out: r.out })))
    if (timeUp && left > 1 && up === 'nobody') return new Map(sides.map((s) => [s, null]))
    const stands = timeUp && typeof up === 'number' && rows.some((r) => r.side === up && r.out === null)
    rows.forEach((r, i) => out.set(r.side, !stands ? places[i]! : r.side === up ? 1 : Math.max(2, places[i]!)))
    return out
  }
  const gone = (s: number) => rows.every((r) => r.side !== s || r.left)
  const above = (a: number, b: number): boolean => {
    if (gone(a)) return false
    if (gone(b)) return true
    const own = new Set(rows.filter((r) => r.side === a && r.from !== null).map((r) => r.from)), votes = new Map<string, boolean>()
    for (const r of rows) if (r.side !== a && r.from !== null && !own.has(r.from) && !r.left && r.says) { const p = r.says[a] ?? 0, q = r.says[b] ?? 0; votes.set(r.from, (votes.get(r.from) ?? true) && p > 0 && (q === 0 || p < q)) }
    return [...votes.values()].filter(Boolean).length * 2 > votes.size
  }
  for (const a of sides) {
    const others = sides.filter((b) => b !== a), under = others.filter((b) => above(a, b) && !above(b, a)), over = others.filter((b) => above(b, a) && !above(a, b))
    out.set(a, under.length + over.length === others.length ? 1 + over.length : null)
  }
  // Two who both say that the other one was better: nobody is first, so a whole room cannot win by being kind.
  return out
}
/**
 * Who of the first side gets a part of its prize. Everybody, also those who fell on the way: they won it together. Only where
 * the beaten go on with the other side, whoever was turned has lost, and his part is not divided among the rest.
 */
export const sharesWin = (row: Pick<SideRow, 'out'>, then: MatchFormat['beaten']['then']) => then !== 'side' || row.out === null
/** Who has won a round, while the match runs: the side with the first place alone, or null. The program and the site ask the same. */
export function roundWinner(rows: readonly SideRow[], ends: Ends): number | null {
  const first = [...placeSides(rows, ends)].filter(([, p]) => p === 1).map(([s]) => s)
  return first.length === 1 ? first[0]! : null
}
/** Whether somebody has more than half of the rounds. won: the winner of every round so far, null for one that nobody has won. */
export function roundsOver(r: MatchFormat['rounds'], won: readonly (number | null)[]): { over: boolean; first: number | null } {
  const n = new Map<number, number>(); for (const s of won) if (s !== null) n.set(s, (n.get(s) ?? 0) + 1)
  const [a, b] = [...n].toSorted((x, y) => y[1] - x[1]), done = won.length >= r.of
  if (r.win === 'best' && a && a[1] * 2 > r.of) return { over: true, first: a[0] }
  return { over: done, first: done && r.win === 'best' && a && a[1] > (b?.[1] ?? 0) ? a[0] : null }
}

/**
 * Whether one person can have beaten the other for coins. Friends who came together never, also when one of them sat on
 * another side in an old match. The trigger beat_fits says the same in the database.
 */
export const rivals = (a: { side: number; party: string | number | null }, b: { side: number; party: string | number | null }) => a.side !== b.side && (a.party === null || a.party !== b.party)

// ---- The prize of a match -----------------------------------------------------------------------------------------------------------

/**
 * The part of the whole prize for one person, in millionths. The whole is matchTakes() of limits.ts for the first side, so more
 * places, larger sides and larger rooms never pay more, they only share it. A place pays only when at least as many sides are
 * behind it as are in front of it and in it. What nobody gets stays in the pot.
 * on: people on his side at the start, not computers. tied: sides that share this place.
 */
export function partOf(places: readonly number[] | undefined, place: number | null, o: { sides: number; on: number; tied: number }): number {
  const split = places ?? [100]
  if (place === null || place < 1 || (place > 1 && place > Math.floor(o.sides / 2))) return 0
  let sum = 0; for (let i = place - 1; i < place - 1 + Math.max(1, o.tied); i++) sum += split[i] ?? 0
  return Math.floor((sum * 10_000) / Math.max(1, o.tied) / Math.max(1, o.on))
}


// ---- How somebody looks ---------------------------------------------------------------------------------------------------------------------

/** Four more colours for sides 9 to 12. Twelve is as many as people tell apart, so there are never more than twelve sides of two. */
export const SIDE_COLORS = /* @__PURE__ */ [...SEAT_COLORS, { name: 'Lime', hex: '#a4d233' }, { name: 'Sky', hex: '#7cc7ff' }, { name: 'Wine', hex: '#8f2d56' }, { name: 'Sand', hex: '#e0b98a' }] as const
/**
 * With sides the colour belongs to the side, so all of "Red" are red. Everybody for himself: the colour of the seat, like
 * today, and from the ninth seat on the same colour again. The animal is what makes the name unique then (animalsFor).
 */
export const colorOf = (f: Pick<MatchFormat, 'sides'> | null, seat: number, side: number) => (f && (f.sides.as === 'equal' || f.sides.as === 'uneven') ? SIDE_COLORS[side % SIDE_COLORS.length]! : SEAT_COLORS[seat % SEAT_COLORS.length]!)
/** Nobody in a room has the animal of somebody else: 32 animals for 24 people. wish: his own animal. */
export function animalsFor(wish: number, taken: readonly number[]): number { for (let i = 0; i < ANIMALS.length; i++) { const a = (wish + i * 7) % ANIMALS.length; if (!taken.includes(a)) return a } return wish % ANIMALS.length }
