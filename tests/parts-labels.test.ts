import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import type { Part } from '../src/lib/parts'
import type { TemplateId } from '../src/lib/types'
import { guidePage, pagesFor, templateGuide } from '../src/lib/server/ai/guides'
import { bundle, readManifest, scanSource } from '../src/lib/server/ai/policy'
import { alone, build } from './room-kit'

// A label that is wrong sends the builder after something that is not there. So everything a label names has to exist, and
// what the guide for a new part shows has to work the way it stands there.

const text = (f: string) => readFileSync(f, 'utf8').replaceAll('\r\n', '\n')
const ids = readdirSync('games/parts', { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
const labels = ids.map((id) => JSON.parse(text(`games/parts/${id}/part.json`)) as Part)
const folder = (p: Part) => (p.from === 'own' ? `games/parts/${p.id}` : `games/templates/${p.from}`)
const codeIn = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => text(`${dir}/${f}`)).join('\n')
const manifest = (t: string) => JSON.parse(text(`games/templates/${t}/manifest.json`)) as { params: object; dials: { key: string }[]; moments: { key: string }[] }
/** Files that every race is judged by. Their labels have to say that they stay as they are. */
const FIXED = ['craft.js', 'car.js', 'tune.js', 'contact.js', 'race.js', 'net.js', 'unseen.js', 'cargun.js', 'hunt.js']

test('the library has what was planned', () => {
  expect(ids).toEqual(expect.arrayContaining(['carry', 'charge', 'car-gun', 'player', 'guns', 'enemies', 'missions', 'supplies', 'score', 'town', 'versus', 'race-car', 'race-rules', 'coast', 'race-view', 'race-sound', 'coin-paint']))
  expect(labels.map((p) => p.id)).toEqual(ids)
})

describe.each(labels.map((p) => [p.id, p] as const))('%s', (_, p) => {
  // The guns of the car came in with a change of their own.
  test.skipIf(p.id === 'car-gun' && !existsSync('games/templates/gunrace/cargun.js'))('names only files, numbers and moments that exist', () => {
    const code = p.files.map((f) => { expect(existsSync(`${folder(p)}/${f}`), f).toBe(true); return text(`${folder(p)}/${f}`) }).join('\n')
    const all = p.from === 'own' ? code : codeIn(folder(p))
    expect(Object.keys(p.params).filter((k) => !new RegExp(`['"]${k}['"]|params\\.${k}\\b`).test(all))).toEqual([])
    for (const d of p.dials) expect(p.params, d.key).toHaveProperty(d.key)
    // A set works through main.js, so its moments may be called there.
    expect(p.moments.filter((m) => !all.includes(`moment('${m.key}'`)).map((m) => m.key)).toEqual([])
    if (p.prove) expect(p.moments.map((m) => m.key)).toContain(p.prove)
    if (p.from !== 'own') {
      const m = manifest(p.from)
      for (const [k, v] of Object.entries(p.params)) expect(m.params, k).toHaveProperty(k, v)
      for (const x of p.moments) expect(m.moments.map((q) => q.key)).toContain(x.key)
      for (const u of p.use) expect(text(`${folder(p)}/${u.file}`).includes(u.add), u.add).toBe(true)
    }
    for (const f of p.files.filter((x) => FIXED.includes(x))) expect(p.mistakes, `${f} is fixed`).toMatch(/fixed/)
  })

  test('is short, and speaks of parts that are there', () => {
    expect(`${p.id}${p.how === 'set' ? ` (${p.files.join(' ')})` : ''}: ${p.what}`.length).toBeLessThanOrEqual(110)
    for (const c of p.close) expect(ids, c).toContain(c)
    // What it needs is given by the other parts of the games it was tried in.
    for (const t of p.tried) { const given = labels.filter((q) => q.id !== p.id && (q.how === 'set' ? q.tried : []).includes(t)).flatMap((q) => q.gives); for (const n of p.needs) expect(given, `${n} in ${t}`).toContain(n) }
    for (const w of p.words) expect(new RegExp(w).test(''), w).toBe(false)
    expect(JSON.stringify(p)).not.toMatch(/[–—]/)
  })
})

test('only one part of a game holds the player, the map or a key', () => {
  for (const t of ['fps', 'motorsport', 'gunrace']) { const held = labels.filter((p) => p.how === 'set' && (p.tried as string[]).includes(t)).flatMap((p) => p.holds); expect(held.filter((h, i) => held.indexOf(h) !== i), t).toEqual([]) }
})

test('words find what a creator writes, and leave the rest alone', () => {
  const found = (s: string) => labels.filter((p) => p.words.some((w) => new RegExp(`(?<![a-z0-9])(?:${w})(?![a-z0-9])`, 'i').test(s))).map((p) => p.id)
  for (const [s, want] of [
    ['a shooter where you carry a case to the truck', ['carry']], ['steal the briefcase and run', ['carry']], ['deliver the secret package', ['carry']],
    ['plant a bomb and get out', ['charge']], ['place explosives', ['charge']], ['blow up the radio tower', ['charge']], ['bring the intel home, then plant the charge', ['carry', 'charge']],
    ['a realistic race with cars that shoot from the bonnet', ['car-gun']], ['shoot from the car', ['car-gun']], ['cars with machine guns', ['car-gun']], ['an armed race', ['car-gun']], ['weaponized cars', ['car-gun']],
    ['a normal shooter in a town', []], ['in case you die you start again', []], ['players carry on after the win', []], ['the graphics should blow up the internet', []], ['a race car game', []], ['shoot at cars', []], ['get out of the car and run', []],
  ] as const) expect(found(s).sort(), s).toEqual([...want])
})

describe('the guide for a new part', () => {
  const guide = text('games/docs/new-part.md'), blocks = [...guide.matchAll(/```(js|json)\n([\s\S]*?)```/g)].map((m) => m[2]!), made: string[] = []
  afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })

  test('is short, can be read in every look, and stands in no list', () => {
    expect(guide.length).toBeLessThanOrEqual(6000)
    for (const look of ['real', 'soft', 'blocky'] as const) expect(guidePage('new-part', look)).toHaveProperty('text')
    // The job for a missing part gets it with its task. In the list it would change what every other game reads.
    for (const t of readdirSync('games/templates')) for (const small of [true, false]) expect(pagesFor(templateGuide(t as TemplateId), small).more, t).not.toContain('new-part')
    expect((guidePage('nothing', 'real') as { names: string[] }).names).not.toContain('new-part')
    // Parts it sends the reader to.
    for (const [, id] of guide.matchAll(/part\(\{ show: "([\w-]+)" \}\)/g)) expect(ids).toContain(id)
  })

  test('its example works in a real game the way it stands there: scanned, bundled, reached in 15 seconds, twice the same', async () => {
    const [part, lines, adds] = blocks as [string, string, string], root = path.resolve('games/templates'), dir = mkdtempSync(path.join(tmpdir(), 'ploot-guide-')); made.push(dir)
    cpSync(path.join(root, 'fps'), dir, { recursive: true, filter: (f) => !f.endsWith('.md') })
    const step = (name: string) => lines.match(new RegExp(`// ${name}[^\\n]*\\n([\\s\\S]*?)(?=\\n//|\\n?$)`))![1]!.trim(), add = JSON.parse(adds)
    let main = text(path.join(dir, 'main.js'))
    const after = (line: RegExp, what: string) => { const m = main.match(line); if (!m) throw new Error(String(line)); main = main.replace(m[0], () => `${m[0]}\n${what}\n`) }
    after(/^import \{ createVersus.*$/m, step('top'))
    after(/^ {4}place = Object\.assign.*$/m, step('setup'))
    after(/^ {4}player = createPlayer.*$/m, step('startRun'))
    after(/^ {4}operation\.update\(dt\).*$/m, step('update'))
    main = main.replace('  bot() {', () => `  bot(ctx) {\n${step('bot')}\n`)
    writeFileSync(path.join(dir, 'main.js'), main); writeFileSync(path.join(dir, 'pads.js'), part)
    const m = JSON.parse(text(path.join(dir, 'manifest.json')))
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...m, params: { ...m.params, ...add.params }, dials: [...m.dials, ...add.dials], moments: [...m.moments, ...add.moments] }))

    expect(await scanSource(dir)).toEqual([])
    const b = await bundle(dir); expect('errors' in b ? b.errors : []).toEqual([])
    expect(readManifest(dir)).not.toHaveProperty('error')
    const play = async () => {
      const g = await alone(await build(path.relative(root, dir)), { seed: 4 }), rung: number[] = [], was = g.ctx.moment.bind(g.ctx); let high = 0
      g.ctx.moment = ((k: string, v?: unknown) => { if (k === 'pad-used') rung.push(g.ctx.time.now); return (was as (k: string, v?: unknown) => unknown)(k, v) }) as typeof g.ctx.moment
      const rows: string[] = []; for (let i = 0; i < 150; i++) { await g.run(100); const q = g.ctx.player?.position; if (!q) continue; high = Math.max(high, q.y); if (i % 10 === 0) rows.push([q.x, q.y, q.z, g.ctx.run.score].map((v) => v.toFixed(3)).join()) }
      if (process.env.SHOW) console.log('pad at', rung, 'high', high)
      expect(g.errors).toEqual([]); return { rung, high, rows }
    }
    const one = await play(), two = await play()
    expect(one.rung.length).toBeGreaterThan(0); expect(one.rung[0]).toBeLessThan(15); expect(one.high).toBeGreaterThan(1.9)
    expect(two).toEqual(one)
  }, 120_000)
})
