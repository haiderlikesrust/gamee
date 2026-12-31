import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { manifestSchema, TEMPLATE_IDS, type Manifest } from '../src/lib/types'
import { ECONOMY, MANIFEST, sandbox } from './builder-helpers'

// Whether a game really does what its manifest says, and what the creator's rules count on.

const project = process.cwd()
const root = sandbox({ AI_MODE: 'demo' })
const W = await import('../src/lib/server/ai/wiring')
const D = await import('../src/lib/server/db')
const { checkManifest } = await import('../src/lib/server/ai/tools')

const made = (o: Partial<Manifest> = {}) => manifestSchema.parse({ ...MANIFEST, ...o })
const dial = (key: string, min = 1, max = 6) => ({ key, label: 'Speed', hint: '', min, max, step: 1 })
const place = (id: string, at: string, title = 'Card stand') => ({ id, place: at as 'world', title, line: '' })
const about = async (o: Partial<Manifest>, code: string) => W.unwired(made(o), await W.plainCode(code))

describe('what the manifest says has to be in the code', () => {
  test.each([
    `const s = ctx.num('enemySpeed')`, `const s = ctx.num("enemySpeed", 3)`, `const s = ctx.params.enemySpeed`, `const { enemySpeed } = ctx.params`, `const s = params['enemySpeed']`,
    `const read = (k) => ctx.num(k); read('enemySpeed')`,
  ])('a dial read like this counts: %s', async (code) => expect(await about({ dials: [dial('enemySpeed')] }, code)).toEqual([]))
  test.each([
    [`// ctx.num('enemySpeed')`, 'turns nothing'], [`const s = 3`, 'turns nothing'],
  ])('a dial that is only talked about does not: %s', async (code, why) => expect(String(await about({ dials: [dial('enemySpeed')] }, code))).toContain(why))
  test('a dial starts inside its range, from a number in params, and once', async () => {
    const code = `ctx.num('enemySpeed'); ctx.num('showTips'); ctx.num('nothing')`
    expect(String(await about({ dials: [dial('enemySpeed', 4, 9)] }, code))).toContain('must be inside that')
    expect(String(await about({ dials: [dial('showTips'), dial('nothing')] }, code))).toMatch(/"showTips" needs a number.*"nothing" needs a number/)
    expect(String(await about({ dials: [dial('enemySpeed'), dial('enemySpeed')] }, code))).toContain('twice')
  })
  test('a moment has to be called, also through a variable, and none may be called that players cannot read', async () => {
    const moments = [{ key: 'boss-beaten', label: 'a boss is beaten' }]
    expect(await about({ moments }, `ctx.moment('boss-beaten')`)).toEqual([])
    expect(await about({ moments }, `const done = 'boss-beaten'; ctx.moment(done)`)).toEqual([])
    expect(String(await about({ moments }, `// ctx.moment('boss-beaten')`))).toContain('never happens')
    expect(String(await about({}, `ctx.moment('lap-done')`))).toContain('moments does not list it')
  })
  test('pack places: a stand and a moment need code, the menu and the shop do not, and titles stay plain', async () => {
    expect(await about({ packs: [place('a', 'menu'), place('b', 'shop')] }, '')).toEqual([])
    expect(await about({ packs: [place('a', 'world'), place('b', 'moment')] }, `ctx.spot('a', { at: [0, 0, 0] }); ctx.offerPack('b')`)).toEqual([])
    const none = await about({ packs: [place('a', 'world'), place('b', 'moment')] }, '')
    expect(none).toEqual([expect.stringContaining("ctx.spot('a'"), expect.stringContaining("ctx.offerPack('b')")])
    expect(String(await about({}, `ctx.offerPack('c')`))).toContain('packs does not list it')
    for (const title of ['Win big', 'Pikachu packs', 'Only $25']) expect(await about({ packs: [place('a', 'menu', title)] }, ''), title).toHaveLength(1)
    expect(() => checkManifest({ root, original: made(), lockScoring: false, editOnly: false }, JSON.stringify(made({ packs: [place('a', 'menu', 'Win big')] })))).toThrow('packs, "a"')
  })
  test('every template on disk keeps its word', async () => {
    let seen = 0
    for (const id of TEMPLATE_IDS) {
      const dir = path.join(project, 'games/templates', id)
      let m: Manifest
      try { m = manifestSchema.parse(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))) } catch { continue }
      const { listFiles } = await import('../src/lib/server/ai/policy')
      const code = (await Promise.all(listFiles(dir).filter((f) => f.path.endsWith('.js')).map((f) => W.plainCode(readFileSync(path.join(dir, f.path), 'utf8'))))).join('\n')
      expect(W.unwired(m, code), id).toEqual([])
      // Every kind of animal in the hunt brings a dial and moments of its own.
      // The race has three for now: its road, its cars and its points are the same for everybody, and more dials come later. The armed race adds three for its guns.
      expect([m.dials.length >= (id === 'motorsport' || id === 'bikerace' ? 3 : id === 'boatrace' || id === 'planerace' ? 4 : id === 'gunrace' ? 6 : 8) && m.dials.length <= (id === 'hunt' ? 24 : 14), m.moments.length >= 6 && m.moments.length <= (id === 'hunt' ? 40 : 20)], id).toEqual([true, true])
      for (const d of m.dials) expect(d.label, `${id} ${d.key}`).not.toMatch(/[A-Z][a-z]+[A-Z]|_|\bfov\b|hitbox|spawn/)
      seen++
    }
    expect(seen).toBeGreaterThanOrEqual(4)
  })
})

describe('what a build may not drop', () => {
  const rule = (id: string, when: object, then: object) => ({ id, on: true, when, who: {}, then: [then], limit: { times: 1, per: 'run' } })
  const publish = (n: number, m: Manifest, code: string) => {
    const dir = path.join(root, 'data/games/g', `v${n}`)
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m)); writeFileSync(path.join(dir, 'main.js'), code)
  }
  const moments = [{ key: 'boss-beaten', label: 'a boss is beaten' }, { key: 'lap-done', label: 'a lap is done' }]
  const live = made({ moments, dials: [dial('enemySpeed'), dial('waveSize')] })
  const economy = { ...ECONOMY, rules: [rule('one', { on: 'moment', key: 'boss-beaten' }, { do: 'points', points: 5 }), rule('two', { on: 'start' }, { do: 'words', text: 'a whale swims by' }), rule('new', { on: 'words', text: 'it snows' }, { do: 'points', points: 5 })] }

  test('a moment, a hook and a dial that the creator uses', () => {
    D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, settings, creator, treasury, target_usd, created_at, version_n)
           VALUES('g','g','live','p','fps','claude','N','SYM','','/x.png',?,?,'c','t',1,1,1)`, JSON.stringify(economy), JSON.stringify({ dials: { enemySpeed: 4 } }))
    publish(1, live, `ctx.onRule('two',()=>{})`)
    expect(W.droppedBy('g', live, `ctx.onRule('two',()=>{})`)).toEqual([])
    // What nobody uses may go.
    expect(W.droppedBy('g', { ...live, moments: moments.slice(0, 1), dials: [dial('enemySpeed')] }, `ctx.onRule('two',()=>{})`)).toEqual([])
    expect(W.droppedBy('g', { ...live, without: ['weather', 'speed'] }, `ctx.onRule('two',()=>{})`)).toEqual([])
    D.run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify({ ...economy, rules: [...economy.rules, rule('rain', { on: 'start' }, { do: 'look', weather: 'rain' })] }), 'g')
    expect(W.droppedBy('g', { ...live, without: ['weather', 'speed'] }, `ctx.onRule('two',()=>{})`)).toEqual([expect.stringContaining('lists "weather" in without')])
    D.run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify(economy), 'g')
    const out = W.droppedBy('g', { ...live, moments: [], dials: [] }, '')
    expect(out).toEqual([expect.stringContaining('"boss-beaten"'), expect.stringContaining("ctx.onRule('two')"), expect.stringContaining('dial "enemySpeed"')])
  })
  test('a rule waits until both halves are there', () => {
    const rules = [rule('r', { on: 'words', text: 'it snows' }, { do: 'words', text: 'penguins dance' })] as unknown as typeof ECONOMY.rules
    const both = [{ key: 'rule-r' }]
    expect(W.lackingFor(rules, [], new Set()).get('r')).toEqual({ moment: 'rule-r', hook: true })
    expect(W.lackingFor(rules, both, new Set()).get('r')).toEqual({ moment: null, hook: true })
    expect(W.lackingFor(rules, both, new Set(['r'])).size).toBe(0)
  })
})
