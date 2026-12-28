import { coinRulesLeft, countsWhen, pays, waysOf } from '@/components/game/earn'
import type { Met, RoomKind, RoomWay, RoomWayView, TogetherMenu } from '@/lib/rooms'
import type { GameDetail, PlayerState, When } from '@/lib/types'

// What each way to play can earn this player now, in one line for each button of the menu. The numbers come from the same
// list as everything else a page says about earning. The game draws the lines and never makes one up.

const num = (n: number) => Math.floor(n).toLocaleString('en-US')
/** Whole as long as it is short: 12,400, then 250K, then 3.4M. Never more than there is. */
export const short = (n: number) => (n < 100_000 ? num(n) : n < 1e6 ? `${Math.floor(n / 1e3)}K` : `${Math.floor(n / 1e5) / 10}M`)

/** What one way to play can bring. match: the prize of the winner. from: with fewer people than that there is none yet. coins: the most that one rule pays. contest: one that such a run counts for. */
export interface Can { match: number; from?: number; coins: number; what: string | null; contest: string | null }
const NOTHING: Can = { match: 0, coins: 0, what: null, contest: null }
export const brings = (c: Can) => c.match >= 1 || c.coins >= 1 || c.contest !== null

/** The way somebody plays. as and met say what a win is worth: see "What counts" in docs/MULTIPLAYER.md. */
export type Play = { way: 'alone' } | { way: RoomWay; as: RoomKind | null; met: Met; /** RoomWayView.points */ points?: true }
/** Nothing in a private lobby counts. The same rule as pointsCount() on the server. */
const pointsCount = (p: Play) => p.way === 'alone' || p.met === 'open'

type LineGame = Parameters<typeof waysOf>[0] & Pick<GameDetail, 'creator'>
type LinePlayer = Pick<PlayerState, 'wallet' | 'balance' | 'rules' | 'coming' | 'coinRules'> | null

const DONE = 'is|are|was|were|gets'
const GOOD = 'beaten|cleared|finished|completed|won|defeated|destroyed|found|opened|built|caught|landed|solved|collected|scored|sunk|down|saved|delivered|taken'
/** "a boss is beaten" becomes "a boss", and only when it is something the player did. */
const thing = (label: string) => new RegExp(`^(?:the player |you )?(an? [\\w' -]{2,16}?) (?:${DONE}) (?:${GOOD})$`, 'i').exec(label.trim())?.[1]?.toLowerCase() ?? null

/** What a rule pays for, as the end of "Up to 500 COD". Null when it would be too long, or a riddle. */
export function whatFor(when: When, game: Pick<GameDetail, 'moments'>): string | null {
  switch (when.on) {
    case 'won': return when.first === 1 ? 'for a win' : `for the first ${when.first === 2 ? 'two' : 'three'}`
    case 'score': return `for ${num(when.points)} points`
    case 'seconds': return when.seconds % 60 === 0 ? `for ${when.seconds / 60} ${when.seconds === 60 ? 'minute' : 'minutes'}` : `for ${when.seconds} seconds`
    case 'moment': {
      const what = when.nth === 1 && thing(game.moments.find((m) => m.key === when.key)?.label ?? '')
      return what ? `for ${what}` : null
    }
    default: return null
  }
}

export function canEarn(game: LineGame, player: LinePlayer, play: Play): Can {
  // Whoever launched the game cannot be paid by it.
  if (player?.wallet === game.creator || !pointsCount(play)) return NOTHING
  const there = waysOf(game).filter((w) => pays(w) && countsWhen(w, play.way) && (!w.beats || (play.way === 'versus' && play.met === 'open' && !play.points)))
  // Somebody who holds too little sees everything, because the line below the buttons says how much is missing.
  const mine = there.filter((w) => player?.wallet && w.minHold <= player.balance), all = mine.length ? mine : there
  const left = coinRulesLeft(game, player) > 0
  const rule = left ? all.find((w) => w.kind === 'rule' && (!player?.wallet || (player.rules[w.id] ?? 0) > 0)) : undefined
  const when = rule && game.economy.rules.find((r) => r.id === rule.id)?.when
  return {
    match: all.find((w) => w.kind === 'match')?.coins ?? 0,
    coins: rule?.coins ?? 0, what: when ? whatFor(when, game) : null,
    contest: all.find((w) => w.kind === 'event' || w.kind === 'contest')?.name ?? null,
  }
}

/** Under a wide button. */
export function longLine(c: Can, symbol: string): string {
  if (c.match >= 1) return c.from ? `From ${c.from} players on, up to ${short(c.match)} ${symbol}` : `The winner gets up to ${short(c.match)} ${symbol}`
  if (c.coins >= 1) return c.what ? `Up to ${short(c.coins)} ${symbol} ${c.what}` : `Earn up to ${short(c.coins)} ${symbol}`
  if (c.contest) return c.contest.length <= 22 ? `Counts for ${c.contest}` : 'Counts for the contest that is on'
  return 'For fun'
}
/** Under a button half as wide. */
export const shortLine = (c: Can, symbol: string) => (Math.max(c.match, c.coins) >= 1 ? `Up to ${short(Math.max(c.match, c.coins))} ${symbol}` : c.contest ? 'Contest is on' : 'For fun')

/** One line below all buttons, when it is about the player and not about a way to play. */
export function ownLine(game: LineGame, player: LinePlayer, any: boolean): string | null {
  if (!any) return null
  if (!player?.wallet) return `Free to play. Sign in to earn ${game.symbol}.`
  if (player.wallet === game.creator) return 'This is your own game, so it cannot pay you.'
  const holds = waysOf(game).filter(pays).map((w) => w.minHold), least = Math.min(...holds)
  if (player.balance < least) return `Hold ${num(least)} ${game.symbol} to earn. You keep them.`
  return null
}

/**
 * Where Play leads. It never leads away from what pays: into a match when somebody is here, unless only a run alone pays now.
 * With nobody here it is a run alone, at once.
 */
export const playIs = (here: number, alone: Can, others: Can): TogetherMenu['play'] => (here > 0 && (brings(others) || !brings(alone)) ? 'together' : 'alone')

/** The menu of a game for one player. Null: only Play, as before. */
export function togetherMenu(game: LineGame & Pick<GameDetail, 'together' | 'here'>, player: LinePlayer): TogetherMenu | null {
  const { together } = game
  if (!together || together.rests || together.ways.length === 0) return null
  const { symbol } = game, here = Math.max(0, game.here)
  const alone = canEarn(game, player, { way: 'alone' })
  // Each way of a creator's own has a prize of its own size: the larger the side, the smaller the part of one.
  const from = game.winNow?.from ?? 0
  const with_ = (w: RoomWayView, met: Met): Can => {
    const c = canEarn(game, player, { way: w.way, as: w.as, met, points: w.points }), own = w.format ? game.winNow?.by?.[w.format] : undefined
    // Whoever presses Play is one of them.
    return c.match < 1 ? c : { ...c, ...(own !== undefined && { match: own }), ...(from > here + 1 && { from }) }
  }
  const open = together.ways.map((w) => with_(w, 'open'))
  const best = (all: Can[]) => all.toSorted((a, b) => b.match - a.match).find((c) => c.match >= 1) ?? all.toSorted((a, b) => b.coins - a.coins).find(brings) ?? NOTHING
  const others = best(open), play = playIs(here, alone, others)
  return {
    ways: together.ways.map((w, i) => ({ way: w.way, as: w.as, most: w.most, ...(w.format && { format: w.format, name: w.name }), line: together.ways.length > 1 ? longLine(open[i]!, symbol) : null })),
    here, play,
    lines: {
      play: longLine(play === 'alone' ? alone : others, symbol),
      // Alone, or "With others" when Play is alone. With nobody here there is no such button.
      other: here > 0 ? shortLine(play === 'alone' ? others : alone, symbol) : null,
      friends: PRIVATE_LINE, lobbies: 'See what is open',
    },
    own: ownLine(game, player, [alone, ...open].some(brings) || player?.wallet === game.creator),
  }
}

/** Under every way into a private lobby, before anybody goes in. */
export const PRIVATE_LINE = 'With friends. Nothing in it counts.'

/** Always there where somebody could think that he plays for his own coins. */
export const FREE_LINE = 'Prizes come from the treasury of the game. Nobody pays to play, and nobody loses coins.'

/** The same place in a starting game of /try. There is no treasury behind it. */
export const PRACTICE_LINE = 'This is practice. Nobody pays, nothing can be won, and nothing is saved.'

/** On the page of a game, next to Play. Null when nobody can play it together now. */
export function pageLine(game: LineGame & Pick<GameDetail, 'together'>): string | null {
  const ways = game.together?.ways ?? []
  if (!ways.length || game.together?.rests) return null
  const alone = brings(canEarn(game, null, { way: 'alone' })), others = ways.some((w) => brings(canEarn(game, null, { way: w.way, as: w.as, met: 'open', points: w.points })))
  const pay = alone && others ? `Both can earn ${game.symbol}.` : others ? `Matches with others can earn ${game.symbol}.` : alone ? `Runs alone can earn ${game.symbol}.` : ''
  return `Play alone or with others. ${pay}`.trim()
}
