import type { Build, Care, DiaryLine, Next, Step } from './director'
import type { GrownView, GrowWait } from './grow'
import type { InLine } from './in-line'
import type { Builder, Item, Moment, PlaySettings, Rule, Settings, Tier } from './types'

// What the studio gets about the plan and the diary. Only the creator gets it: the texts of waiting cards are private.

/** now: the AI works on it. look: a version with it waits for the creator. stuck: it did not work out, and nothing starts by itself. */
export type RowState = 'now' | 'look' | 'waits' | 'out' | 'stuck' | 'done'
export interface PlanRow {
  id: string; own: boolean; name: string
  /** The words of an own card, and what a step is for. */ text: string
  /** The most the next try can cost, and what went into it so far. In micros. */ most: number; spent: number
  by?: Builder; care?: Care; state: RowState
  /** Why it is stuck. */ why?: string
  /** The AI thought of this one by itself, and this is its reason. */ idea?: string
}
/** A finished version that players do not have yet. */
export interface TryoutView {
  id: string; name: string; notes: string; cost: number; madeAt: number
  /** When players get it without an answer. */ endsAt: number
  /** Its creator has said yes, or nobody has to. It goes live at that moment. */ given: boolean
  /** The version players have, and the number this one gets. */ live: number; n: number
  /** Another version went live in the meantime, and the two are being brought together. */ stale: boolean
  picture: string | null; changed: string[]
  /** Why players cannot get it as it is. */ holds: string | null
  /** What is left of the money of this card, for sending it back. */ left: number
  tests: TestView[]
}
/** A test of the creator in one version. wall: it has held before, so a build that loses it does not reach players. */
export interface TestView { id: string; text: string; ok: boolean | null; how: string; wall: boolean }
export interface PlanView {
  build: Build
  /** For running an action in the page before it is sent. */ steps: Step[]; busy: string[]; done: string[]
  rows: PlanRow[]
  next: Next | null
  /** id null: a repair. */
  now: { job: string; id: string | null; name: string; queued: boolean; /** Its place, and how long such work takes. */ line?: InLine; spent: number; most: number } | null
  money: { earned: number; available: number }
  /** What such changes usually cost. Null: too few to say anything. */ usual: Record<Care, { from: number; to: number } | null>
  /** Bugs that wait because the creator chose so. */ repairs: { waiting: number; why: 'ask' | 'later' | null; /** What the repair can cost. */ most: number }
  tryout: TryoutView | null
  /** An older version that is on its way back. */ back: number | null
  builder: Builder
  /** In the version players have. */ tests: TestView[]; live: number
  /** The world that goes on growing. */ grow: GrowView
}
/** waits: why nothing new begins right now. Null: the AI thinks of something soon. parts: what it thought of so far, the newest first. */
export interface GrowView { on: boolean; words: string; waits: { why: GrowWait; until?: number; missing?: number } | null; parts: (GrownView & { seen: string })[] }

/** A version in the frame of the studio. Nothing in it counts: it gets practice coins and no session. */
export interface LookView {
  /** Null: it is not live yet. */ n: number | null; src: string; behind: string; picture: string | null
  items: Item[]; tiers: Tier[]; moments: Moment[]; rules: Rule[]; setup: PlaySettings
  /** What stands on the signs in the game, see signs.ts. */ coin: { name: string; symbol: string; logo: string; settings: Pick<Settings, 'signs'> }
}
/** What an older version is next to another one, and whether it can come back. */
export interface CompareView { n: number; with: number | null; changed: string[]; refused: string | null; saved: number }

export interface DiaryEntry extends Omit<DiaryLine, 'undo'> { key: string; /** Can be taken back right now. */ undo?: number }
export interface DiaryView { lines: DiaryEntry[]; /** Ask for lines before this. */ more: number | null; /** In micros. */ week: number; all: number }
