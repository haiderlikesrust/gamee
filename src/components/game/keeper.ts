import { api, ApiFailure, errorText } from '@/lib/client'
import { GUEST_SAVES, SAVE_EVERY_MS, saveProblem, type Saved } from '@/lib/saves'

// What a game keeps for its player, on the side of our page. The game sends its newest state whenever it likes. Here it
// is written: to the wallet of the player, or into this browser for somebody without one. The frame of a game has no
// storage of its own. No React in here, so a test can play it through.

// ---- Guests ----------------------------------------------------------------------

const KEY = 'ploot:save:'
interface Guest extends Saved { at: number }
type Box = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

/** Saves of somebody without a wallet, in the storage of this browser. Where that is blocked they last as long as the page. */
export class GuestSaves {
  private here = new Map<string, Guest>()
  constructor(private readonly find: () => Box | null = () => localStorage) {}
  /** Null where a browser blocks it, or does not have it. */
  private box() { try { return this.find() } catch { return null } }

  read(game: string): Guest | null {
    const mine = this.here.get(game)
    if (mine) return mine
    try {
      const v = JSON.parse(this.box()?.getItem(KEY + game) ?? 'null') as Partial<Guest> | null
      if (!v || typeof v.rev !== 'number' || (v.text !== '' && saveProblem(v.text))) return null
      return { text: v.text!, rev: v.rev, at: Number(v.at) || 0 }
    } catch { return null }
  }
  write(game: string, s: Saved) {
    // The time stands first, so the oldest are found without reading them all.
    const v = { at: Date.now(), ...s }, box = this.box()
    this.here.delete(game)
    // A full storage takes a new one when the oldest are gone.
    for (let tries = 0; box && tries < 4; tries++) {
      try {
        const all = this.all(box).filter((g) => g !== game)
        for (const g of all.slice(0, Math.max(0, tries && Math.ceil(all.length / 4), all.length - GUEST_SAVES + 1))) box.removeItem(KEY + g)
        box.setItem(KEY + game, JSON.stringify(v))
        return
      } catch { /* no room, or no permission */ }
    }
    this.here.set(game, v)
  }
  remove(game: string) { this.here.delete(game); try { this.box()?.removeItem(KEY + game) } catch { /* it was never there */ } }
  /** Games with a save, the oldest first. */
  private all(box: Box): string[] {
    const out: [string, number][] = []
    for (let i = 0; i < box.length; i++) {
      const k = box.key(i)
      if (!k?.startsWith(KEY)) continue
      out.push([k.slice(KEY.length), Number(/^\{"at":(\d+)/.exec(box.getItem(k) ?? '')?.[1] ?? 0)])
    }
    return out.sort((a, b) => a[1] - b[1]).map(([g]) => g)
  }
}
const guests = new GuestSaves()

// ---- One player in one game -------------------------------------------------------

/** How a save reaches the server. Tests put a pretend one here. */
export interface SaveNet {
  put(game: string, body: { sessionId: string; rev: number; text: string }, closing: boolean): Promise<{ rev: number }>
  drop(game: string): Promise<unknown>
}
/** What a browser still sends for a page that is gone, in bytes. */
const KEEPALIVE = 60_000
const net: SaveNet = {
  put: (game, body, closing) => { const text = JSON.stringify(body); return api(`/api/games/${game}/save`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: text, keepalive: closing && text.length < KEEPALIVE, signal: AbortSignal.timeout(20_000) }) },
  drop: (game) => api(`/api/games/${game}/save`, { method: 'DELETE' }),
}

export interface KeeperSession { id: string; wallet: string | null; version: number; save?: Saved | null }
export interface KeeperWires {
  game: string
  /** The server has forgotten the session, so a new one is asked for. */
  renew(): Promise<{ id: string; wallet: string | null }>
  say(text: string, tone?: 'plain' | 'bad'): void
  /** Whether there is something that "Start over" would delete. */
  has(yes: boolean): void
  net?: SaveNet
  guests?: GuestSaves
}

/** Milliseconds of a run in which a crash is blamed on what was saved. */
const BLAMED_MS = 10_000
/** Nothing is saved any more, and the player goes on. Somebody may build for an hour, so he hears it again. */
const REMIND_MS = 120_000
export const ELSEWHERE = 'This game is open somewhere else too, and your progress is saved there. Reload to go on.'
export const WITHOUT = 'Your saved progress did not load this time, so you play without it. It is still kept.'

export class Keeper {
  private id = ''; private wallet: string | null = null; private version = 0
  /** The text that is saved, and the number of its writing. */
  private text = ''; private rev = 0
  /** The newest state of the game, while it is not saved. */
  private newest: string | null = null
  /** A text whose answer got lost. It is sent again before anything newer, because the server may have it. */
  private unsure: string | null = null
  /** Nothing is written. off: not in this load. */
  private off = true
  /** The game was told what is saved. One that never asked keeps nothing. */
  private told = false
  /** The game got something other than an empty save. */
  private gave = false
  /** The version that broke with the save of this player. */
  private broke_: string | null = null
  private wroteAt = -Infinity; private timer: ReturnType<typeof setTimeout> | undefined; private busy: Promise<void> | null = null
  /** Why nothing is written any more, and when that was said. */
  private halted: { why: string; at: number } | null = null
  /** When the run began that is going on. */
  private runAt: number | null = null
  /** Counts the loads, so an answer from before says nothing about now. */
  private nth = 0
  private readonly net: SaveNet; private readonly guests: GuestSaves
  constructor(private readonly w: KeeperWires) { this.net = w.net ?? net; this.guests = w.guests ?? guests }

  /** The game is put into the frame, from its beginning. Before that, settle() writes what is left of the load before. */
  load(s: KeeperSession) {
    const left = this.wallet === s.wallet && !this.off ? { newest: this.newest, unsure: this.unsure, rev: this.rev } : null
    // Somebody signs in: what he has played as a guest is written down first.
    if (!this.wallet && !this.off) this.keepHere()
    this.nth++; this.dead = false; this.halted = null
    clearTimeout(this.timer); this.timer = undefined
    this.id = s.id; this.wallet = s.wallet; this.version = s.version
    this.newest = this.unsure = null; this.told = this.gave = this.off = false; this.wroteAt = -Infinity; this.runAt = null
    const guest = this.guests.read(this.w.game), mine = s.wallet ? s.save : guest
    // Nobody could read it. Writing now could replace something better.
    if (mine === undefined) { this.off = true; this.text = ''; this.rev = 0; return this.tell() }
    this.text = mine?.text ?? ''; this.rev = mine?.rev ?? 0
    // The connection was gone, and this page knows more than what is saved.
    if (left && left.rev === this.rev) this.newest = left.newest ?? left.unsure
    else if (left?.unsure && left.unsure === this.text) this.newest = left.newest
    // Somebody played first and signed in then. It is his from now on. If his wallet has something already, that one stays.
    if (s.wallet && !this.text && this.newest === null && guest?.text) this.newest = guest.text
    if (this.newest !== null) void this.write()
    if (this.without) this.off = true
    this.tell()
  }
  /** The same player has another session now. The game goes on. */
  renewed(s: { id: string; wallet: string | null }) { if (s.wallet === this.wallet) this.id = s.id }
  private get who() { return `${this.version} ${this.wallet}` }
  private get unsaved() { return this.newest ?? this.unsure }
  private tell() { this.w.has((this.unsaved ?? this.text) !== '') }

  /** The part of "setup" that the game gets. Without `save` it keeps nothing. */
  setup(): { save?: string | null } {
    this.told = true
    if (this.off) return {}
    const text = this.unsaved ?? this.text
    this.gave = text !== ''
    return { save: text || null }
  }

  /** The game says what it wants to keep. */
  hear(text: string) {
    if (this.halted && text !== this.text && Date.now() - this.halted.at > REMIND_MS) this.halt(this.halted.why)
    if (this.off || !this.told) return
    this.newest = text === this.text && this.unsure === null && !this.busy ? null : text
    this.tell()
    if (this.newest !== null) this.later()
  }

  /** Nothing is written from here on, and the player has to know. */
  private halt(why: string) { this.off = true; this.halted = { why, at: Date.now() }; this.w.say(why, 'bad') }

  /** The page is closed or cannot be seen any more. What is small enough is still sent after that. */
  flush(closing = true) { if (!this.off && this.unsaved !== null && this.trusted <= 0) { clearTimeout(this.timer); this.timer = undefined; void this.write(closing) } }
  /** Before the game is loaded anew: waits a moment until everything is written. */
  async settle(most = 4000) {
    this.flush(false)
    if (this.busy) await Promise.race([this.busy, new Promise((r) => setTimeout(r, most))])
  }
  stop() { this.flush(); clearTimeout(this.timer); this.timer = undefined; this.nth++; this.dead = true }
  private dead = false

  runStart() { this.runAt = Date.now() }
  /** broken: the game did not end it, it fell over. The answer is that of broke(). */
  runEnd(broken = false): boolean {
    const back = broken && this.trusted > 0 && this.broke()
    this.runAt = null
    if (!back && !this.off && this.unsaved !== null) { clearTimeout(this.timer); this.timer = undefined; this.later() }
    return back
  }
  /** Milliseconds until a run that goes on from a save is believed to work. Before that nothing is written, or a crash could spoil what is saved. */
  private get trusted() { return this.gave && this.runAt !== null ? this.runAt + BLAMED_MS - Date.now() : 0 }

  /**
   * The game broke while it was built, or right after a run began. True when it had a save and has not yet been tried without:
   * then it is loaded once more, and in that visit nothing is written, so the save stays as it was.
   */
  broke(): boolean {
    if (!this.gave || this.off) return false
    this.broke_ = this.who
    this.off = true; this.newest = null
    clearTimeout(this.timer); this.timer = undefined
    return true
  }
  /** The game that is loaded now goes without the save. */
  get without() { return this.broke_ === this.who }

  /** Deletes everything this game has kept for this player. Throws when the server did not hear it. */
  async startOver() {
    const was = this.off
    this.off = true
    clearTimeout(this.timer); this.timer = undefined
    try {
      await this.busy
      if (this.wallet) { await this.net.drop(this.w.game); this.guests.remove(this.w.game) } else this.guests.write(this.w.game, { text: '', rev: Math.max(this.rev + 1, Date.now()) })
    } catch (e) { this.off = was; throw e }
    this.newest = this.unsure = null; this.text = ''; this.broke_ = null; this.halted = null
    this.tell()
  }

  // ---- Writing ----

  private later() {
    if (this.timer !== undefined || this.busy) return
    this.timer = setTimeout(() => { this.timer = undefined; void this.write() }, Math.max(0, this.trusted, this.wroteAt + SAVE_EVERY_MS - Date.now()))
  }
  private write(closing = false): Promise<void> {
    const nth = this.nth, now = () => nth === this.nth
    // One after the other: the second one needs the number of the first.
    this.busy ??= this.put(now, closing).finally(() => { this.busy = null; if (!this.dead && !this.off && this.unsaved !== null) this.later() })
    return this.busy
  }
  private async put(now: () => boolean, closing: boolean) {
    this.wroteAt = Date.now()
    if (!this.wallet) return this.keepHere()
    for (let tries = 0; now() && !this.off && this.unsaved !== null && tries < 3; tries++) {
      const again = this.unsure !== null, text = this.unsure ?? this.newest!
      try {
        const { rev } = await this.net.put(this.w.game, { sessionId: this.id, rev: this.rev, text }, closing)
        if (!now()) return
        this.rev = rev; this.text = text; this.unsure = null
        if (this.newest === text) this.newest = null
        // It has moved to the wallet.
        if (this.guests.read(this.w.game)?.text === text) this.guests.remove(this.w.game)
        this.tell()
        // Only what was sent twice to be sure is followed by the newest at once.
        if (!again) return
      } catch (e) {
        if (!now()) return
        const { status, code } = e instanceof ApiFailure ? e : { status: 0, code: '' }
        // The session was too old. The next try has a new one.
        if (status === 404 && code === 'no_session' && tries === 0) { try { this.renewed(await this.w.renew()); continue } catch { return } }
        if (code === 'stale_save') return this.halt(ELSEWHERE)
        if (code === 'saves_full') return this.halt(errorText(e))
        // Nobody knows whether it arrived. It goes first the next time.
        if (status === 0 || status >= 500) { this.unsure = text; if (this.newest === text) this.newest = null; return }
        if (status === 429) return
        // Signed out by now, or something this server never takes.
        this.off = true
        return
      }
    }
  }
  private keepHere() {
    const text = this.newest
    if (text === null) return
    if ((this.guests.read(this.w.game)?.rev ?? 0) > this.rev) return this.halt(ELSEWHERE)
    this.rev = Math.max(this.rev + 1, Date.now()); this.text = text; this.newest = null
    this.guests.write(this.w.game, { text, rev: this.rev })
  }
}
