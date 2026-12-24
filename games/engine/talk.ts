import type { Input } from './input'
import type { RoomFromGame } from '../../src/lib/rooms'

// The chat of a lobby belongs to the page around the game: it lies over the picture, and nothing of it ever comes in here.
// The game only does three things for it: Enter opens it, no key and no mouse plays while somebody writes, and afterwards
// the mouse is caught again where it was.

/** The first of these that no action needs. Cards are played with Enter, and there the chat takes another key. */
const KEYS = [['Enter', 'Enter'], ['KeyT', 'T'], ['KeyY', 'Y']] as const

export class Talk {
  /** People can write to each other here. */
  private can = false
  /** The page has the keyboard. */
  private on = false
  /** Letting go of the mouse is reported a moment later, and by then it must not look like Escape. */
  private quiet = 0
  private told = ''

  /** back: catch the mouse again, if this moment of the match wants it. */
  constructor(private input: Input, private say: (m: RoomFromGame) => void, private back: () => void) {
    // Before everything else that listens, so that the press plays nothing.
    addEventListener('keydown', (e) => {
      if (!this.can || e.ctrlKey || e.altKey || e.metaKey) return
      const key = this.key()
      if (e.code !== key[0] && !(key[0] === 'Enter' && e.code === 'NumpadEnter')) return
      // A button that has the focus is pressed with Enter.
      if ((e.target as Element | null)?.closest?.('button, a, input, select, textarea')) return
      e.preventDefault(); e.stopImmediatePropagation()
      if (e.repeat || this.on) return
      // Only a mouse that is let go from in here can be caught again without a click.
      this.quiet = performance.now() + 1000
      input.unlock()
      say({ t: 'chat', open: true, key: key[1] })
    }, true)
    // Without a caught mouse, moving it would still turn the view.
    for (const t of ['mousemove', 'wheel']) addEventListener(t, (e) => { if (this.on) e.stopImmediatePropagation() }, { capture: true, passive: true })
  }
  private key() { return KEYS.find(([code]) => !this.input.needs(code)) ?? KEYS[0] }
  /** The mouse was let go for the chat, not for the menu. */
  get busy() { return this.on || performance.now() < this.quiet }

  /** What the page says. */
  hear(m: { can: boolean; on: boolean }) {
    const was = this.on
    this.can = m.can; this.on = m.on
    // The page writes the key beside its button.
    const key = this.key()[1]
    if (m.can && key !== this.told) { this.told = key; this.say({ t: 'chat', open: false, key }) }
    if (m.on && !was) { this.quiet = performance.now() + 1000; this.input.unlock() }
    if (!m.on && was) { this.quiet = 0; this.back() }
  }
}
