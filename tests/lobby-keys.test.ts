import { afterEach, beforeEach, expect, test } from 'vitest'
import { Talk } from '../games/engine/talk'
import type { Input } from '../games/engine/input'
import type { RoomFromGame } from '../src/lib/rooms'

// What the game does for the chat of the page around it: one key opens it, and while somebody writes nothing is played.

const put = { addEventListener: globalThis.addEventListener, performance: globalThis.performance }
let page: EventTarget, now = 0
beforeEach(() => {
  page = new EventTarget(); now = 5000
  Object.assign(globalThis, { addEventListener: page.addEventListener.bind(page) })
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => now } })
})
afterEach(() => { Object.assign(globalThis, { addEventListener: put.addEventListener }); Object.defineProperty(globalThis, 'performance', { configurable: true, value: put.performance }) })

function game(needs: string[] = []) {
  const said: RoomFromGame[] = [], played: string[] = []; let freed = 0, caught = 0
  const talk = new Talk({ needs: (code: string) => needs.includes(code), unlock: () => { freed++ } } as unknown as Input, (m) => said.push(m), () => { caught++ })
  // The game listens after it, as in the engine.
  for (const t of ['keydown', 'mousemove', 'wheel']) page.addEventListener(t, (e) => played.push((e as Event & { code?: string }).code ?? t))
  const press = (code: string, more: object = {}) => { const e = Object.assign(new Event('keydown', { cancelable: true }), { code, ...more }); page.dispatchEvent(e); return e }
  return { talk, said, played, press, move: () => page.dispatchEvent(new Event('mousemove')), get freed() { return freed }, get caught() { return caught } }
}

test('no chat here, so Enter is a key of the game like any other', () => {
  const g = game(); g.press('Enter')
  expect(g.played).toEqual(['Enter']); expect(g.said).toEqual([]); expect(g.talk.busy).toBe(false)
})
test('Enter opens it, plays nothing, and lets go of the mouse without looking like Escape', () => {
  const g = game(); g.talk.hear({ can: true, on: false }); expect(g.said).toEqual([{ t: 'chat', open: false, key: 'Enter' }])
  const e = g.press('Enter'); expect(e.defaultPrevented).toBe(true)
  expect(g.said.at(-1)).toEqual({ t: 'chat', open: true, key: 'Enter' }); expect(g.played).toEqual([]); expect(g.freed).toBe(1); expect(g.talk.busy).toBe(true)
  g.press('NumpadEnter'); expect(g.said).toHaveLength(3)
  // The page did not open it: a second later Escape is Escape again.
  now += 1001; expect(g.talk.busy).toBe(false)
})
test('while somebody writes the mouse turns nothing, and afterwards it is caught again, once', () => {
  const g = game(); g.talk.hear({ can: true, on: false }); g.move(); expect(g.played).toEqual(['mousemove'])
  g.talk.hear({ can: true, on: true }); g.move(); page.dispatchEvent(new Event('wheel')); expect(g.played).toEqual(['mousemove'])
  now += 60_000; expect(g.talk.busy).toBe(true); g.press('Enter'); expect(g.said).toHaveLength(1)
  g.talk.hear({ can: true, on: false }); expect(g.talk.busy).toBe(false); expect(g.caught).toBe(1); g.move(); expect(g.played).toEqual(['mousemove', 'mousemove'])
  g.talk.hear({ can: true, on: false }); expect(g.caught).toBe(1)
})
test('a game that plays with Enter keeps it, and the page hears which key it is', () => {
  const g = game(['Enter']); g.talk.hear({ can: true, on: false }); expect(g.said).toEqual([{ t: 'chat', open: false, key: 'T' }])
  g.press('Enter'); expect(g.played).toEqual(['Enter']); g.press('KeyT'); expect(g.said.at(-1)).toEqual({ t: 'chat', open: true, key: 'T' })
  const both = game(['Enter', 'KeyT']); both.talk.hear({ can: true, on: false }); expect(both.said).toEqual([{ t: 'chat', open: false, key: 'Y' }])
})
test('a held key, a shortcut and a button that has the focus open nothing', () => {
  const g = game(); g.talk.hear({ can: true, on: false })
  g.press('Enter', { repeat: true }); g.press('Enter', { ctrlKey: true }); g.press('Enter', { altKey: true }); expect(g.said).toHaveLength(1)
  g.talk.hear({ can: false, on: false }); g.press('Enter'); expect(g.said).toHaveLength(1)
})
