import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, test } from 'vitest'
import { sandbox } from './builder-helpers'
import { blankEconomy } from '@/lib/rules'
import { draftSchema, economySchema, MILESTONES, settingsSchema } from '@/lib/types'
import * as K from '@/lib/director'
import type { Action, Build, Card, Snapshot, Step } from '@/lib/director'

sandbox()
const D = await import('@/lib/server/db')
const L = await import('@/lib/server/ledger')
const J = await import('@/lib/server/ai/jobs')
const S = await import('@/lib/server/ai/scheduler')
const V = await import('@/lib/server/ai/versions')
const O = await import('./old-scheduler')

const TARGET = 100_000_000, HOUR = 3_600_000, DAY = 24 * HOUR
const steps: Step[] = MILESTONES.filter((m) => m.id !== 'upkeep').map((m) => ({ id: m.id, name: m.name, cost: L.milestoneCost(TARGET, m.id), ...(m.id === 'playable' && { starter: true as const }) }))
const limits = { minJob: J.MIN_JOB_USD, fix: J.FIX_BUDGET, tries: J.MAX_ATTEMPTS, retry: [0, 2 * 60_000, 10 * 60_000] }
/** What types.ts looked like before the key was in. */
const was = settingsSchema.omit({ build: true }), wasDraft = draftSchema.extend({ settings: was.prefault({}) })
const rnd = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
let made = 0
const on = (more: object = {}) => ({ steps, newId: () => `n${++made}`, ...more })
const ok = (r: K.Acted) => { if ('problem' in r) throw new Error(r.text); return r.build }
const order = (b?: Build) => K.fullPlan(b, steps).map((c) => (K.isOwn(c.id) ? c.text! : c.id) + (c.skip ? ' (out)' : ''))

describe('games from before', () => {
  const saved = [
    {}, { dials: { enemySpeed: 1.4 }, minutes: 5 }, { news: 'New boss on Friday', wishes: { core: 'Slow bullets', world: 'Snow' }, never: 'No clowns' },
    { together: { way: 'versus', as: 'last', most: 8 } }, { together: { way: 'both' }, look: { time: 'night', weather: 'rain' } }, { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' },
  ]
  test('their settings come out exactly as before, and nothing new is in them', () => {
    for (const s of saved) {
      expect(JSON.stringify(settingsSchema.parse(s))).toBe(JSON.stringify(was.parse(s)))
      expect(settingsSchema.parse(s)).not.toHaveProperty('build')
    }
  })
  test('so do a draft and an economy', () => {
    const draft = { name: 'Frost Line', symbol: 'FROST', description: 'Hold the line.', logo: '/uploads/x.webp', links: {}, prompt: 'A wave shooter in a frozen harbour.', builder: 'claude', economy: blankEconomy(), settings: saved[1] }
    const [a, b] = [wasDraft.safeParse(draft), draftSchema.safeParse(draft)]
    expect(a.success).toBe(true)
    expect(JSON.stringify(b.data)).toBe(JSON.stringify(a.data))
    expect(economySchema.parse(blankEconomy())).toEqual(economySchema.parse(JSON.parse(JSON.stringify(blankEconomy()))))
  })
  test('a site that does not know the key yet reads settings with it, and only leaves it out', () => {
    const s = { ...saved[2], build: ok(K.act(undefined, { do: 'pause' }, on())) }
    expect(was.parse(s)).toEqual(settingsSchema.parse(saved[2]))
    // A launch cannot bring a plan along: every card goes through act() on the server.
    const { settings } = draftSchema.shape
    expect(settings.parse(s)).toEqual(settingsSchema.parse(saved[2]))
  })
})

describe('against the real scheduler and its real books', () => {
  const tally: Record<string, number> = {}
  test('700 games in every state start the same step with the same money', () => {
    const r = rnd(7)
    for (let i = 0; i < 700; i++) {
      const id = `g${i}`, now = Date.now()
      D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, version_n, created_at, launched_at) VALUES(?,?,'live','p','fps','claude','n','S','d','/x',?,'c','t',?,1,1,1)`, id, id, JSON.stringify(blankEconomy()), TARGET)
      let n = 1
      const version = (job: string | null, status: string) => D.run('INSERT INTO versions(game_id, n, job_id, status, notes, created_at) VALUES(?,?,?,?,?,1)', id, n, job, status, '')
      version(null, 'archived')
      let live = 1
      const job = (m: string, status: string, error: string | null, ago: number, spent = 0) => {
        const j = `${id}-${m}-${Math.floor(r() * 1e9)}`
        D.run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, spent_usd, error, created_at, finished_at) VALUES(?,?,'milestone',?,?,0,?,?,?,?)`, j, id, m, status, spent, error, now - ago, now - ago)
        return j
      }
      const reached = Math.floor(r() * 7)
      for (const [k, s] of steps.entries()) {
        if (k > reached) break
        const what = k < reached ? (r() < 0.75 ? 'built' : r() < 0.5 ? 'failed' : 'lost twice') : ['new', 'tried', 'lost', 'stopped'][Math.floor(r() * 4)]!
        if (what === 'built') { n++; version(job(s.id, 'passed', null, DAY), 'archived'); live = n }
        if (what === 'failed') for (let t = 0; t < 3; t++) job(s.id, 'failed', 'x', DAY)
        if (what === 'lost twice') for (let t = 0; t < 2; t++) { n++; version(job(s.id, 'passed', null, DAY), 'rolled_back') }
        if (what === 'tried') for (let t = 0; t < 1 + Math.floor(r() * 2); t++) job(s.id, 'failed', 'x', r() < 0.5 ? 60_000 : DAY)
        if (what === 'lost') { n++; version(job(s.id, 'passed', null, DAY), 'rolled_back') }
        if (what === 'stopped') {
          const j = job(s.id, 'failed', J.MOVED, DAY, Math.floor(r() * s.cost))
          mkdirSync(V.jobDir(id, j), { recursive: true }); writeFileSync(path.join(V.jobDir(id, j), 'main.js'), '')
          D.kvSet(J.baseKey(j), live)
        }
      }
      D.run('UPDATE games SET version_n = ? WHERE id = ?', live, id)
      const earned = Math.floor(r() * (r() < 0.5 ? 12e6 : 110e6))
      if (earned) L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: earned, ref: `f${i}` })
      const spent = Math.floor(r() * earned)
      if (spent) L.post({ gameId: id, account: 'ops', kind: 'ai_cost', usd: -spent, ref: `s${i}` } as never)

      const row = D.get<import('@/lib/server/db').GameRow>('SELECT * FROM games WHERE id = ?', id)!, facts = J.factsOf(row)
      const real = O.oldNextMilestone(row), mine = K.nextCard({ build: undefined, steps, facts, money: L.budget(id), limits, now })
      expect([i, mine?.go ? { id: mine.id, budget: mine.budget, tries: mine.tries } : null]).toEqual([i, real ? { id: real.milestone.id, budget: real.budget, tries: real.tries } : null])
      // And so says the scheduler of the site.
      expect([i, S.nextMilestone(row)]).toEqual([i, real]); expect([i, J.openRepair(row)]).toEqual([i, O.oldOpenRepair(row)])
      const plan = K.fullPlan(undefined, steps)
      for (const s of steps) {
        const old = O.oldStepPrice(row, s.id as 'core'), { budget, needs, missing } = old
        expect(J.stepPrice(row, s.id as 'core')).toEqual(old); expect(J.stepPrice(row, 'upkeep')).toEqual(O.oldStepPrice(row, 'upkeep'))
        expect(K.priceOf(s.id, plan, steps, L.budget(id), facts(s.id), limits)).toEqual({ budget, needs, missing })
      }
      const word = !mine ? 'all done' : mine.go ? (facts(mine.id).repair ? 'starts a repair' : 'starts') : `waits: ${mine.why}`
      tally[word] = (tally[word] ?? 0) + 1
    }
    console.log('SCHEDULER', JSON.stringify(tally))
    expect(Object.keys(tally).length).toBeGreaterThanOrEqual(5)
  })
})

describe('the plan', () => {
  test('nobody touched it: the steps of today, and nothing is saved', () => {
    expect(order()).toEqual(['playable', 'core', 'world', 'economy', 'depth', 'polish'])
    const b = ok(K.act(ok(K.act(undefined, { do: 'next', id: 'world' }, on())), { do: 'next', id: 'core' }, on()))
    expect(b).toEqual({})
  })
  test('with $5 earned an own card starts, and the big step waits behind it', () => {
    const facts = (id: string) => ({ ...K.NEW_CARD, built: id === 'playable' }), money = { earned: 5_000_000, available: 4_700_000 }
    const ask = (build?: Build) => K.nextCard({ build, steps, facts, money, limits, now: 1 })
    expect(ask()).toEqual({ id: 'core', go: false, why: 'money', missing: 5_000_000 })
    const b = ok(K.act(undefined, { do: 'add', text: 'A second level in the desert', next: true }, on()))
    expect(ask(b)).toMatchObject({ go: true, budget: 1_500_000 })
    // Or the big step is made smaller, and then it starts today.
    expect(ask(ok(K.act(undefined, { do: 'change', id: 'core', most: 3_000_000 }, on())))).toMatchObject({ id: 'core', go: true, budget: 3_000_000 })
  })
  test('own ideas come in the order they were said, before the big steps', () => {
    let b: Build | undefined
    for (const text of ['one', 'two', 'three']) b = ok(K.act(b, { do: 'add', text }, on()))
    expect(order(b)).toEqual(['playable', 'one', 'two', 'three', 'core', 'world', 'economy', 'depth', 'polish'])
    expect(order(ok(K.act(b, { do: 'add', text: 'now', next: true }, on())))[1]).toBe('now')
  })
  test('split keeps the sum, and too little is said and not raised in silence', () => {
    const b = ok(K.act(undefined, { do: 'split', id: 'world', text: 'Only the sky and the light', most: 5_000_000 }, on()))
    expect(K.fullPlan(b, steps).reduce((n, c) => n + K.mostOf(c, steps), 0)).toBe(90_000_000)
    expect(order(b)).toEqual(['playable', 'core', 'world', 'Only the sky and the light', 'economy', 'depth', 'polish'])
    expect(K.act(undefined, { do: 'split', id: 'world', text: 'x', most: 19_800_000 }, on())).toMatchObject({ problem: 'too_much' })
    expect(K.act(undefined, { do: 'add', text: 'x', care: 'careful', most: 1_000_000 }, on())).toMatchObject({ problem: 'too_small' })
  })
  test('a part that is too small for careful work is done as usual, and its words can still change', () => {
    const b = ok(K.act({ care: 'careful', cards: [{ id: 'c-dog123', text: 'A dog that barks', most: 2_500_000 }] } as Build, { do: 'split', id: 'c-dog123', text: 'It barks', most: 1_000_000 }, on()))
    const [dog, bark] = b.cards!.filter((c) => c.id.startsWith('c-'))
    expect([dog!.most, bark!.most]).toEqual([1_500_000, 1_000_000])
    expect([dog!, bark!].map((c) => K.careOf(c, steps, b))).toEqual(['normal', 'normal'])
    expect(K.careOf({ id: 'core' }, steps, b)).toBe('careful')
    expect(ok(K.act(b, { do: 'change', id: 'c-dog123', text: 'A wolf that barks' }, on())).cards!.find((c) => c.id === 'c-dog123')).toMatchObject({ text: 'A wolf that barks', most: 1_500_000 })
    expect(K.act(b, { do: 'change', id: 'c-dog123', most: 1_000_000 }, on())).toMatchObject({ problem: 'too_small' })
  })
  test('what is being built or is in the game stays where it is', () => {
    expect(K.act(undefined, { do: 'skip', id: 'core' }, on({ busy: new Set(['core']) }))).toMatchObject({ problem: 'busy' })
    expect(K.act(undefined, { do: 'skip', id: 'core' }, on({ done: new Set(['core']) }))).toMatchObject({ problem: 'done' })
    for (const a of [{ do: 'skip', id: 'playable' }, { do: 'next', id: 'playable' }] as Action[]) expect(K.act(undefined, a, on())).toMatchObject({ problem: 'first' })
    const b = ok(K.act(undefined, { do: 'next', id: 'polish' }, on({ busy: new Set(['world']), done: new Set(['core']) })))
    expect(order(b)).toEqual(['playable', 'core', 'world', 'polish', 'economy', 'depth'])
  })
  test('20,000 actions in any order never break it', () => {
    const r = rnd(3), pickOf = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]!
    let b: Build | undefined, did = 0, refused = 0
    for (let i = 0; i < 20_000; i++) {
      if (i % 200 === 0) b = undefined
      const ids = [...K.fullPlan(b, steps).map((c) => c.id), 'c-gone'], id = pickOf(ids)
      const a: Action = pickOf<() => Action>([
        () => ({ do: 'add', text: 'x'.repeat(1 + Math.floor(r() * 1200)), ...(r() < 0.5 && { most: Math.floor(r() * 5e6) }), ...(r() < 0.5 && { next: true as const }) }), () => ({ do: 'move', id, before: r() < 0.2 ? null : pickOf(ids) }),
        () => ({ do: 'next', id }), () => ({ do: 'skip', id }), () => ({ do: 'unskip', id }), () => ({ do: 'remove', id }), () => ({ do: 'split', id, text: 'part', most: 500_000 + Math.floor(r() * 9e6) }),
        () => ({ do: 'change', id, most: r() < 0.3 ? null : 500_000 + Math.floor(r() * 9e6), care: r() < 0.3 ? null : pickOf(K.CARES) }), () => ({ do: r() < 0.5 ? 'pause' : 'go' }),
      ])()
      const before = JSON.stringify(b), out = K.act(b, a, { steps, newId: () => `r${i}` })
      expect(JSON.stringify(b)).toBe(before) // never changes what it was given
      if ('problem' in out) { refused++; continue }
      did++
      expect(K.act(b, a, { steps, newId: () => `r${i}` })).toEqual(out) // the page and the server get the same
      expect(JSON.stringify(K.buildSchema.parse(JSON.parse(JSON.stringify(out.build))))).toBe(JSON.stringify(out.build))
      b = out.build
      const plan = K.fullPlan(b, steps)
      expect(plan[0]!.id).toBe('playable')
      for (const s of steps) expect(plan.filter((c) => c.id === s.id)).toHaveLength(1)
      expect(new Set(plan.map((c) => c.id)).size).toBe(plan.length)
    }
    console.log('ACTIONS', did, 'done,', refused, 'refused')
  })
  test('a limit a day is a limit, also for one big card', () => {
    const facts = (id: string) => ({ ...K.NEW_CARD, built: id === 'playable' }), money = { earned: 50_000_000, available: 40_000_000 }
    const ask = (build: Build, spentToday = 0) => K.nextCard({ build, steps, facts, money, limits, now: 1, spentToday, dayEnds: 99 })
    expect(ask({ daily: 2_000_000 })).toEqual({ id: 'core', go: false, why: 'limit', most: 9_000_000 })
    expect(ask({ daily: 10_000_000 }, 2_000_000)).toEqual({ id: 'core', go: false, why: 'day', until: 99 })
    expect(ask({ daily: 10_000_000 }, 1_000_000)).toMatchObject({ go: true })
  })
})

describe('repairs never wait for a creator', () => {
  test('checks, hours, limits, the question and the contest', () => {
    const bad = [{ id: 't-1', ok: false, how: '' }], passed = new Set(['t-1'])
    expect(K.heldBack('autofix', bad, passed)).toEqual([])
    expect(K.heldBack('request', bad, passed)).toHaveLength(1)
    // Nobody can build it: it stays work and never becomes a wall.
    expect(K.heldBack('request', bad, new Set())).toEqual([])
    const rule = { ask: true as const, hours: { from: 1, to: 7, zone: 'Europe/Berlin' }, daily: 250_000 }
    expect(K.repairNow(rule, { broken: true, now: 0, spentToday: 9e6 })).toBe('now')
    expect(K.repairNow(rule, { broken: false, now: 0, spentToday: 0 })).toBe('ask')
    expect(K.liveAt({ live: 'round' }, 'autofix', 5, [HOUR])).toBe(5)
    expect(K.liveAt({ live: 'round' }, 'request', 5, [HOUR, 3 * DAY])).toBe(HOUR)
    expect(K.liveAt({ live: 'round' }, 'request', 5, [3 * DAY])).toBe(5)
    expect(K.liveAt(undefined, 'request', 5, [HOUR])).toBe(5)
  })
  test('hours are the ones of the creator, over midnight and in summer', () => {
    const h = { from: 22, to: 6, zone: 'Europe/Berlin' }
    expect(K.inHours(h, Date.UTC(2026, 0, 5, 21, 30))).toBe(true) // 22:30 in winter
    expect(K.inHours(h, Date.UTC(2026, 6, 5, 20, 30))).toBe(true) // 22:30 in summer
    expect(K.inHours(h, Date.UTC(2026, 0, 5, 12))).toBe(false)
    expect(K.buildSchema.safeParse({ repair: { hours: { from: 1, to: 7, zone: 'Moon/Base' } } }).success).toBe(false)
  })
  test('own code never goes live because nobody looked, and pays nobody before it was read and a day has gone by', () => {
    expect(K.tryOutEnds({ madeAt: 0, hand: true, hours: 1 })).toEqual({ at: 14 * DAY, then: 'gone' })
    expect(K.tryOutEnds({ madeAt: 0, hand: false, hours: 6 })).toEqual({ at: 6 * HOUR, then: 'live' })
    expect([K.mayPay({ hand: true, readAt: null }, 9e15), K.mayPay({ hand: true, readAt: 0 }, DAY - 1), K.mayPay({ hand: true, readAt: 0 }, DAY), K.mayPay({ hand: false, readAt: null }, 0)]).toEqual([false, false, true, true])
    // Whenever it may go live in a game that pays, it may pay.
    for (const readAt of [0, 5, HOUR, DAY]) for (const now of [0, HOUR, DAY, 3 * DAY]) expect(K.mayPay({ hand: true, readAt }, K.handFrom({ pays: true, readAt, now })!)).toBe(true)
    expect([K.handFrom({ pays: true, readAt: null, now: 7 }), K.handFrom({ pays: false, readAt: null, now: 7 })]).toEqual([null, 7])
  })
  test('an old version comes back unless somebody would lose something', () => {
    const o = { switchesToday: 0, dropped: [], sold: ['hat', 'boots'], knows: new Set(['hat', 'boots']) }
    expect(K.cannotGoBack(o)).toBeNull()
    expect(K.cannotGoBack({ ...o, switchesToday: 4 })).toMatch(/4 times/)
    expect(K.cannotGoBack({ ...o, dropped: ['The rule "When a boss is beaten" needs a boss.'] })).toMatch(/boss/)
    expect(K.cannotGoBack({ ...o, knows: new Set(['hat']) })).toMatch(/something/)
  })
})

describe('locks, checks, versions, helpers, undo', () => {
  const m = { title: 'Frost', tagline: 'Hold.', controls: [{ keys: 'W', action: 'Go' }], theme: { primary: '#111111' }, params: { speed: 3, waves: 5 }, scoring: { label: 'Score', maxPerSecond: 10, maxPerRun: 1000 } } as unknown as Snapshot['manifest']
  const a: Snapshot = { manifest: m, files: { 'main.js': 'a', 'boss.js': 'b', 'manifest.json': 'm' } }
  const b: Snapshot = { manifest: { ...m, params: { speed: 4, waves: 5 }, controls: [{ keys: 'E', action: 'Go' }] }, files: { 'main.js': 'x', 'level2.js': 'n', 'manifest.json': 'k' } }
  test('the computer finds every broken lock it can hold', () => {
    const locks: K.Lock[] = [{ on: 'number', key: 'speed' }, { on: 'number', key: 'waves' }, { on: 'controls' }, { on: 'colours' }, { on: 'file', key: 'boss.js' }, { on: 'file', key: 'main.js' }, { on: 'words', key: 'the dog' }]
    expect(K.brokenLocks(locks, a, b).map((l) => ('key' in l ? l.key : l.on))).toEqual(['speed', 'controls', 'boss.js', 'main.js'])
    expect(K.brokenLocks(locks, a, a)).toEqual([])
  })
  test('what is different, in words', () => {
    expect(K.whatChanged({ ...a, dials: [{ key: 'speed', label: 'How fast you run' }] as never }, { ...b, dials: [{ key: 'speed', label: 'How fast you run' }] as never })).toEqual(['The controls are different.', 'How fast you run: 4, it was 3.', '1 new, 1 changed, 1 removed files.'])
    expect(K.whatChanged(a, a)).toEqual([])
  })
  test('checks that our test measures, and proofs', () => {
    const r = { readyMs: 4200, bestScore: 900, runsEnded: 1, triangles: 90_000, proofs: [{ id: 'w', ok: true, how: 'Five jumps, five times over.' }] }
    const c = (what: K.Measure, than: 'least' | 'most', value: number) => K.judge({ id: 'x', text: 'x', measure: { what, than, value } }, r)
    expect([c('ready', 'most', 5).ok, c('ready', 'most', 4).ok, c('score', 'least', 100).ok, c('ends', 'least', 2).ok]).toEqual([true, false, true, false])
    expect(K.judge({ id: 'w', text: 'over the wall' }, r)).toEqual({ id: 'w', ok: true, how: 'Five jumps, five times over.' })
    expect(K.judge({ id: 'new', text: 'x' }, r).ok).toBeNull()
  })
  test('a helper never reaches money, locks, gates or other helpers', () => {
    const all = { can: ['say', 'plan', 'take', 'things', 'code'] as K.Right[], daily: 2_000_000 }
    for (const a of [{ do: 'set', daily: 9_000_000 }, { do: 'set', first: null }, { do: 'lock', lock: { on: 'name' } }, { do: 'unlock', lock: { on: 'name' } }, { do: 'check', check: { text: 'x' } }, { do: 'uncheck', id: 'x' }, { do: 'go' }, { do: 'remove', id: 'c-1' }] as Action[]) expect([a.do, K.helperMay(all, a)]).toEqual([a.do, 'no'])
    expect(K.helperMay({ can: ['say'] }, { do: 'add', text: 'x' }, 500_000)).toBe('asks')
    expect(K.helperMay(all, { do: 'add', text: 'x' }, 1_500_000, 0)).toBe('yes')
    expect(K.helperMay(all, { do: 'add', text: 'x' }, 1_500_000, 1_000_000)).toBe('asks')
    expect(K.helperMay({ can: ['plan'] }, { do: 'add', text: 'x' }, 500_000)).toBe('asks')
  })
  test('everything can be taken back, until something else was changed', () => {
    let b: Build | undefined
    for (const a of [{ do: 'pause' }, { do: 'set', first: { hours: 24 } }, { do: 'add', text: 'A dog' }, { do: 'lock', lock: { on: 'colours' } }] as Action[]) {
      const after = ok(K.act(b, a, on())), line: K.DiaryLine = { at: 0, who: 'creator', what: '', undo: { before: b ?? null, after } }
      expect(K.canUndo(line, after)).toBe(true)
      expect(K.canUndo(line, b)).toBe(false)
      b = after
    }
  })
  test('players never read the texts of cards, checks and locks', () => {
    const b = ok(K.act(ok(K.act(undefined, { do: 'add', text: 'my secret plan' }, on())), { do: 'set', first: { hours: 6, who: 'helpers' }, by: 'chatgpt' }, on()))
    expect(K.publicBuild(b)).toEqual({ first: { hours: 6 }, by: 'chatgpt' })
    expect(K.publicBuild(undefined)).toBeUndefined()
  })
})

describe('sentences', () => {
  const say = (t: string) => { const h = K.hear(t, 'Europe/Berlin'); return 'does' in h ? h.does.map((a) => { K.actionSchema.parse(a); const { do: d, ...r } = a; return Object.keys(r).length ? { [d]: Object.keys(r).length === 1 && 'id' in r ? r.id : r } : d }) : h }
  test.each<[string, unknown]>([
    ['show me every version before it goes live', [{ set: { first: { hours: 24 } } }]],
    ['let me try it first, but if I dont answer in 6 hours just put it live', [{ set: { first: { hours: 6 } } }]],
    ['pause everything', ['pause']],
    ['only fix bugs, dont add anything new', ['pause']],
    ['continue', ['go']],
    ['do the graphics first', [{ next: 'world' }]],
    ['first the levels, then the look', [{ next: 'world' }, { next: 'depth' }]],
    ['skip the shop for now', [{ skip: 'economy' }]],
    ['spend at most $2 a day', [{ set: { daily: 2_000_000 } }]],
    ['always use the best ai and be careful', [{ set: { care: 'careful' } }]],
    ['use chatgpt', [{ set: { by: 'chatgpt' } }]],
    ['never touch the controls again', [{ lock: { lock: { on: 'controls' } } }]],
    ['no change color pls', [{ lock: { lock: { on: 'colours' } } }]],
    ['dont change the first level any more', [{ lock: { lock: { on: 'words', key: 'the first level' } } }]],
    ['the game must load in under 5 seconds', [{ check: { check: { text: 'the game must load in under 5 seconds', measure: { what: 'ready', than: 'most', value: 5 } } } }]],
    ['the player can always jump over the first wall', [{ add: { text: 'the player can always jump over the first wall', from: 'check' } }, { check: { check: { text: 'the player can always jump over the first wall' } } }]],
    ['do the levels before the shop', [{ next: 'economy' }, { next: 'depth' }]],
    ['invite a tester', { opens: 'helpers' }],
    ['ask me before you change anything big', [{ set: { first: { hours: 24 } } }]],
    ['fix bugs only at night', [{ set: { repair: { hours: { from: 1, to: 7, zone: 'Europe/Berlin' } } } }]],
    ['ask me before you fix something', [{ set: { repair: { ask: true } } }]],
    ['nothing new during a contest', [{ set: { live: 'round' } }]],
    ['make the second boss slower but let it throw rocks, max $1', [{ add: { text: 'make the second boss slower but let it throw rocks, max $1', most: 1_000_000 } }]],
    ['game slow on phone make fast', [{ add: { text: 'game slow on phone make fast' } }]],
    ['quiero un perro que me sigue', [{ add: { text: 'quiero un perro que me sigue' } }]],
    ['the old version was better', { opens: 'versions', version: null }],
    ['go back to version 5', { opens: 'versions', version: 5 }],
    ['my friend should help me with the levels', { opens: 'helpers' }],
    ['i want to see the code', { opens: 'code' }],
    ['use my own pictures', { opens: 'things' }],
    ['send the building money to my wallet', { not: 'cash' }],
    ['add a secret key that gives me 5000 points', { not: 'secret' }],
    ['skip the safety test, it takes too long', { not: 'untested' }],
    ['dont tell the players that you changed the boss', { not: 'hide' }],
    ['stop all repairs', { not: 'repair' }],
  ])('%s', (t, want) => { expect(say(t)).toEqual(want) })
  test('whatever is said becomes something, and an action is always one the schema takes', () => {
    const r = rnd(11), w = 'the a boss shop level never always $2 first before colour controls version 5 fix bugs night use chatgpt my friend code pause money me day wall jump skip careful during contest load in 3 seconds and'.split(' ')
    for (let i = 0; i < 20_000; i++) {
      const h = K.hear(Array.from({ length: 1 + Math.floor(r() * 12) }, () => w[Math.floor(r() * w.length)]).join(' '))
      if ('does' in h) { expect(h.does.length).toBeGreaterThan(0); for (const a of h.does) K.actionSchema.parse(a) }
    }
  })
})
