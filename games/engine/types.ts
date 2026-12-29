import type * as THREE from 'three'
import type { Manifest } from '../../src/lib/types'
import type { AudioEngine } from './audio'
import type { TextureOptions } from './materials'
import type { BoardCtx } from './board'
import type { CastCtx } from './cast'
import type { Coin, Item } from './coin'
import type { Effects } from './fx'
import type { Hud } from './hud'
import type { Input } from './input'
import type { Rng, Vec3 } from './math'
import type { OpenedCard } from '../../src/lib/bridge'
import type { BoostKind, Happening } from './rules'
import type { Mobs, Nav, NavOptions, Pickups, WaveOptions, Waves } from './mobs'
import type { ViewModel } from './hands'
import type { WeaponColors, WeaponKind } from './models'
import type { Movers } from './movers'
import type { Physics } from './physics'
import type { FirstPerson, FirstPersonOptions, Player, Runner, RunnerOptions, ThirdPerson, ThirdPersonOptions, TitleView, Vehicle, VehicleOptions } from './players'
import type { Renderer } from './render'
import type { Room } from './room'
import type { Sky } from './sky'
import type { SignCalls } from './signs'
import type { Stand, StandOptions } from './spots'
import type { World } from './world'

export type { Manifest }

export interface Time {
  /** Seconds of play since the run started. Stops while paused. */
  now: number
  /** Length of one update, always 1/60. */
  readonly dt: number
  /** Real seconds since the page opened. */
  real: number
  /** Current speed of time. */
  scale: number
  /** Slow motion: slow(0.3, 0.8) runs at 30% for 0.8 real seconds. */
  slow(scale: number, seconds: number): void
  /** Freezes everything for a blink to sell a heavy hit. 0.05 is typical. */
  hitStop(seconds: number): void
  /** Runs fn once after some seconds of play. Returns a cancel function. */
  after(seconds: number, fn: () => void): () => void
  /** Runs fn again and again. Returns a cancel function. */
  every(seconds: number, fn: () => void): () => void
}

export interface Run {
  /** True from startRun until the run ends. */
  readonly active: boolean
  /** Which of hud.modes the player started with. Empty for the plain Play button. */
  readonly mode: string
  /** Points so far, multiplier included. */
  readonly score: number
  /** Seconds since the run started. */
  readonly seconds: number
  /** Holder tier bonus times any score boost that counts right now. */
  readonly multiplier: number
  /**
   * How much stronger or faster a rule makes the player right now, 1 when it does not. Damage dealt to mobs, crowds, walkers,
   * machines and fighters, and every player's movement, have it in them already. Multiply only your own numbers with it.
   */
  boost(what: BoostKind): number
  /** Spare lives. Starts at the tier's extra lives plus an extra life item if the player owns one. */
  lives: number
  /** Adds points times the multiplier and updates the display. Returns what was added. */
  add(points: number): number
  /** Uses one life. Returns false when there is none. player.hurt() does this for you. */
  useLife(): boolean
  /** Ends the run and shows the result. facts are extra lines, for example { Wave: 7, Accuracy: '62%' }. */
  end(o?: { title?: string; facts?: Record<string, string | number>; /** Seconds until the result shows, 0 to 6. Default 1.5. */ hold?: number; /** How fast time runs until then. Default 0.35, 1 is normal. */ slow?: number; /** A race with others: seconds at the finish, less is better. Without it the score decides who is ahead. */ time?: number; /** A duel with others: true when this player has won, null for a draw. */ won?: boolean | null }): void
  /** Removes an object, controller, sound loop or anything with dispose() when the next run starts. Returns it. */
  own<T>(thing: T): T
}

export interface Bot {
  /** True when a computer plays, for tests. */
  readonly active: boolean
  move(right: number, forward: number): void
  /** Turns the view by radians. */
  look(right: number, up: number): void
  hold(action: string, on?: boolean): void
  press(action: string): void
  /** Turns the player's view toward a point. Returns the remaining angle. */
  aimAt(point: THREE.Vector3, speed?: number): number
  /** Moves toward a point whatever the view direction. */
  goTo(point: { x: number; z: number }): number
}

export interface Ctx extends BoardCtx, CastCtx, Movers {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  /** Our side plays this visit again and nobody looks: a game may leave out what is only seen or heard. Never anything that changes the run, takes a number from Math.random() or puts a button on the page. */
  readonly unseen: boolean
  renderer: Renderer
  input: Input
  audio: AudioEngine
  fx: Effects
  hud: Hud
  coin: Coin
  /** Repeatable random numbers. Reseeded for every run. */
  rng: Rng
  time: Time
  params: Manifest['params']
  theme: Manifest['theme']
  manifest: Manifest
  bot: Bot
  world: World
  sky: Sky
  physics: Physics
  mobs: Mobs
  pickups: Pickups
  run: Run
  /** The active controller. */
  player: Player | null
  firstPerson(o?: FirstPersonOptions): FirstPerson
  thirdPerson(o: ThirdPersonOptions): ThirdPerson
  vehicle(o: VehicleOptions): Vehicle
  runner(o: RunnerOptions): Runner
  /** Playing with others. Alone it is a room with one seat, and everything in it works the same. See together.md. */
  room: Room
  /**
   * Says that something from manifest.moments happened, at the very moment it does. Rules of the creator start from it.
   * value is for rules in words, for example the wave or the name of the boss.
   */
  moment(key: string, value?: number | string): void
  /** What the player keeps until next time. Once, in setup, with the defaults: save = ctx.save({ start: { reached: 1 }, keep: { stars: {} } }). Then just change save.start.reached. `start` is whatever makes a run easier, longer or worth more. Read it in startRun: a ranked run has the defaults in it. before() runs right before it is written, for what takes work to put together, like a world of blocks. */
  save<S extends object = object, K extends object = object>(d: { start?: S; keep?: K }, before?: () => void): { start: S; keep: K }
  /** Carries out the "then" of a rule in words. The task names the id. Call it in setup, or in startRun for what lives in one run. */
  onRule(id: string, fn: (h: Happening) => void): void
  /** For a game without a player who has health: what a rule does that gives health back. share is 0.1 to 1. */
  onHeal(fn: (share: number) => void): void
  /**
   * Says on the loading screen what is being made: await ctx.loading('Building the town', 0.2). share is how much is done, 0 to 1.
   * The page draws it before setup goes on, and the graphics card starts on what is in the level so far. For a setup that takes longer than a second.
   */
  loading(text: string, share?: number): Promise<void>
  /** Offers a card pack from manifest.packs at a good moment. The engine asks the player, at most once a minute and five times per run. True when it did, or will as soon as calm() allows. */
  offerPack(id?: string): boolean
  /** The player opened a card pack. Show the card in the world if it fits. It may change how things look, never the score or the strength. */
  onPack(fn: (card: OpenedCard) => void): void
  /** Places the stand of a pack spot. The task names the id. It shows only while the creator has the spot switched on. */
  spot(id: string, o: StandOptions): Stand
  /** Posters, billboards, flags and lit bands with the coin of this game on them: signs.board({ at: [0, 0, -30] }). Only looks. */
  signs: SignCalls
  /** All vehicles in the world, the player's included. */
  vehicles: Vehicle[]
  /** First person weapon in the player's hands. Replaces the previous one. */
  viewModel(kind: WeaponKind, colors?: WeaponColors & { sleeve?: THREE.ColorRepresentation; glove?: THREE.ColorRepresentation; cuff?: THREE.ColorRepresentation }): ViewModel
  /** Builds the walking grid. Call it after the level exists. */
  nav(o: NavOptions): Nav
  navGrid: Nav | null
  waves(o: WaveOptions): Waves
  /** Blends an object you move in update() between updates, so it looks smooth on fast screens. */
  smooth(o: THREE.Object3D): void
  /** Loads an image from the game's assets folder: texture('assets/wall.webp'). */
  texture(path: string, o?: TextureOptions): THREE.Texture
  /** Number from manifest.params. Throws a clear error when it is missing. */
  num(name: string): number
}

export interface Game {
  manifest: Manifest
  /** Builds everything that stays for all runs: level, sky, static objects. May be async. */
  setup(ctx: Ctx): void | Promise<void>
  /** Prepares one run: player, enemies, counters. Runs again for every new run. */
  startRun(ctx: Ctx): void
  /** 60 times per second while playing. */
  update(dt: number, ctx: Ctx): void
  /** After a run ended, before the result shows. */
  endRun?(ctx: Ctx): Record<string, string | number> | void
  /** Runs instead of update() on the title, while a run comes to its end and behind the result. ctx.run.active is false. */
  idle?(dt: number, ctx: Ctx): void
  /** False while a card over the game would be in the way, in a fight for example. Offers of card packs, also those of rules, wait until it is true. */
  calm?(ctx: Ctx): boolean
  /** Plays the game by itself in tests. Called before each update. */
  bot?(ctx: Ctx): void
  /** Camera for the title screen. */
  view?: TitleView & { /** Used instead when the screen is taller than wide. */ phone?: TitleView }
  /** Shop items shown when the game is opened outside Ploot. */
  practiceItems?: Item[]
}
