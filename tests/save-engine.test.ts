import { describe, expect, test } from 'vitest'
import { parseGameMessage } from '../src/lib/bridge'
import { SAVE_BYTES, saveProblem } from '../src/lib/saves'
import { goOnButtons, Saves } from '../games/engine/save'

// ctx.save: what comes out of any text somebody puts into his own save, and what counts in which run.

const open = (given: string | null | undefined, d: { start?: object; keep?: object } = { start: { level: 1, unlocked: {} }, keep: { hint: false, best: 0 } }) => {
  const sent: string[] = [], told: string[] = []
  const s = new Saves(given, (t) => sent.push(t), (e) => told.push((e as Error).message))
  const save = s.open(d) as { start: Record<string, any>; keep: Record<string, any> }
  s.close()
  return { s, save, sent, told }
}
const T = (start: object, keep: object = {}) => JSON.stringify({ start, keep })

describe('reading', () => {
  test('no save, or one that cannot be read, is the defaults', () => {
    for (const bad of [null, undefined, '', 'x', '[]', 'null', '7', '"a"', '{"start":[],"keep":{}}', `{"start":{"level":${'['.repeat(20_000)}`, T({ level: 5 }) + 'x']) expect(open(bad).save).toEqual({ start: { level: 1, unlocked: {} }, keep: { hint: false, best: 0 } })
  })
  test('a missing key gets its default, one of the wrong kind too, and one nobody knows is carried along', () => {
    const { save, s, sent } = open(T({ level: '9', unlocked: { sword: true }, dragon: 3 }, { hint: 1, old: [1] }))
    expect(save.start).toEqual({ level: 1, unlocked: { sword: true }, dragon: 3 })
    expect(save.keep).toEqual({ hint: false, best: 0, old: [1] })
    save.keep.best = 4
    s.flush()
    expect(JSON.parse(sent[0]!)).toEqual({ start: { level: 1, unlocked: { sword: true }, dragon: 3 }, keep: { hint: false, best: 4, old: [1] } })
  })
  test('a list is no object, null is nothing, and deeper kinds are looked at as well', () => {
    const d = { start: { a: { b: { c: 1 } }, list: [0] } }
    expect(open('{"start":{"a":{"b":[]},"list":{"0":1}},"keep":{}}', d).save.start).toEqual({ a: { b: { c: 1 } }, list: [0] })
    expect(open('{"start":{"a":{"b":{"c":null}},"list":null},"keep":{}}', d).save.start).toEqual({ a: { b: { c: 1 } }, list: [0] })
    expect(open('{"start":{"a":{"b":{"c":7}},"list":[3,4]},"keep":{}}', d).save.start).toEqual({ a: { b: { c: 7 } }, list: [3, 4] })
  })
  test('__proto__ changes nobody', () => {
    const { save } = open('{"start":{"__proto__":{"level":99,"evil":1},"unlocked":{"__proto__":{"all":true},"constructor":{"x":1}}},"keep":{"__proto__":{"evil":2}}}')
    expect(save.start.level).toBe(1)
    expect((save.start as any).evil).toBeUndefined()
    expect(save.start.unlocked.all).toBeUndefined()
    expect(Object.keys(save.start.unlocked)).toEqual([])
    expect(({} as any).evil).toBeUndefined()
  })
  test('what is nested without an end is cut, and breaks nothing', () => {
    let deep = '1'
    for (let i = 0; i < 900; i++) deep = `{"a":${deep}}`
    const { save, s } = open(`{"start":{"unlocked":${deep}},"keep":{}}`)
    expect(save.start.unlocked.a.a.a).toBeTruthy()
    expect(() => s.flush()).not.toThrow()
  })
  test('a call the game got wrong says what is wrong', () => {
    const wrong = (d: unknown) => { try { new Saves(null, () => {}, () => {}).open(d as never); return '' } catch (e) { return (e as Error).message } }
    expect(wrong({ level: 1 })).toContain('not "level"')
    expect(wrong({ keep: 3 })).toContain('start')
    expect(wrong({ keep: { a: null } })).toContain('keep.a is null')
    expect(wrong({ keep: { a: () => 1 } })).toContain('keep.a')
    expect(wrong({ keep: { when: new Date() } })).toContain('class')
    expect(wrong({ start: { n: NaN } })).toContain('start.n')
    const s = new Saves(null, () => {}, () => {})
    s.open({ keep: {} })
    expect(() => s.open({ keep: {} })).toThrow('already')
    const late = new Saves(null, () => {}, () => {})
    late.close()
    expect(() => late.open({})).toThrow('setup')
  })
})

describe('runs', () => {
  test('a run from the start has the defaults, and what was reached waits', () => {
    const { s, save, sent } = open(T({ level: 7, unlocked: { sword: true } }, { best: 3 })), start = save.start
    expect(s.further).toBe(true)
    s.begin(false)
    expect(s.carried).toBe(false)
    expect(save.start).toEqual({ level: 1, unlocked: {} })
    // The game may hold on to the object.
    expect(save.start).toBe(start)
    expect(save.keep.best).toBe(3)
    // Nothing is lost while the defaults are in there.
    s.flush()
    expect(sent).toEqual([])
    save.start.level = 3
    s.flush()
    expect(sent).toEqual([])
    save.start.level = 9; save.start.unlocked.bow = true
    s.flush()
    expect(JSON.parse(sent[0]!).start).toEqual({ level: 9, unlocked: { sword: true, bow: true } })
    s.begin(true)
    expect([s.carried, save.start]).toEqual([true, { level: 9, unlocked: { sword: true, bow: true } }])
    // And again from the start: also after a run that went on.
    s.begin(false)
    expect([s.carried, save.start]).toEqual([false, { level: 1, unlocked: {} }])
  })
  test('going on may also lose something, and that stays', () => {
    const { s, save, sent } = open(T({ level: 7, gold: 50 }), { start: { level: 1, gold: 0 } })
    s.begin(true)
    save.start.gold = 5
    s.flush()
    expect(JSON.parse(sent[0]!).start).toEqual({ level: 7, gold: 5 })
  })
  test('with nothing above the defaults there is nothing to go on from', () => {
    for (const given of [null, T({ level: 1 }), T({ level: 0 }), T({ stranger: 5 }), T({}, { best: 900, hint: true })]) {
      const { s } = open(given)
      expect(s.further).toBe(false)
      s.begin(true)
      expect(s.carried).toBe(false)
    }
    // A game without ctx.save.
    const bare = new Saves(T({ level: 9 }), () => { throw new Error('sent') }, () => {})
    bare.close(); bare.begin(true); bare.flush(); bare.step(60)
    expect([bare.further, bare.carried]).toEqual([false, false])
  })
  test('reaching something in the first visit offers it right after', () => {
    const { s, save, sent } = open(null)
    s.begin(false)
    save.start.level = 4
    expect(s.further).toBe(true)
    s.flush()
    expect(sent).toHaveLength(1)
    s.flush()
    // Only what has changed is sent.
    expect(sent).toHaveLength(1)
  })
  test('where nobody keeps anything the game has its defaults and nothing is sent', () => {
    const { s, save, sent } = open(undefined)
    s.begin(false); save.start.level = 5; save.keep.best = 9
    s.flush(); s.step(100)
    expect(sent).toEqual([])
  })
  test('too much is reported once, and the last state that fits stays', () => {
    const { s, save, sent, told } = open(null)
    save.keep.best = 1
    s.flush()
    save.keep.list = 'x'.repeat(SAVE_BYTES)
    s.flush(); s.flush()
    expect([sent.length, told.length]).toEqual([1, 1])
    expect(told[0]).toContain('32 KB')
    delete save.keep.list
    save.keep.best = 2
    s.flush()
    expect(sent).toHaveLength(2)
  })
  test('a game that breaks its own save does not break the run', () => {
    const { s, save, sent, told } = open(null)
    const loop: any = {}; loop.me = loop
    save.keep.loop = loop
    save.keep.bad = NaN; save.keep.fn = () => 1
    expect(() => s.flush()).not.toThrow()
    ;(save as any).start = null
    expect(() => { s.begin(false); s.flush() }).not.toThrow()
    expect(sent.every((t) => saveProblem(t) === null)).toBe(true)
    expect(told).toEqual([])
  })
  test('a world that takes work to put together is asked for right before', () => {
    const sent: string[] = [], told: unknown[] = []
    let n = 0
    const s = new Saves(null, (t) => sent.push(t), (e) => told.push(e)), save = s.open({ keep: { land: '' } }, () => { if (++n === 3) throw new Error('mine'); save.keep.land = `w${n}` })
    s.flush(); s.flush(); s.flush()
    expect(sent.map((t) => JSON.parse(t).keep.land)).toEqual(['w1', 'w2'])
    expect(told).toHaveLength(1)
  })
  test('it looks now and then, not in every frame', () => {
    const { s, save, sent } = open(null)
    save.keep.best = 1
    for (let i = 0; i < 90; i++) s.step(0.1)
    expect(sent).toHaveLength(0)
    for (let i = 0; i < 11; i++) s.step(0.1)
    expect(sent).toHaveLength(1)
  })
})

describe('buttons', () => {
  const play = '<button type="button" class="go" data-a="play">Play</button>'
  const words = (html: string) => [...html.matchAll(/class="([\w-]+)"[^>]*>([^<]+)</g)].map((m) => `${m[1]}: ${m[2]}`)
  test('nobody without progress sees anything new', () => { expect(goOnButtons(play, { further: false })).toBe(play) })
  test('the title offers both ways and says which one counts', () => {
    const html = goOnButtons(play, { further: true })
    expect(words(html)).toEqual(['go: Continue', 'cg-mode: From the start (ranked)'])
    expect(html).toContain('Only a run from the start counts')
  })
  test('after a run the way that was just played stays the main one', () => {
    expect(words(goOnButtons(play, { further: true, after: 'start' }))).toEqual(['go: From the start (ranked)', 'cg-mode: Continue'])
    expect(words(goOnButtons(play, { further: true, after: 'carried' }))).toEqual(['go: Continue', 'cg-mode: From the start (ranked)'])
  })
  test('with a menu for playing together that one keeps its words', () => {
    const both = '<button class="go" data-a="with">Play with others</button><button class="cg-mode" data-a="play">Play alone</button>'
    expect(words(goOnButtons(both, { further: true })).slice(0, 2)).toEqual(['go: Play with others', 'cg-mode: Play alone'])
    expect(goOnButtons(both, { further: true })).toContain('Continue')
  })
})

test('what a game says about its save is looked at before the page believes it', () => {
  expect(parseGameMessage({ t: 'save', text: T({ level: 2 }) })).toEqual({ t: 'save', text: T({ level: 2 }) })
  for (const text of [undefined, 5, '', 'x', '[]', T({ a: 'x'.repeat(SAVE_BYTES) })]) expect(parseGameMessage({ t: 'save', text })).toBeNull()
  expect(parseGameMessage({ t: 'runStart' })).toEqual({ t: 'runStart' })
  expect(parseGameMessage({ t: 'stuck', more: 1 })).toEqual({ t: 'stuck' })
  expect(parseGameMessage({ t: 'runStart', carried: true })).toEqual({ t: 'runStart', carried: true })
  expect(parseGameMessage({ t: 'runStart', carried: 'yes' })).toEqual({ t: 'runStart' })
})

describe('played again on our side', () => {
  const run = { score: 10, said: 10, apart: null }
  test('a run that goes on never comes out as one that counts, whatever the page said about it', async () => {
    const { cameOut, parseAgain } = await import('../src/lib/server/ai/again')
    const a = parseAgain({ t: 'againEnd', why: 'end', runs: [{ ...run, carried: true }, run, { ...run, carried: 'x' }], ms: 5 })
    expect([0, 1, 2].map((i) => cameOut(a, i))).toEqual(['other', 'same', 'same'])
  })
  test('the save stands on the tape, and one that is none is left out', async () => {
    const { unwrap, wrap } = await import('../src/lib/tape-form')
    const head = { v: 1 as const, seed: 5, t0: 16000, d0: 1.7e12, w: 1280, h: 720, dpr: 1, touch: false, fingers: 0, focus: true, quality: 2, scale: 1 }
    const quotes = JSON.stringify({ start: {}, keep: { t: '"'.repeat(16_000) } })
    for (const save of [T({ level: 3 }), quotes]) expect(unwrap(wrap({ ...head, save }, new Uint8Array())).head.save).toBe(save)
    for (const save of ['x', '[]', 5, null]) expect('save' in unwrap(wrap({ ...head, save } as never, new Uint8Array())).head).toBe(false)
  })
})
