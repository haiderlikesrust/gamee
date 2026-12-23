import type { GameRule, GameSetup, GameToHost, HostToGame, OpenedCard } from '../../src/lib/bridge'
import type { GamePlayer, Item, SpotInfo, Tier } from '../../src/lib/types'
import { clamp } from './math'
import { readSetup, ruleList } from './rules'

// The game's side of src/lib/bridge.ts. The game only listens to the window
// that framed it, and never decides a price, a balance or a tier.

export type { GamePlayer, Item, Tier }

const V = 1 as const
const OPEN_TIER: Tier = { id: 'player', name: 'Player', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }
/** Shown only when no Coinop page is around the game. */
const SAMPLES: Item[] = [
  { id: 'practice-power', name: 'Sample power', description: 'Practice item. Hits 25% harder.', price: 2500, kind: 'unlock', effect: { key: 'damage', value: 1.25 } },
  { id: 'practice-heart', name: 'Sample health', description: 'Practice item. 25 more health.', price: 2000, kind: 'unlock', effect: { key: 'health', value: 25 } },
  { id: 'practice-boots', name: 'Sample boots', description: 'Practice item. Move 10% faster.', price: 1500, kind: 'unlock', effect: { key: 'speed', value: 1.1 } },
  { id: 'practice-gold', name: 'Sample gold look', description: 'Practice item. Looks only.', price: 5000, kind: 'cosmetic', effect: { key: 'gold-skin', value: 1 } },
]
const spotList = (v: unknown): SpotInfo[] => list<SpotInfo>(v).filter((s) => typeof s?.id === 'string').slice(0, 5).map((s) => ({ id: s.id, place: s.place, title: String(s.title ?? 'Card packs').slice(0, 24), line: String(s.line ?? '').slice(0, 80) }))
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

export interface BuyResult { ok: boolean; reason?: string }

/** Seconds after which a use the page never answered no longer counts. */
const FORGET = 10
/** Milliseconds between two hellos, and how long the page has to answer one. */
const HELLO = 120, HELLO_FOR = 2000
/**
 * What the player owns. The page is always right. A use only lowers the page's
 * number until the page has counted it too, so nothing is taken off twice.
 */
export class Stock {
  private own: Record<string, number> = {}
  private used: { id: string; at: number }[] = []
  /** Without a page around the game a use is final at once. */
  constructor(private readonly paged: boolean) {}
  count(id: string) { let n = this.own[id] ?? 0; for (const u of this.used) if (u.id === id) n--; return Math.max(0, n) }
  /** Takes one. now is in seconds. */
  take(id: string, now: number) {
    if (this.count(id) <= 0) return false
    if (this.paged) this.used.push({ id, at: now }); else this.own = { ...this.own, [id]: this.own[id]! - 1 }
    return true
  }
  /** Gives back uses that were never reported. */
  undo(ids: readonly string[]) { for (const id of ids) { const i = this.used.findLastIndex((u) => u.id === id); if (i >= 0) this.used.splice(i, 1); else this.add(id, 1) } }
  add(id: string, n: number) { this.own = { ...this.own, [id]: (this.own[id] ?? 0) + n } }
  /** The inventory as the page knows it. */
  set(inventory: Record<string, number>, now: number) {
    for (const [id, had] of Object.entries(this.own)) for (let n = had - (inventory[id] ?? 0); n > 0; n--) { const i = this.used.findIndex((u) => u.id === id); if (i < 0) break; this.used.splice(i, 1) }
    this.used = this.used.filter((u) => now - u.at < FORGET)
    this.own = { ...inventory }
  }
}

/**
 * Asks the Coinop page to show a pack spot. For the engine's menu and stands only, after a real press. Games cannot
 * import this file and the coin they get has no such function, so none can open a pack for the player.
 */
export let askSpot: (coin: Coin, spotId: string) => void

export class Coin {
  static { askSpot = (coin, spotId) => coin.#ask(spotId) }
  symbol = 'COIN'
  /** Whole coins the player holds. */
  balance = 0
  tier: Tier = OPEN_TIER
  tiers: Tier[] = [OPEN_TIER]
  items: Item[] = SAMPLES
  /** Names of badges the player was given, and of groups they belong to, for example "Regulars". */
  badges: string[] = []
  groups: string[] = []
  /** Where card packs are offered. The engine shows them. A game places the ones for the world with ctx.spot, and brings up the others with ctx.offerPack. */
  spots: SpotInfo[] = []
  /** True when runs do not count: signed out, or opened outside Coinop. */
  practice = true
  /** False when the game was opened on its own. */
  readonly hosted = window.parent !== window
  connected = false
  private stock = new Stock(this.hosted)
  /** Uses from before the page knew about the run. It only counts them while a run is open. */
  private held: string[] = []; private open_ = false
  private listeners = new Set<() => void>()
  private waiting = new Map<string, (r: BuyResult) => void>()
  private n = 0
  /** Wired by the engine. */
  onMessage: ((m: HostToGame) => void) | null = null
  onRules: ((rules: GameRule[]) => void) | null = null
  onPackOpened: ((card: OpenedCard) => void) | null = null
  /** Tells whoever asked for the setup that it is here, or that nobody will answer. */
  private answered: ((s: unknown) => void) | null = null

  constructor() {
    if (this.hosted) addEventListener('message', (e) => { if (e.source === window.parent) this.receive(e.data) })
  }

  /** What the creator has set. Without a page, or without an answer in time, the game's own values stay. */
  setup(): Promise<GameSetup> {
    if (!this.hosted) return Promise.resolve(readSetup(null))
    return new Promise((done) => {
      const hello = () => this.send({ t: 'hello', v: V }), again = setInterval(hello, HELLO), end = setTimeout(() => this.answered?.(null), HELLO_FOR)
      this.answered = (s) => { this.answered = null; clearInterval(again); clearTimeout(end); done(readSetup(s)) }
      hello()
    })
  }

  /** Talks to the Coinop page. The game's own code does not need this. */
  send(m: Exclude<GameToHost, { t: 'spot' }>) {
    if ((m as GameToHost).t === 'spot') throw new Error('Only a player at a stand or in the menu opens a pack spot. Place the stand with ctx.spot(id, { at }).')
    if (this.hosted) window.parent.postMessage(m, '*')
    if (m.t === 'runStart') { this.open_ = true; for (const itemId of this.held.splice(0)) this.send({ t: 'use', itemId }) } else if (m.t === 'runEnd') this.open_ = false
  }

  private receive(data: unknown) {
    if (typeof data !== 'object' || data === null) return
    const m = data as HostToGame
    if (m.t === 'init') { this.connected = true; this.symbol = String(m.symbol ?? 'COIN').slice(0, 12); this.items = list<Item>(m.items); this.tiers = list<Tier>(m.tiers).length ? list<Tier>(m.tiers) : [OPEN_TIER]; this.practice = !!m.practice; this.spots = spotList(m.spots); this.setPlayer(m.player); this.onRules?.(ruleList(m.rules)) }
    else if (m.t === 'setup') this.answered?.(m)
    else if (m.t === 'player') this.setPlayer(m.player)
    else if (m.t === 'purchase') { const w = this.waiting.get(m.requestId); if (w) { this.waiting.delete(m.requestId); w({ ok: !!m.ok, reason: m.reason }) } }
    else if (m.t === 'spots') { this.spots = spotList(m.spots); this.emit() }
    else if (m.t === 'rules') this.onRules?.(ruleList(m.rules))
    else if (m.t === 'packOpened') this.onPackOpened?.({ name: String(m.card?.name ?? '').slice(0, 80), rarity: String(m.card?.rarity ?? '').slice(0, 24) })
    this.onMessage?.(m)
  }
  private setPlayer(p: GamePlayer | undefined) {
    if (!p) return
    this.balance = Number(p.balance) || 0; this.tier = p.tier ?? OPEN_TIER; this.badges = list<string>(p.badges); this.groups = list<string>(p.groups); this.stock.set(p.inventory ?? {}, performance.now() / 1000)
    this.emit()
  }
  private emit() { for (const f of this.listeners) f() }

  on(_event: 'change', fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn) }

  /** Score multiplier, extra lives, shop discount and unlocks of the player's tier. */
  get perks() { return this.tier.perks }
  has(itemId: string) { return this.count(itemId) > 0 }
  /** How many of a consumable are left. */
  count(itemId: string) { return this.stock.count(itemId) }
  /** Uses up one consumable for good and tells the page. Returns false when there is none left. */
  use(itemId: string) {
    const item = this.items.find((i) => i.id === itemId)
    if (item && item.kind !== 'consumable') return this.has(itemId)
    if (!this.stock.take(itemId, performance.now() / 1000)) return false
    if (this.open_) this.send({ t: 'use', itemId }); else this.held.push(itemId)
    this.emit()
    return true
  }
  /** Gives back what was used for a run that never started. */
  refill() { if (!this.held.length) return; this.stock.undo(this.held); this.held.length = 0; this.emit() }

  /**
   * Multiplier from every owned unlock and cosmetic with this effect key. 1 when
   * nothing is owned, always between 0.1 and 10. Use it like: damage * coin.effect('damage')
   */
  effect(key: string) {
    let k = 1
    for (const i of this.items) if (i.effect?.key === key && i.kind !== 'consumable' && this.has(i.id)) k *= i.effect.value
    return Number.isFinite(k) ? clamp(k, 0.1, 10) : 1
  }
  /** Sum of owned values for this key, 0 when nothing is owned. */
  bonus(key: string) { let s = 0; for (const i of this.items) if (i.effect?.key === key && i.kind !== 'consumable' && this.has(i.id)) s += i.effect.value; return clamp(s, -1000, 1000) }
  /** True when an owned item has this effect key or the holder tier unlocks it. */
  unlocked(key: string) { return list<string>(this.tier.perks.unlocks).includes(key) || this.items.some((i) => i.effect?.key === key && i.kind !== 'consumable' && this.has(i.id)) }
  /** Consumables with this effect key that still have stock. */
  consumables(key?: string) { return this.items.filter((i) => i.kind === 'consumable' && this.count(i.id) > 0 && (key === undefined || i.effect.key === key)) }

  /** Price after the tier discount. The page always checks it again. */
  price(item: Item) { return Math.max(1, Math.ceil((item.price * (100 - clamp(this.tier.perks.discount, 0, 90))) / 100)) }

  /** Asks the Coinop page to sell an item. The player confirms there. */
  buy(itemId: string): Promise<BuyResult> {
    const item = this.items.find((i) => i.id === itemId)
    if (!item) return Promise.resolve({ ok: false, reason: 'That item is not for sale in this game.' })
    if (!this.hosted) { if (item.kind === 'consumable' || !this.has(itemId)) this.stock.add(itemId, 1); this.emit(); return Promise.resolve({ ok: true, reason: 'Practice item. No coins were spent.' }) }
    if (!this.connected) return Promise.resolve({ ok: false, reason: 'The game is still connecting to Coinop. Try again in a moment.' })
    const requestId = `b${Date.now().toString(36)}${++this.n}`
    return new Promise((done) => {
      const timer = setTimeout(() => { if (this.waiting.delete(requestId)) done({ ok: false, reason: 'The purchase was not finished in time. Nothing more will happen, try again if you still want it.' }) }, 300_000)
      this.waiting.set(requestId, (r) => { clearTimeout(timer); done(r) })
      this.send({ t: 'buy', requestId, itemId })
    })
  }
  /** Spots for the title menu, or for the shop. The others are in the shop too, so a stand nobody can reach never hides one. */
  spotsIn(place: 'menu' | 'shop') { return this.spots.filter((s) => (s.place === 'menu') === (place === 'menu')) }
  #ask(spotId: string) { if (this.hosted && this.spots.some((s) => s.id === spotId)) window.parent.postMessage({ t: 'spot', spotId } satisfies GameToHost, '*') }
  /** Opens the trade panel or the leaderboard on the Coinop page. */
  open(what: 'trade' | 'leaderboard') { this.send({ t: 'open', what }) }
  static readonly version = V
}
