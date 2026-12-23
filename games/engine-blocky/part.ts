import type { Ctx } from '../engine-next/types'

export interface PartLike { step?(dt: number): void; frame?(alpha: number): void; reset?(): void; warm?(on: boolean): void; dispose(): void }
/**
 * Lets the engine run something of ours: step and frame at the right moment, and
 * dispose at the end of the run it was made in. The engine only runs parts it made
 * itself, so one empty set of copies stands in and passes the calls on.
 */
export function attach<T extends PartLike>(ctx: Ctx, mine: T): T {
  const part = ctx.copies((s) => s.ball(0.01), { max: 1 }) as unknown as Required<PartLike>, end = part.dispose.bind(part), own = mine.dispose.bind(mine)
  let gone = false
  part.step = (dt) => mine.step?.(dt); part.frame = (a) => mine.frame?.(a); part.reset = () => mine.reset?.(); part.warm = (on) => mine.warm?.(on)
  part.dispose = () => { if (gone) return; gone = true; own(); end() }
  mine.dispose = () => part.dispose()
  return mine
}
