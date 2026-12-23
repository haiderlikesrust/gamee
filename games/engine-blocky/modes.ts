import type { Ctx } from '../engine-next/types'
import { attach } from './part'

// A second way to play. The menu card of the engine has one Play button, a game
// with a calm mode wants another one below it.

interface Menu { root: HTMLElement; screen: string | null; draw(): void; click(a: string, id?: string, real?: boolean): void }
export interface TitleButtonOptions { /** Text on the button. */ label: string; /** Screens it is on. Default the title and the screen after a run. */ on?: readonly ('title' | 'over')[] }

export class TitleButton {
  /** True while the run was started with this button. Read it in startRun and in update. */
  on = false
  private readonly undo: () => void
  constructor(ctx: Ctx, o: TitleButtonOptions) {
    const menu = ctx.hud as unknown as Menu, { draw, click } = menu, id = `mode:${o.label}`, screens: readonly string[] = o.on ?? ['title', 'over']
    if (typeof draw !== 'function' || typeof click !== 'function') throw new Error('games/engine-next/hud.ts changed: titleButton needs draw and click')
    const put = () => {
      const go = menu.root.querySelector<HTMLElement>('.cg-screen .go[data-a="play"]')
      if (!go || !menu.screen || !screens.includes(menu.screen)) return
      const b = document.createElement('button')
      b.type = 'button'; b.className = 'cg-mode'; b.dataset.a = 'play'; b.dataset.id = id; b.textContent = o.label; go.after(b)
    }
    menu.draw = () => { draw.call(menu); put() }
    menu.click = (a, x, real) => { if (a === 'play') this.on = x === id; click.call(menu, a, x, real) }
    this.undo = () => { menu.draw = draw; menu.click = click }
    put()
  }
  dispose() { this.undo() }
}
/**
 * Another way to play, as a button under Play. Make it in setup:
 *   calm = titleButton(ctx, { label: 'Build in peace' })
 * and ask calm.on in startRun. A run without points is not ranked.
 */
export const titleButton = (ctx: Ctx, o: TitleButtonOptions): TitleButton => attach(ctx, new TitleButton(ctx, o))
