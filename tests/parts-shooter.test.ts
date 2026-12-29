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

describe.each(['carry'])('%s', (id) => {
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
