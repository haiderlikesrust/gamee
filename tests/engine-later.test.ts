import { describe, expect, test } from 'vitest'
import { finish, Later, work } from '../games/engine-real/later'

// Work of the realistic look that is done a little at a time, so the menu comes sooner.

const slow = (log: string[], name: string, slices: number) => new Later<string>(function* () { for (let i = 0; i < slices; i++) { log.push(`${name}${i}`); yield } return name })
/** Pictures come at least six milliseconds apart, and work() counts on that. */
const pictures = async (n: number, ms: number) => { for (let i = 0; i < n; i++) { await new Promise((r) => setTimeout(r, 12)); work(ms) } }

describe('work in slices', () => {
  test('somebody who cannot wait gets it at once, and it is made only once', () => {
    const log: string[] = [], a = slow(log, 'a', 3)
    a.step()
    expect(a.done).toBeNull()
    expect(a.now()).toBe('a')
    expect(a.now()).toBe('a')
    expect(log).toEqual(['a0', 'a1', 'a2'])
    expect(Later.of(7).now()).toBe(7)
  })
  test('one piece of work can wait for another without doing it twice', () => {
    const log: string[] = [], a = slow(log, 'a', 2), both = new Later<string>(function* () { const x = yield* a.wait(); log.push('b'); return `${x}b` })
    a.step()
    expect(finish(both.wait())).toBe('ab')
    expect(log).toEqual(['a0', 'a1', 'b'])
  })
  test('the lower rank comes first, and asking twice changes nothing', async () => {
    const log: string[] = [], late = slow(log, 'late', 1), soon = slow(log, 'soon', 1)
    late.ask(2); soon.ask(1); late.ask(2)
    await pictures(4, 50)
    expect([late.done, soon.done]).toEqual(['late', 'soon'])
    expect(log).toEqual(['soon0', 'late0'])
  })
  test('what is needed sooner than planned moves forward', async () => {
    const log: string[] = [], first = slow(log, 'first', 1), plan = slow(log, 'plan', 1)
    first.ask(2); plan.ask(5); plan.ask(1)
    await pictures(4, 50)
    expect(log).toEqual(['plan0', 'first0'])
  })
  test('one picture never does everything', async () => {
    const log: string[] = [], busy = new Later<number>(function* () { for (let i = 0; i < 20; i++) { const t = performance.now(); while (performance.now() - t < 3) { /* as long as a small mesh takes */ } log.push('.'); yield } return 1 })
    busy.ask(1)
    await pictures(1, 6)
    expect(log.length).toBeGreaterThan(0); expect(log.length).toBeLessThan(6)
    busy.now()
  })
})
