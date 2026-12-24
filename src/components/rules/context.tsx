'use client'

import { createContext, useContext } from 'react'
import type { Loose, Offer } from '@/lib/brief'
import { meetOf, type ManifestMatch } from '@/lib/match'
import type { ManifestRoom, RoomsTested, RoomWayView, TogetherSaid } from '@/lib/rooms'
import { runsByItself, undecided, type Terms } from '@/lib/rules'
import type { Contest, DialView, Economy, GameDetail, GamePlan, Moment, Plugins, PublicConfig, Rule, Settings, TemplateId, Without } from '@/lib/types'
import type { Book, Chapter } from './problems'

// What every chapter needs to know. The create page and the studio each put their own in here.

export interface Game {
  symbol: string
  prompt: string
  /** What a whole coin costs right now, in dollars. */
  price: number
  dials: DialView[]
  moments: Moment[]
  /** What means nothing in this game, like the weather at a table. It is shown as such and cannot be picked. */
  without: readonly Without[]
  /** How people can play this game together. Empty: they cannot, or this site has no program for it. Then nothing speaks of it. */
  rooms: readonly ManifestRoom[]
  /** What it can do when its creator shapes a match. Left out by games from before there was that. */
  match?: ManifestMatch | undefined
  /** Our own test of playing together in the version players have. Only in the studio. */
  roomsTested?: RoomsTested
  /** What the description says about playing together. Only in the studio, because the create page shows it next to the question. */
  saidTogether?: TogetherSaid | null
  /** Rules that stand in the description and could be taken from there. */
  said: Rule[]
  /** What has to be said about one of them, by its id. */
  notes?: Record<string, string>
  /** Moments that shall pay coins, and the description does not say how many. */
  open?: Moment[]
  /** Contests and events that stand in the description with a time, offered the same way. */
  timed?: GamePlan['timed']
  /** Contests that the description asks for. They count from the launch, as long as nobody has divided the money. */
  asked?: GamePlan['asked']
  /** What the description says about buybacks, offered the same way. */
  buyback?: GamePlan['buyback']
  config: PublicConfig | undefined
  template: TemplateId | null
  /** Only in the studio: the game as players have it. */
  live: GameDetail | null
  /** What the answers to the questions about the game lead to. Only offered. */
  answers?: { offers: Offer[]; rules: Rule[] }
  /** Words about coins that nothing came from. start: they pressed "Make a rule" beside these before the step opened. */
  loose?: { lines: Loose[]; start: string | null; /** A rule was made of them, or nothing is meant. */ onHeard: (words: string) => void; /** The first press was handled. */ onStarted: () => void }
}

export interface Desk {
  game: Game
  book: Book
  /** The names of things in this game, for sentences. */
  terms: Terms
  /** Changes a part of the economy or of the settings. */
  change: (next: Partial<Economy>) => void
  set: (next: Partial<Settings>) => void
  replace: (next: Book) => void
  /** A sentence about one field. Fields that were not touched stay quiet until everything has been checked. */
  problem: (key: string) => string | undefined
  problems: (start: string) => string[]
  checked: boolean
  /** The row that is open, so that a mistake or something new can be shown. */
  row: string | null
  openRow: (id: string | null) => void
  /** Opens a row that was just made and goes there. */
  showNew: (id: string) => void
  added: string | null
  goTo: (chapter: Chapter) => void
  /** Opens the planner for a new event, further down in the chapter Money. It says when it has done so. */
  startEvent: () => void
  eventWanted: boolean
  eventStarted: () => void
  plugins: Plugins
  setPlugins: (next: Plugins) => void
  /** Asks for the game again after something was done right away, like planning an event. */
  reload: () => Promise<void>
  /** Our idea for this game. Asks the server when it is not here yet. */
  plan: () => Promise<GamePlan>
}

/** The ways people can play it together, as it is chosen right now. */
export const waysNow = ({ game, book }: Pick<Desk, 'game' | 'book'>): RoomWayView[] => meetOf(book.settings, game, 'works').ways

/** The rules as they will run. Before the launch, what nobody has decided about the money runs by itself. */
export const asItRuns = ({ game, book }: Pick<Desk, 'game' | 'book'>): Economy => (game.live ? book.economy : runsByItself(book.economy, !!book.events?.length, game.buyback, game.asked))
/** Nobody has said yet where the money goes, and it will run by itself. */
export const itself = ({ game, book }: Pick<Desk, 'game' | 'book'>) => !game.live && undecided(book.economy.treasury)

/** Contests of the description that count without having been added. */
export const askedNow = (desk: Pick<Desk, 'game' | 'book'>): Contest[] => (itself(desk) ? asItRuns(desk).treasury.contests.filter((c) => c.id.startsWith('said-') && !desk.book.economy.treasury.contests.includes(c)) : [])

const DeskContext = createContext<Desk | null>(null)
export const DeskProvider = DeskContext.Provider

export function useDesk(): Desk {
  const desk = useContext(DeskContext)
  if (!desk) throw new Error('useDesk() needs a <Rulebook> above it')
  return desk
}

/** "$2.50 right now", or a hint to fill the field in. */
export const worth = (coins: number, price: number, usd: (n: number) => string) => (Number.isFinite(coins) ? `${usd(coins * price)} right now` : 'Enter a number of coins.')

/** The owner has stopped payouts for a while, so no page names a time for them. A game says it itself. Before the launch the site does. */
export const stopped = ({ live, config }: Pick<Game, 'live' | 'config'>) => live ? live.payoutsPaused : !!config?.payoutsEnabled && config.paused.payouts
