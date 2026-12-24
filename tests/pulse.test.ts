import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, expect, test } from 'vitest'
import { stepBack } from '../src/lib/server/ai/pulse'

// The browser stands behind the worker, so that prizes and leases stay on time. What Pulse says about games is in
// between-slow.test.ts and builder-playtest.test.ts.

const proc = mkdtempSync(path.join(tmpdir(), 'ploot-proc-'))
afterAll(() => rmSync(proc, { recursive: true, force: true }))
/** A process as Linux shows it: its number, its name, the one that started it and its threads. */
function process_(pid: number, name: string, parent: number, threads: number[]) {
  for (const t of threads) mkdirSync(path.join(proc, String(pid), 'task', String(t)), { recursive: true })
  writeFileSync(path.join(proc, String(pid), 'stat'), `${pid} (${name}) S ${parent} 7 7 0 -1 4194560 1 0`)
}

test('on Linux every thread of the browser and of what it has started steps back, and nobody else', () => {
  process_(1, 'tini', 0, [1]); process_(7, 'node', 1, [7, 8]); process_(20, 'chrome', 7, [20, 21]); process_(30, 'chrome (zygote) S 7', 20, [30]); process_(41, 'chrome', 30, [41, 42]); process_(50, 'node', 7, [50])
  writeFileSync(path.join(proc, 'uptime'), '1')
  const set: [number, number][] = []
  expect(stepBack(20, [], { platform: 'linux', proc, set: (id, p) => { if (id === 42) throw new Error('ESRCH'); set.push([id, p]) } })).toBe(4)
  expect(set.sort((a, b) => a[0] - b[0])).toEqual([[20, 10], [21, 10], [30, 10], [41, 10]])
})

test('elsewhere it is told by process, and a machine that does not allow it changes nothing', () => {
  const set: number[] = []
  expect(stepBack(0, [5, 6], { platform: 'win32', proc: '/nowhere', set: (id) => set.push(id) })).toBe(2)
  expect(set).toEqual([5, 6])
  expect(stepBack(5, [], { platform: 'linux', proc: path.join(proc, 'nowhere'), set: () => {} })).toBe(0)
})
