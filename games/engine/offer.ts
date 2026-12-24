import type { SpotInfo } from '../../src/lib/types'
import { askSpot } from './coin'
import { ICON, svg } from './hud2'
import type { Ctx } from './types'

// "Open a pack" or "Not now": the card the engine shows when a game or a rule
// offers a card pack. The game goes on behind it, and only a real press of the
// player opens the sheet of the page.

/** Milliseconds between two offers, and how many a run may have. */
const GAP = 60_000, PER_RUN = 5
/** Seconds the card stays. Somebody who is busy does not have to say no. */
const STAYS = 14
/** Seconds an offer waits for a quiet moment before it is forgotten. */
const WAITS = 120
/** A press this soon was meant for the game. */
const TOO_SOON = 0.6
const YES = ['KeyO', 'KeyP', 'KeyU', 'KeyB', 'KeyI'], NO = ['KeyN', 'KeyX', 'KeyL', 'KeyK', 'Backspace']
const SHORT: Record<string, string> = { Backspace: 'Backspace' }

export class Offers {
  private el = document.createElement('div')
  private spot: SpotInfo | null = null
  private left = 0; private age = 0; private last = -Infinity; private count = 0
  private keys = ['', '']; private top = 0
  /** Set by the engine: false while the game is in the middle of something. An offer waits until then. */
  calm: () => boolean = () => true
  private later: { id?: string; for: number } | null = null

  constructor(private ctx: Ctx, private root: HTMLElement) {
    this.el.className = 'cg-offer'; this.el.hidden = true; this.el.setAttribute('role', 'region')
    root.appendChild(this.el)
    this.el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (b) this.answer(b.dataset.a === 'yes', e.isTrusted) })
    addEventListener('keydown', (e) => {
      if (!this.spot || !e.isTrusted || e.repeat || e.metaKey || e.ctrlKey || !this.keys.includes(e.code)) return
      e.stopImmediatePropagation(); this.answer(e.code === this.keys[0], true)
    }, true)
    ctx.coin.on('change', () => { if (this.spot && !ctx.coin.spots.some((s) => s.id === this.spot!.id)) this.hide() })
  }

  /** Shows the card. False when there is no such place, or when it is too soon for another one. */
  offer = (id?: string): boolean => {
    const { coin, input, audio } = this.ctx, now = performance.now()
    const spot = id === undefined ? coin.spots.find((s) => s.place === 'moment') ?? coin.spots[0] : coin.spots.find((s) => s.id === id)
    if (!spot || this.spot || now - this.last < GAP || this.count >= PER_RUN) return false
    if (!this.calm()) { this.later = { id, for: WAITS }; return true }
    this.later = null; this.spot = spot; this.last = now; this.count++; this.left = STAYS; this.age = 0
    const touch = input.touch
    this.keys = [input.freeKey(YES), input.freeKey(NO)]
    const key = (i: number) => { const code = this.keys[i]!; const k = document.createElement('kbd'); k.textContent = SHORT[code] ?? code.slice(3); return touch ? [] : [k] }
    const button = (a: string, text: string, i: number) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.a = a; b.tabIndex = -1; b.append(text, ...key(i)); return b }
    const icon = document.createElement('i'); icon.innerHTML = svg(ICON.card, 30)
    const words = document.createElement('div'), title = document.createElement('b'), line = document.createElement('small')
    title.textContent = spot.title; line.textContent = spot.line || 'Open a pack of collectible cards.'; words.append(title, line)
    this.el.replaceChildren(icon, words, button('yes', 'Open a pack', 0), button('no', 'Not now', 1))
    this.el.setAttribute('aria-label', spot.title); this.el.hidden = false
    this.place(); audio.play('pickup', { volume: 0.5 })
    return true
  }
  private answer(yes: boolean, real: boolean) {
    const s = this.spot
    if (!s || this.age < TOO_SOON) return
    // Code can press a button too, but only a person may ask for a pack.
    if (yes && !real) return
    this.hide()
    if (yes && !this.ctx.bot.active) askSpot(this.ctx.coin, s.id)
  }
  private hide() { this.spot = null; this.el.hidden = true; this.root.style.removeProperty('--off') }
  /** Below whatever the game shows at the top. On phones the short messages move below the card. */
  private place() {
    const above = this.root.querySelector('.cg-tc')?.getBoundingClientRect().bottom ?? 0
    let top = Math.round(Math.max(52, above + 12))
    // An offer that waited for the end of the run must not cover the heading of the end screen. It moves up when there is room.
    const open = this.root.querySelector('.cg-screen.on.mid .cg-card')?.getBoundingClientRect()
    if (open) { const free = Math.floor(open.top) - 8 - this.el.offsetHeight; if (free >= 8) top = Math.min(top, free) }
    if (top !== this.top) { this.top = top; this.el.style.top = `${top}px` }
    this.root.style.setProperty('--off', `${top + this.el.offsetHeight + 8}px`)
  }

  frame(dt: number) {
    if (this.later) { if ((this.later.for -= dt) <= 0) this.later = null; else if (this.calm()) this.offer(this.later.id) }
    if (!this.spot) return
    // A fight that starts now comes first. The card is there again after it, and this time did not count.
    if (!this.calm()) { this.later = { id: this.spot.id, for: WAITS }; this.last = -Infinity; this.count--; this.hide(); return }
    this.age += dt; if ((this.left -= dt) <= 0) this.hide(); else this.place()
  }
  /** A new run starts. The minute between two offers goes on. */
  reset() { this.count = 0; this.later = null; this.hide() }
}
