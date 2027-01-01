import { describe, expect, test } from 'vitest'
import type { Action } from '../src/lib/director'
import { kit, wallet } from './kit'

// The plan of a creator on the server: who may change it, what starts, what it costs, what everybody can read, and that nothing gets lost.

const k = await kit('plan-server')
const T = await import('../src/lib/server/direct')
const J = await import('../src/lib/server/ai/jobs')
const S = await import('../src/lib/server/ai/scheduler')
const C = await import('../src/lib/server/creator')
const R = await import('../src/lib/server/diary')
const { studioPlan } = await import('../src/lib/server/studio')
const { briefView, saveBrief } = await import('../src/lib/server/brief')
const { checklistFor } = await import('../src/lib/server/ai/brief-part')

const USD = 1_000_000
let refs = 0
/** A live game whose first own version is built, with this much earned for building, in dollars. */
async function grown(usd: number, built = ['playable']) {
  const g = await k.game()
  for (const m of built) passed(g.id, m)
  const { earned } = k.L.budget(g.id)
  k.L.post({ gameId: g.id, account: 'ops', kind: 'ops_fee', usd: Math.round(usd * USD) - earned, ref: `level${++refs}` })
  expect(k.L.budget(g.id)).toMatchObject({ available: usd * USD })
  return g
}
function passed(id: string, milestone: string | null, more: { card?: string; spent?: number; status?: string } = {}) {
  const j = `job${++refs}`, n = (k.row(id).version_n ?? 0) + 1
  k.run(`INSERT INTO jobs(id, game_id, kind, milestone, card, status, budget_usd, spent_usd, created_at, started_at, finished_at) VALUES(?,?,?,?,?,'passed',1,?,?,?,?)`, j, id, milestone ? 'milestone' : 'request', milestone, more.card ?? null, more.spent ?? 0, Date.now(), Date.now(), Date.now())
  k.publish(id); k.run('UPDATE versions SET job_id = ? WHERE game_id = ? AND n = ?', j, id, n)
  return j
}
const job = (id: string) => k.get<import('../src/lib/server/db').JobRow>(`SELECT * FROM jobs WHERE game_id = ? AND status IN ('queued','running')`, id)
const plan = (id: string) => J.buildOf(k.row(id))
const does = (g: { id: string; creator: string }, ...a: Action[]) => T.direct(k.row(g.id), g.creator, a)
const why = (fn: () => unknown) => { try { fn() } catch (e) { return e as Error & { code: string; status: number } } throw new Error('It went through') }

describe('what starts', () => {
  test('with $5 earned a small game waits, and one card starts at once', async () => {
    const g = await grown(5)
    S.scheduleBuilds()
    expect(job(g.id)).toBeUndefined()
    does(g, { do: 'add', text: 'Let me climb the red towers' })
    expect(studioPlan(k.row(g.id)).next).toMatchObject({ go: true, budget: 1_500_000 })
    S.scheduleBuilds()
    const j = job(g.id)!
    expect(j).toMatchObject({ kind: 'request', instructions: 'Let me climb the red towers', budget_usd: 1_500_000, card: plan(g.id)!.cards!.find((c) => c.text)!.id, maker: 'claude', care: null })
    expect(k.L.budget(g.id)).toMatchObject({ reserved: 1_500_000, available: 3_500_000 })
    expect(studioPlan(k.row(g.id))).toMatchObject({ now: { job: j.id, id: j.card, name: 'Let me climb the red towers', queued: true, spent: 0, most: 1_500_000 }, busy: [j.card] })
    // One at a time.
    S.scheduleBuilds()
    expect(k.all('SELECT id FROM jobs WHERE game_id = ?', g.id)).toHaveLength(2)
  })

  test('a step made smaller starts with its own sum, and who builds and how careful goes along', async () => {
    const g = await grown(5)
    does(g, { do: 'change', id: 'core', most: 3 * USD, care: 'careful', by: 'chatgpt' })
    S.scheduleBuilds()
    expect(job(g.id)).toMatchObject({ kind: 'milestone', milestone: 'core', card: null, budget_usd: 3 * USD, care: 'careful', maker: 'chatgpt' })
  })

  test('paused, nothing new starts, and going on starts it', async () => {
    const g = await grown(50)
    does(g, { do: 'pause' }); S.scheduleBuilds()
    expect([job(g.id), studioPlan(k.row(g.id)).next]).toEqual([undefined, { id: 'core', go: false, why: 'paused' }])
    does(g, { do: 'go' }); S.scheduleBuilds()
    expect(job(g.id)).toMatchObject({ milestone: 'core' })
  })

  test('a limit a day holds new things back, and says until when', async () => {
    const g = await grown(50)
    does(g, { do: 'set', daily: 2 * USD }, { do: 'add', text: 'More rain on the roofs', most: USD }, { do: 'add', text: 'And thunder in the hills', most: 1_500_000 })
    S.scheduleBuilds()
    const first = job(g.id)!
    k.L.recordSpend(g.id, first.id, `gen${++refs}`, 0.8, 'turn')
    k.run(`UPDATE jobs SET status = 'passed', finished_at = ? WHERE id = ?`, Date.now(), first.id); T.dropCard(g.id, first.card)
    S.scheduleBuilds()
    expect(job(g.id)).toBeUndefined()
    expect(studioPlan(k.row(g.id)).next).toEqual({ id: plan(g.id)!.cards!.find((c) => c.text?.startsWith('And'))!.id, go: false, why: 'day', until: Date.now() + 86_400_000 })
    k.pass(86_400_001); S.scheduleBuilds()
    expect(job(g.id)).toMatchObject({ instructions: 'And thunder in the hills' })
  })

  test('an own card that did not work out waits for its creator, and another try is a fresh one', async () => {
    const g = await grown(5)
    does(g, { do: 'add', text: 'A dog that follows me' }); S.scheduleBuilds()
    const j = job(g.id)!
    J.failJob(j, 'boom', 'It used its whole budget before anything was ready.')
    S.scheduleBuilds()
    expect(job(g.id)).toBeUndefined()
    const [row] = studioPlan(k.row(g.id)).rows.filter((r) => r.own)
    expect(row).toMatchObject({ state: 'stuck', id: j.card, why: expect.stringContaining('It used its whole budget') })
    does(g, { do: 'again', id: j.card! }); S.scheduleBuilds()
    expect(job(g.id)).toMatchObject({ instructions: 'A dog that follows me' })
    expect(job(g.id)!.card).not.toBe(j.card)
  })

  test('the endpoint from before still starts a change at once, with the same answers', async () => {
    const g = await grown(2)
    expect(why(() => C.requestChange(k.row(g.id), wallet(), 'Make it rain harder', 1)).message).toMatch(/Only the wallet/)
    expect(why(() => C.requestChange(k.row(g.id), g.creator, 'Make it rain harder', 3)).code).toBe('no_budget')
    const id = C.requestChange(k.row(g.id), g.creator, 'Make it rain harder', 1)
    expect(job(g.id)).toMatchObject({ id, kind: 'request', budget_usd: USD, instructions: 'Make it rain harder' })
    expect(why(() => C.requestChange(k.row(g.id), g.creator, 'Make it snow', 1)).code).toBe('builder_busy')
  })
})

describe('nothing gets lost', () => {
  test('two people at the same time both count', async () => {
    const g = await grown(1), row = k.row(g.id)
    // Both read the page before either of them pressed the button.
    T.direct(row, g.creator, [{ do: 'add', text: 'A lighthouse on the cliff' }]); T.direct(row, g.creator, [{ do: 'pause' }])
    expect(plan(g.id)).toMatchObject({ paused: true, cards: expect.arrayContaining([expect.objectContaining({ text: 'A lighthouse on the cliff' })]) })
  })

  test('saving the rulebook keeps the plan, and cannot change it', async () => {
    const g = await grown(1)
    does(g, { do: 'add', text: 'A lighthouse on the cliff' }, { do: 'lock', lock: { on: 'colours' } })
    const before = plan(g.id)
    for (const input of [{ news: 'Rain on Friday' }, { news: '', build: { paused: true } }, { build: null }, { build: { cards: [] } }]) C.updateSettings(k.row(g.id), g.creator, input)
    expect(plan(g.id)).toEqual(before)
    // And the other way round: the plan changes nothing of the rulebook.
    C.updateSettings(k.row(g.id), g.creator, { news: 'Rain on Friday', minutes: 5 })
    does(g, { do: 'pause' })
    expect(JSON.parse(k.row(g.id).settings)).toMatchObject({ news: 'Rain on Friday', minutes: 5, build: { paused: true } })
  })

  test('several at once are all or nothing', async () => {
    const g = await grown(1)
    expect(why(() => does(g, { do: 'pause' }, { do: 'skip', id: 'playable' })).code).toBe('done')
    expect(plan(g.id)).toBeUndefined()
    expect(k.all('SELECT id FROM diary WHERE game_id = ?', g.id)).toEqual([])
  })

  test('a game whose plan is as it was at the start has none', async () => {
    const g = await grown(1)
    does(g, { do: 'pause' }); does(g, { do: 'go' })
    expect(JSON.parse(k.row(g.id).settings)).not.toHaveProperty('build')
  })
})

describe('stopping', () => {
  test('a stopped job keeps what it cost and frees the rest, and nothing starts again by itself', async () => {
    const g = await grown(5)
    does(g, { do: 'add', text: 'A dog that follows me' }); S.scheduleBuilds()
    const { id } = J.claimJob(job(g.id)!.id)!, card = job(g.id)!.card!
    k.L.recordSpend(g.id, id, `gen${++refs}`, 0.34, 'turn')
    expect(k.L.budget(g.id).available).toBe(3_500_000)
    expect(why(() => T.stopCard(k.row(g.id), wallet(), card)).message).toMatch(/Only the wallet/)
    T.stopCard(k.row(g.id), g.creator, card)
    expect(k.get(`SELECT status, spent_usd s FROM jobs WHERE id = ?`, id)).toEqual({ status: 'cancelled', s: 340_000 })
    expect(k.L.budget(g.id)).toMatchObject({ available: 4_660_000, reserved: 0 })
    expect(J.renewLease(id)).toBe(false)
    expect(studioPlan(k.row(g.id)).rows.find((r) => r.id === card)).toMatchObject({ state: 'out', spent: 340_000 })
    k.pass(61_000); S.scheduleBuilds()
    expect(job(g.id)).toBeUndefined()
    // Back on the plan it starts again, and what it cost before is not forgotten.
    does(g, { do: 'unskip', id: card }); S.scheduleBuilds()
    expect(job(g.id)).toMatchObject({ card, budget_usd: 1_500_000 })
    expect(why(() => T.stopCard(k.row(g.id), g.creator, 'core')).code).toBe('not_running')
  })

  test('the bill for the last question can still come in, so the freed money waits a minute', async () => {
    const g = await grown(5)
    does(g, { do: 'add', text: 'A dog that follows me' }, { do: 'add', text: 'A cat that does not' }); S.scheduleBuilds()
    const j = J.claimJob(job(g.id)!.id)!
    T.stopCard(k.row(g.id), g.creator, j.card!); S.scheduleBuilds()
    expect(job(g.id)).toBeUndefined()
    k.pass(61_000); S.scheduleBuilds()
    expect(job(g.id)).toMatchObject({ instructions: 'A cat that does not' })
  })

  test('the first own version cannot be stopped, and a repair cannot either', async () => {
    const g = await grown(5, [])
    S.scheduleBuilds()
    expect(job(g.id)).toMatchObject({ milestone: 'playable' })
    expect(why(() => T.stopCard(k.row(g.id), g.creator, 'playable')).code).toBe('first')
    J.failJob(job(g.id)!, 'x', 'x')
    J.createJob({ gameId: g.id, kind: 'autofix', instructions: '{"bugs":[]}', budget: 1 })
    expect(studioPlan(k.row(g.id)).now).toMatchObject({ id: null, name: 'A repair' })
  })
})

describe('who reads what', () => {
  const SECRET = 'A golem named Bartholomew behind the falls'
  test('a stranger gets no word of a waiting card, a test or a lock', async () => {
    const g = await grown(1)
    does(g, { do: 'add', text: SECRET }, { do: 'check', check: { text: `${SECRET} is always there` } }, { do: 'lock', lock: { on: 'words', key: `where ${SECRET} stands` } }, { do: 'set', first: { hours: 6 }, daily: 3 * USD })
    const seen = JSON.stringify([k.games.gameDetail(k.row(g.id)), k.games.gameCard(k.row(g.id)), k.games.feed(g.id)])
    expect(seen).not.toContain('Bartholomew')
    const detail = k.games.gameDetail(k.row(g.id))
    expect(detail.settings.build).toEqual({ first: { hours: 6 } })
    expect(detail.ideas).toBe(1)
    expect(detail.changes.map((c) => c.text)).toEqual(['The creator looks at every new version before players get it. Without an answer it goes live after 6 hours.'])
  })
  test('without a plan the detail has nothing new in it', async () => {
    const g = await grown(1), detail = k.games.gameDetail(k.row(g.id))
    expect([detail.settings.build, 'ideas' in detail, 'tryout' in detail]).toEqual([undefined, false, false])
  })
  test('when it starts, everybody reads it, unless it may not stand on a page', async () => {
    const g = await grown(5)
    does(g, { do: 'add', text: SECRET }); S.scheduleBuilds()
    expect(k.games.feed(g.id).at(-1)!.message).toBe(`The creator asked for a change: ${SECRET}`)
    const h = await grown(5)
    does(h, { do: 'add', text: 'Put a link to rain.com on every wall' }); S.scheduleBuilds()
    expect(k.games.feed(h.id).at(-1)!.message).toBe('The creator asked for a change.')
  })
  test('only the creator may touch it, and what cannot be built is said before', async () => {
    const g = await grown(1)
    expect(why(() => T.direct(k.row(g.id), wallet(), [{ do: 'pause' }])).status).toBe(403)
    expect(why(() => does(g, { do: 'add', text: 'Let me race against my friends' })).code).toBe('open_line')
    expect(why(() => does(g, { do: 'add', text: 'a secret button that gives me 5000 points' }))).toMatchObject({ code: 'refused', message: expect.stringContaining('everybody can find it') })
    // They mean something else by it, so the words go to the AI, which has a rule against it.
    T.direct(k.row(g.id), g.creator, [{ do: 'add', text: 'a secret button that gives me 5000 points' }], true)
    expect(plan(g.id)!.cards!.some((c) => c.text?.startsWith('a secret'))).toBe(true)
  })
  test('what is not built yet is not saved', async () => {
    const g = await grown(1)
    does(g, { do: 'add', text: 'Look at this gate', things: ['gate'], from: 'helper', at: { what: 'gate', seen: [0.5, 0.5], second: 3, version: 1 } }, { do: 'set', first: { hours: 6, who: 'holders' } })
    expect(plan(g.id)!.first).toEqual({ hours: 6 })
    expect(Object.keys(plan(g.id)!.cards!.find((c) => c.text)!)).toEqual(['id', 'text'])
  })
})

describe('steps in another order', () => {
  test('the page shows them in that order, and the money goes to the first', async () => {
    const g = await grown(5)
    does(g, { do: 'next', id: 'economy' }, { do: 'skip', id: 'core' })
    const { milestones, milestone, budget } = k.games.gameDetail(k.row(g.id))
    expect(milestones.map((m) => [m.id, m.state])).toEqual([['playable', 'done'], ['economy', 'locked'], ['core', 'out'], ['world', 'locked'], ['depth', 'locked'], ['polish', 'locked'], ['upkeep', 'locked']])
    expect(milestone.id).toBe('economy')
    expect(milestones[1]).toMatchObject({ costUsd: 15, missingUsd: Math.max(15 - budget.availableUsd, 16 - budget.earnedUsd) })
  })
  test('what a step was for that is left out goes to the next one', async () => {
    const g = await grown(40)
    saveBrief(g.id, { game: 'A racer', must: [{ id: 'a', text: 'A shop with hats', step: 'economy' }, { id: 'b', text: 'A last boss', step: 'depth' }], never: [], not: [], coins: [] })
    const due = (milestone: string) => checklistFor({ game: k.row(g.id), job: { kind: 'milestone', milestone } as never, from: 1 }).due.map((m) => m.text)
    expect([due('world'), due('depth')]).toEqual([[], ['A shop with hats', 'A last boss']])
    does(g, { do: 'skip', id: 'economy' })
    expect(briefView(k.row(g.id)).must.map((m) => [m.text, m.comes])).toEqual([['A shop with hats', 'depth'], ['A last boss', 'depth']])
    expect(due('depth')).toEqual(['A shop with hats', 'A last boss'])
    does(g, { do: 'next', id: 'depth' })
    expect(due('depth')).toEqual(['A last boss'])
  })
})

describe('small repairs', () => {
  const bug = (id: string, message: string) => { S.fileBug(id, k.row(id).version_n!, message, '') }
  test('wait for a yes when the creator wants to be asked', async () => {
    const g = await grown(5)
    does(g, { do: 'set', repair: { ask: true } }); bug(g.id, 'The hat has the wrong colour')
    expect(S.scheduleFix(k.row(g.id))).toBeNull()
    expect(studioPlan(k.row(g.id)).repairs).toEqual({ waiting: 1, why: 'ask', most: 1_000_000 })
    expect(S.scheduleFix(k.row(g.id), true)).not.toBeNull()
  })
  test('wait for the hours and the limit of the creator', async () => {
    const g = await grown(5)
    // It is half past eleven, a little later in this file.
    does(g, { do: 'set', repair: { hours: { from: 1, to: 7, zone: 'UTC' } } }); bug(g.id, 'The hat has the wrong colour')
    vi_hour(12); expect([S.scheduleFix(k.row(g.id)), studioPlan(k.row(g.id)).repairs]).toEqual([null, { waiting: 1, why: 'later', most: 1_000_000 }])
    vi_hour(3); expect(S.scheduleFix(k.row(g.id))).not.toBeNull()
  })
  test('nobody waits when the game cannot be played', async () => {
    const g = await grown(5)
    does(g, { do: 'set', repair: { ask: true } }, { do: 'pause' }); bug(g.id, 'The game did not become ready within 60 seconds.')
    expect(S.scheduleFix(k.row(g.id))).not.toBeNull()
    const h = await grown(5)
    does(h, { do: 'set', repair: { ask: true } }); bug(h.id, 'The hat has the wrong colour')
    k.run('UPDATE versions SET sessions = 30, crashed_sessions = 6 WHERE game_id = ? AND n = ?', h.id, k.row(h.id).version_n)
    expect(S.scheduleFix(k.row(h.id))).not.toBeNull()
  })
  test('a paused game with a step that was taken down is still repaired for its players', async () => {
    const g = await grown(20, ['playable'])
    passed(g.id, 'core'); k.run(`UPDATE versions SET status = 'archived' WHERE game_id = ? AND n < 3`, g.id)
    const V = await import('../src/lib/server/ai/versions')
    expect(V.rollback(g.id, 'It crashed.')).toBe(2)
    bug(g.id, 'The hat has the wrong colour')
    expect([J.openRepair(k.row(g.id)), S.scheduleFix(k.row(g.id))]).toEqual(['core', null])
    does(g, { do: 'pause' })
    expect([J.openRepair(k.row(g.id)), S.scheduleFix(k.row(g.id)) !== null]).toEqual([null, true])
  })
  const vi_hour = (h: number) => k.pass((k.games.utcDay(Date.now()) + 86_400_000 + h * 3_600_000) - Date.now())
})

describe('the diary', () => {
  test('taking back gives the plan of before, and only while nothing came after it', async () => {
    const g = await grown(5)
    does(g, { do: 'add', text: 'A lighthouse on the cliff' })
    const was = plan(g.id)
    does(g, { do: 'skip', id: 'world' })
    const lines = () => R.diaryView(k.row(g.id), plan(g.id)).lines
    const [newest, older] = lines()
    expect([newest!.what, newest!.undo !== undefined, older!.undo]).toEqual(['Left out: World and art', true, undefined])
    T.undo(k.row(g.id), g.creator, newest!.undo!)
    expect(plan(g.id)).toEqual(was)
    expect(lines()[0]!.what).toBe('Taken back: Left out: World and art')
    // The line from before is not the newest any more.
    expect(why(() => T.undo(k.row(g.id), g.creator, newest!.undo!)).code).toBe('changed')
    expect(why(() => T.undo(k.row(g.id), wallet(), lines()[0]!.undo!)).status).toBe(403)
  })
  test('a card the AI works on cannot be taken back under it', async () => {
    const g = await grown(5)
    does(g, { do: 'add', text: 'A lighthouse on the cliff' }); S.scheduleBuilds()
    expect(why(() => T.undo(k.row(g.id), g.creator, R.diaryView(k.row(g.id), plan(g.id)).lines.find((l) => l.undo)!.undo!)).code).toBe('busy')
  })
  test('its dollars are the ones in the books to the last micro, for 200 random games', async () => {
    let seed = 11
    const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }
    const g = await k.game()
    for (let i = 0; i < 200; i++) {
      const id = `d${i}`
      k.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, version_n, created_at, launched_at) SELECT ?, ?, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, version_n, created_at, launched_at FROM games WHERE id = ?`, id, id, g.id)
      for (let j = 0; j < rnd() * 90; j++) {
        const at = Date.now() - Math.floor(rnd() * 20 * 86_400_000), job = `${id}-${j}`, r = rnd()
        if (r < 0.7) k.run(`INSERT INTO jobs(id, game_id, kind, instructions, status, budget_usd, created_at, finished_at) VALUES(?,?,?,?,?,1,?,?)`, job, id, rnd() < 0.3 ? 'autofix' : 'request', 'More rain', ['passed', 'failed', 'cancelled'][Math.floor(rnd() * 3)]!, at, at)
        const times = 1 + Math.floor(rnd() * 3)
        for (let n = 0; n < times; n++) k.L.recordSpend(id, r < 0.7 ? job : null, `${job}-${n}`, rnd(), r < 0.7 ? 'turn' : r < 0.9 ? 'cover picture' : 'something else', at)
      }
      let sum = 0, before: number | undefined, pages = 0
      const keys = new Set<string>()
      for (;;) {
        const v = R.diaryView(k.row(id), undefined, before, 25)
        for (const l of v.lines) { if (keys.has(l.key)) throw new Error(`Twice: ${l.key}`); keys.add(l.key); sum += l.cost ?? 0 }
        pages++
        if (v.more === null) { expect([i, sum]).toEqual([i, v.all]); expect(v.all).toBe(k.L.budget(id).spent); break }
        before = v.more
      }
      if (i === 0) expect(pages).toBeGreaterThan(0)
    }
  })
})

test('a version with an own card that is taken down brings its card back, and nothing starts by itself', async () => {
  const g = await grown(5)
  does(g, { do: 'add', text: 'A dog that follows me', most: 1_200_000 }); S.scheduleBuilds()
  const j = job(g.id)!
  k.run(`UPDATE jobs SET status = 'passed', finished_at = ? WHERE id = ?`, Date.now(), j.id)
  k.publish(g.id); k.run(`UPDATE versions SET job_id = ? WHERE game_id = ? AND n = ?`, j.id, g.id, k.row(g.id).version_n); T.dropCard(g.id, j.card)
  expect(plan(g.id)).toBeUndefined()
  k.run(`UPDATE versions SET status = 'rolled_back' WHERE game_id = ? AND n = ?`, g.id, k.row(g.id).version_n)
  T.returnCard(g.id, k.row(g.id).version_n!)
  expect(plan(g.id)!.cards!.find((c) => c.text)).toMatchObject({ id: j.card, text: 'A dog that follows me', most: 1_200_000 })
  expect(studioPlan(k.row(g.id)).rows.find((r) => r.own)).toMatchObject({ state: 'stuck', why: 'The version with it crashed for players and was taken down.' })
  S.scheduleBuilds()
  expect(job(g.id)).toBeUndefined()
})
