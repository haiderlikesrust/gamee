import { describe, expect, test } from 'vitest'
import { alone, build, trace, type TableOptions } from './room-kit'

// Somebody alone in the middle of the night plays the same match against computers, at once. It is a run like any
// other, so it has to come out the same when it is played again.

/** A table remembers a build by the text of its change, so the params have to stand in it. */
const params = (p: Record<string, unknown>) => new Function('m', `return { ...m, params: { ...m.params, ...${JSON.stringify(p)} } }`) as NonNullable<TableOptions['manifest']>

describe('alone against computers', () => {
  test.each([[1, 'last one standing'], [2, 'for points']])('param aloneMatch %i, %s: it starts at once, says that these are computers, ends, and is the same when it is played again', async (aloneMatch) => {
    const built = await build('fps', { manifest: params({ aloneMatch, matchMinutes: 1.5 }) }), runs: string[] = []
    for (let n = 0; n < 2; n++) {
      const g = await alone(built, { seed: 3, bot: true }), c = g.ctx as any
      await g.run(1500)
      expect(c.run.active).toBe(true); expect(c.room.together).toBe(false)
      expect(c.room.seats).toHaveLength(8); expect(c.room.seats.filter((s: any) => !s.me).every((s: any) => s.bot && /computer/i.test(s.name))).toBe(true)
      expect(g.page.text()).toMatch(/7 computers/)
      const all: string[] = []
      for (let i = 0; i < 60 && c.run.active; i++) { await g.run(2000); all.push(trace(c)) }
      expect(c.run.active, 'the match had no end').toBe(false); expect(g.errors).toEqual([])
      runs.push(all.join('\n') + c.run.score); g.page.close()
    }
    expect(runs[1]).toBe(runs[0])
  }, 240_000)
})
