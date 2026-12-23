import type { Ctx } from '../engine/types'
import { attach } from './part'

// A second way to play, under the Play button. The engine draws and counts the
// buttons (hud.modes, run.mode); this is the short way to one of them.

export interface TitleButtonOptions { /** Text on the button. */ label: string; /** Nothing counts in it: no points, no rules of the creator, no time limit, and no item is used up. */ casual?: boolean; /** Screens it is on. Default the title and the screen after a run. */ on?: readonly ('title' | 'over')[] }

export class TitleButton {
  readonly id: string
  constructor(private ctx: Ctx, o: TitleButtonOptions) { this.id = `mode:${o.label}`; ctx.hud.modes = [...ctx.hud.modes, { id: this.id, label: o.label, on: o.on, casual: o.casual }] }
  /** True while the run was started with this button. Read it in startRun and in update. */
  get on() { return this.ctx.hud.mode === this.id }
  dispose() { this.ctx.hud.modes = this.ctx.hud.modes.filter((m) => m.id !== this.id) }
}
/**
 * Another way to play, as a button under Play. Make it in setup:
 *   calm = titleButton(ctx, { label: 'Build in peace', casual: true })
 * and ask calm.on in startRun. A run without points is not ranked.
 */
export const titleButton = (ctx: Ctx, o: TitleButtonOptions): TitleButton => attach(ctx, new TitleButton(ctx, o))
