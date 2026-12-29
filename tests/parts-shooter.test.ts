import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import type { Part } from '../src/lib/parts'
import { bundle, readManifest, scanSource } from '../src/lib/server/ai/policy'
import { alone, build, table, type Chair } from './room-kit'

// The two goals of the shooter in a real copy of it, connected with nothing but the lines of their labels. The real engine and
// the real rooms program, without a picture: the test player gets there alone and in a team, and the same run comes out the same.

const TEMPLATES = path.resolve('games/templates'), made: string[] = []
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })
const label = (id: string) => JSON.parse(readFileSync(`games/parts/${id}/part.json`, 'utf8')) as Part

/** A copy of the shooter with these parts in it. The stage of the first one opens the first mission. */
function shooterWith(...ids: string[]) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ploot-part-')); made.push(dir)
  cpSync(path.join(TEMPLATES, 'fps'), dir, { recursive: true, filter: (f) => !f.endsWith('.md') })
  const file = path.join(dir, 'missions.js'), m = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  let code = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
  const put = (from: string | RegExp, to: string) => { const now = code.replace(from, () => to); expect(now, String(from)).not.toBe(code); code = now }
  for (const p of ids.map(label).reverse()) {
    for (const f of p.files) cpSync(`games/parts/${p.id}/${f}`, path.join(dir, f))
    m.params = { ...m.params, ...p.params }; m.dials.push(...p.dials); m.moments.push(...p.moments)
    for (const { add } of p.use) {
      if (add.startsWith('import ')) put(/^import .*$/m, `${code.match(/^import .*$/m)![0]}\n${add}`)
      else if (add.startsWith('export const KINDS')) put(/^export const KINDS = \{.*\}$/m, add.replace(/\{ (.*) \}/, (_, k) => `{ ${[k, code.match(/^export const KINDS = \{ (.*) \}$/m)?.[1]].filter(Boolean).join(', ')} }`))
      else put('    stages: [\n', `    stages: [\n      ${add},\n`)
    }
  }
  writeFileSync(file, code); writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m, null, 2))
  return { dir, /** For room-kit, which looks beside the templates. */ name: path.relative(TEMPLATES, dir) }
}
const heard = (ctx: any) => { const l: { at: number; key: string }[] = [], was = ctx.moment.bind(ctx); ctx.moment = (key: string, v?: unknown) => { l.push({ at: ctx.time.now, key }); return was(key, v) }; return l }

describe.each(['carry', 'charge'])('%s', (id) => {
  const p = label(id), copy = shooterWith(id)

  test('goes through the same checks as every game, and nothing hangs loose', async () => {
    expect(await scanSource(copy.dir)).toEqual([])
    const b = await bundle(copy.dir); expect('errors' in b ? b.errors : []).toEqual([])
    const m = readManifest(copy.dir); if ('error' in m) throw new Error(m.error)
    const code = readdirSync(copy.dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(path.join(copy.dir, f), 'utf8')).join('\n')
    for (const k of Object.keys(p.params)) expect(code, k).toContain(`num('${k}')`)
    for (const x of p.moments) expect(code, x.key).toContain(`moment('${x.key}'`)
  })

  test('alone: our test player does it, and the same run comes out the same twice', async () => {
    const play = async (seed: number, fps?: number) => {
      const g = await alone(await build(copy.name), { seed, fps, setup: { dials: { enemySkill: 0.15, spareLives: 5 } } }), l = heard(g.ctx), rows: string[] = []
      for (let i = 0; i < 100 && !l.some((x) => x.key === 'position-taken'); i++) { await g.run(1000); const q = g.ctx.player!; rows.push([q.position.x, q.position.z, q.health, g.ctx.run.score].map((v) => v.toFixed(3)).join()) }
      await g.run(1000)
      expect(g.errors).toEqual([])
      if (process.env.SHOW) console.log(id, seed, l.map((x) => `${x.at.toFixed(1)} ${x.key}`).join(', '))
      return { l, rows }
    }
    const one = await play(11), two = await play(11), other = await play(12)
    for (const { l } of [one, other]) { expect(l.map((x) => x.key)).toContain(p.prove); expect(l.filter((x) => x.key === p.prove)).toHaveLength(1); expect(l.at(-1)!.at).toBeLessThan(100) }
    expect(two.rows).toEqual(one.rows)
  }, 240_000)
})

// As a team: two people, one of them far away on a slow line, and two computers.
describe.each(['carry', 'charge'])('%s as a team', (id) => {
  const p = label(id), copy = shooterWith(id), of = (c: Chair) => c.ctx as any
  /** What every screen has to say the same about: who has it and where it lies, or how far the charge is. */
  const stands = (c: Chair) => { const s = of(c).room.state[id] as number[] | undefined; return s ? s.slice(0, 3).join() : '' }

  test('two people do it together: both screens go on at the same moment, and it counts once', async () => {
    const t = await table(copy.name, { kind: 'team', seed: 5, dials: { enemySkill: 0.1, enemyDamage: 0.3 } }), all = await t.match(2, (i) => ({ wire: { ping: i ? 180 : 50 } })), said = all.map((c) => heard(of(c))), pace = (c: Chair) => [of(c).player.walk, of(c).player.sprint], usual = all.map(pace)
    const taken = () => said.map((l) => l.some((x) => x.key === 'position-taken'))
    let off = 0, looks = 0
    for (let i = 0; i < 480 && !taken().every(Boolean); i++) { await t.run(250); const [a, b] = all.map(stands); looks++; if (a !== b) off++ }
    if (process.env.SHOW) console.log(id, 'team', said.map((l) => l.map((x) => `${x.at.toFixed(1)} ${x.key}`).join(', ')), `${off} of ${looks} looks differ`)
    expect(taken()).toEqual([true, true])
    expect(said.flat().filter((x) => x.key === p.prove), 'it counts for the one who did it').toHaveLength(1)
    expect(off / looks).toBeLessThan(0.1)
    await t.run(3000)
    expect(all.map(pace), 'nobody stays slow').toEqual(usual)
    expect(t.errors()).toEqual([]); t.close()
  }, 240_000)

  test('the one far away does it while the host stands still, and goes on when the host leaves in the middle of it', async () => {
    const t = await table(copy.name, { kind: 'team', seed: 8, dials: { enemySkill: 0.1, enemyDamage: 0.2, playerHealth: 300 } }), [a, b] = await t.match(2, (i) => ({ bot: i > 0, wire: { ping: i ? 180 : 50 } })) as [Chair, Chair], l = heard(of(b)), usual = of(b).player.walk
    expect([a.host, b.host]).toEqual([true, false])
    // He has the case, or the charge ticks.
    const busy = (c: Chair) => { const s = of(c).room.state[id]; return !!s && (id === 'carry' ? s[2] === b.seat : s[2] === 1) }
    let on = false; for (let i = 0; i < 400 && !on; i++) { await t.run(250); on = busy(a) && busy(b) }
    expect(on, 'he never got there').toBe(true)
    if (id === 'carry') expect(of(b).player.walk).toBeCloseTo(usual * 0.75)
    a.close()
    for (let i = 0; i < 400 && !l.some((x) => x.key === 'position-taken'); i++) await t.run(250)
    if (process.env.SHOW) console.log(id, 'host leaves', l.map((x) => `${x.at.toFixed(1)} ${x.key}`).join(', '))
    expect(b.host).toBe(true)
    expect(l.filter((x) => x.key === p.prove)).toHaveLength(1); expect(l.at(-1)!.key).toBe('position-taken'); expect(of(b).player.walk).toBe(usual)
    expect(t.errors()).toEqual([]); t.close()
  }, 240_000)
})

test('carry: whoever is hit hard or goes away leaves the case where he stood, and a friend can take it', async () => {
  const t = await table(shooterWith('carry').name, { kind: 'team', seed: 3, dials: { enemyCount: 0.5, enemyDamage: 0.2 } }), [a, b] = await t.match(2, { bot: false }) as [Chair, Chair], of = (c: Chair) => c.ctx as any
  const stand = (c: Chair, x: number, z: number) => of(c).player.teleport({ x, y: of(c).physics.groundAt(x, z, 1.4) + 0.02, z }), who = () => t.agree((c) => of(c).room.state.carry?.[2] ?? null, [a, b]), lies = () => of(a).room.state.carry.slice(3)
  stand(a, 3, 46); stand(b, -28, -19.4); await t.run(3000)
  expect(await who()).toBe(b.seat)
  stand(b, -27, -17); await t.run(1000); expect(await who(), 'a short way').toBe(b.seat)
  of(b).player.hurt(of(b).player.maxHealth * 0.4, { always: true }); await t.run(600)
  expect(await who()).toBe(-1); expect(Math.hypot(lies()[0] + 27, lies()[2] + 17)).toBeLessThan(1)
  await t.run(2000); expect(await who(), 'he takes it again').toBe(b.seat)
  b.close(); await t.run(8000)
  expect(of(a).room.state.carry[2]).toBe(-1)
  stand(a, lies()[0], lies()[2]); await t.run(1500); expect(of(a).room.state.carry[2]).toBe(a.seat)
  expect(t.errors()).toEqual([]); t.close()
}, 120_000)
