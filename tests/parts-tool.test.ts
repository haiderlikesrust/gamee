import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { BuildContext } from '../src/lib/server/ai/builder'
import { MOST_DIALS, MOST_MOMENTS, type TemplateId } from '../src/lib/types'
import { MANIFEST, sandbox } from './builder-helpers'

// The library of parts for the builder: its labels, parts.json, the protected files, and the tool that copies a part.
// With small made-up parts in a throwaway project folder. A take that is refused must leave every file as it was.

// No game is hidden today. The parts of the next one must not be shown before it is ready.
vi.mock('../src/lib/types', async (real) => ({ ...(await real<typeof import('../src/lib/types')>()), TEST_GAMES: ['gunrace'] }))

const root = sandbox({ PARTS: 'on' })
const L = await import('../src/lib/server/ai/parts')
const { bundle, readManifest, scanSource } = await import('../src/lib/server/ai/policy')
const { fileTool } = await import('../src/lib/server/ai/tools')
const { overLocks } = await import('../src/lib/server/ai/order-part')
const { copySource, snapshot } = await import('../src/lib/server/ai/versions')
const { templateDir } = await import('../src/lib/server/ai/templates')
const { manifestSchema, TEMPLATE_IDS } = await import('../src/lib/types')

const LIFT = `import { Vector3 } from '@ploot/engine'\nexport function lift(ctx) { const at = new Vector3(0, ctx.num('liftSlow'), 0); return () => { ctx.moment('lift-done'); return at } }\n`
const base = {
  id: 'lift', v: 1, name: 'Lift a stone', what: 'Pick up a stone and carry it to a place.', from: 'own', files: ['lift.js'], how: 'take', look: ['soft'], tried: ['fps'],
  needs: ['rules'], gives: ['stone'], holds: ['prompt'], params: { liftSlow: 0.75 },
  dials: [{ key: 'liftSlow', label: 'Speed with the stone', hint: '1 is as fast as without it.', min: 0.5, max: 1, step: 0.05 }],
  moments: [{ key: 'lift-done', label: 'a player brings the stone' }], prove: 'lift-done', points: { second: 5, run: 100 }, cost: 1, matches: true, touch: true,
  words: ['(?:carry|lift)(?:s|ing)? (?:a|the) stone'], use: [{ file: 'main.js', add: "import { lift } from './lift.js'", where: 'below the first import' }], close: [], mistakes: 'Do not add points of its own.',
}
const plain = { needs: [], gives: [], holds: [], params: {}, dials: [], moments: [], prove: null, points: { second: 0, run: 0 }, use: [], words: [], mistakes: '' }
function part(id: string, o: object = {}, files: Record<string, string> = {}, folder = id) {
  const dir = path.join(root, 'games/parts', folder)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'part.json'), JSON.stringify({ ...base, id, ...o }))
  for (const [f, text] of Object.entries(files)) writeFileSync(path.join(dir, f), text)
}
const RULES = { ...plain, name: 'The rules', what: 'How fast everything is in this game.', from: 'fps', how: 'set', files: ['rules.js'], gives: ['rules'] }
const ping = (name: string) => ({ [name]: 'export const ping = 1\n' })

let work: string, from: string
/** A new coin of the made-up shooter. `o.guard` is what a creator has locked. */
function game(o: { kind?: string; file?: string | null; readRoom?: number; guard?: BuildContext['ws']['guard']; settings?: object; manifest?: object } = {}): BuildContext {
  const dir = mkdtempSync(path.join(tmpdir(), 'ploot-parts-'))
  work = path.join(dir, 'work'); from = path.join(dir, 'from')
  copySource('games/templates/fps', from)
  const file = o.file === undefined ? L.partsFileFor('fps') : o.file
  if (file !== null) writeFileSync(path.join(from, 'parts.json'), file)
  if (o.manifest) writeFileSync(path.join(from, 'manifest.json'), JSON.stringify({ ...MANIFEST, ...o.manifest }))
  copySource(from, work)
  const original = manifestSchema.parse({ ...MANIFEST, ...o.manifest })
  return { game: { id: 'nobody', template: 'fps', second: null, settings: JSON.stringify(o.settings ?? {}) }, job: { kind: o.kind ?? 'milestone', milestone: 'core' }, from: 1, ws: { root: work, original, lockScoring: false, editOnly: false, readRoom: o.readRoom, guard: o.guard } } as unknown as BuildContext
}
const files = (dir = work) => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const f = path.join(e.parentPath, e.name); return [path.relative(dir, f).replaceAll('\\', '/'), readFileSync(f, 'utf8')] }))
const manifest = () => JSON.parse(readFileSync(path.join(work, 'manifest.json'), 'utf8')) as typeof MANIFEST & { dials: { key: string }[]; moments: { key: string }[] }
/** The take is refused with these words, and no file is different. */
async function refused(c: BuildContext, id: unknown, why: string | RegExp) {
  const before = files()
  await expect(L.partTool(c, { take: id })).rejects.toThrow(why)
  expect(files()).toEqual(before)
}

beforeEach(() => {
  vi.stubEnv('PARTS', 'on')
  rmSync(path.join(root, 'games/parts'), { recursive: true, force: true })
  part('lift', {}, { 'lift.js': LIFT })
  part('rules', RULES)
})
afterEach(() => { vi.unstubAllEnvs() })

describe('the labels', () => {
  test('are read, and a broken one is left out and named', () => {
    part('good', { ...plain, files: ['good.js'] }, ping('good.js'))
    const bad: [string, object][] = [
      ['out', { files: ['../main.js'] }], ['deep', { files: ['a/b.js'] }], ['main', { files: ['main.js'] }], ['upper', { files: ['MAIN.js'] }], ['data', { files: ['manifest.json'] }], ['full', { files: ['C:\\x.js'] }],
      ['nogame', { from: '../fps' }], ['noid', { id: 'other' }], ['own-hook', {}], ['words', { words: ['(((', 'stone'] }], ['always', { words: ['a*b*c*'] }], ['none', { files: [] }],
    ]
    for (const [id, o] of bad) part(id, o)
    mkdirSync(path.join(root, 'games/parts/empty')); writeFileSync(path.join(root, 'games/parts/note.txt'), 'x')
    expect(L.labels().map((p) => p.id)).toEqual(['good', 'lift', 'rules'])
    expect(L.labelFaults().map((f) => f.split(':')[0]).sort()).toEqual([...bad.map(([id]) => id), 'empty'].sort())
  })
  test('a project without parts has none', () => {
    rmSync(path.join(root, 'games/parts'), { recursive: true })
    expect([L.labels(), L.partsFileFor('fps')]).toEqual([[], null])
  })
})

describe('parts.json', () => {
  test('names the parts of the starting game, and only with the switch on', () => {
    expect(JSON.parse(L.partsFileFor('fps')!)).toEqual({ v: 1, parts: [{ id: 'rules', v: 1, files: ['rules.js'] }], fixed: [] })
    expect(L.partsFileFor('racer')).toBeNull()
    vi.stubEnv('PARTS', 'off')
    expect(L.partsFileFor('fps')).toBeNull()
    vi.stubEnv('PARTS', '')
    expect(L.partsFileFor('fps')).not.toBeNull()
  })
  test('a broken or hostile one counts as none, and nothing else happens', async () => {
    for (const file of ['', '[]', '{}', 'null', '{"v":2,"parts":[],"fixed":[]}', '{"v":1,"parts":[],"fixed":["../../x.js"]}', '{"v":1,"parts":[{"id":"../x","v":1,"files":[]}],"fixed":[]}', '{"v":1,"parts":[{"id":"x","v":1,"files":["/etc/a.js"]}],"fixed":[]}', `{"v":1,"parts":[],"fixed":[],"x":"${'a'.repeat(20_000)}"}`]) {
      const c = game({ file })
      expect([L.partsIn(work), L.partsPart(c), L.partTools(c), L.fixedProblem(from, work), L.fixedFile(from, 'main.js')], file.slice(0, 60)).toEqual([null, [], [], null, null])
      await refused(c, 'lift', 'There is no tool')
    }
  })
  test('a game from before gets nothing, and may have a file of this name of its own', () => {
    const c = game({ file: null })
    expect([L.partsPart(c), L.partTools(c), L.fixedProblem(from, work), L.fixedFile(from, 'parts.json')]).toEqual([[], [], null, null])
    expect(L.partsPart(game({ file: '{"wheels":4}' }))).toEqual([])
  })
  test('a part of its own is written down under a plain name', () => {
    game()
    L.noteOwnPart(work, 'Grappling hook!', ['hook.js']); L.noteOwnPart(work, 'Grappling hook!', ['hook.js']); L.noteOwnPart(work, 'x', ['../y.js'])
    expect(L.partsIn(work)!.parts.map((p) => p.id)).toEqual(['rules', 'own-grappling-hook'])
    expect(L.fixedProblem(from, work)).toBeNull()
  })
})

describe('protected files', () => {
  const fixed = '{"v":1,"parts":[{"id":"rules","v":1,"files":["rules.js"]}],"fixed":["rules.js"]}'
  test('are refused by name, in every spelling', () => {
    game({ file: fixed })
    for (const f of ['rules.js', 'Rules.js', 'parts.json', 'PARTS.json']) expect(L.fixedFile(from, f), f).toMatch(/protected|kept by/)
    for (const f of ['main.js', 'x/rules.js', 'rules2.js', 'manifest.json']) expect(L.fixedFile(from, f), f).toBeNull()
  })
  test('the tools of the builder refuse them through the hook', async () => {
    const c = game({ file: fixed })
    c.ws.guard = (now) => (now.file ? L.fixedFile(from, now.file) : null)
    for (const [name, args] of [['write_file', { path: './rules.js', content: '' }], ['edit_file', { path: 'rules.js', old: '3', new: '9' }], ['delete_file', { path: 'rules.js' }], ['write_file', { path: 'parts.json', content: '{}' }], ['delete_file', { path: 'parts.json' }]] as const) {
      const before = files()
      await expect(fileTool(c.ws, name, args), name).rejects.toThrow(/protected|kept by/)
      expect(files()).toEqual(before)
    }
    // The tool part itself can write its own file.
    await L.partTool(c, { take: 'lift' })
    expect(L.fixedProblem(from, work)).toBeNull()
  })
  test('a change is found when the job ends, whatever made it', () => {
    game({ file: fixed })
    expect(L.fixedProblem(from, work)).toBeNull()
    writeFileSync(path.join(work, 'rules.js'), 'export const speed = 30\n')
    expect(L.fixedProblem(from, work)).toContain('rules.js is a protected file')
    rmSync(path.join(work, 'rules.js'))
    expect(L.fixedProblem(from, work)).toContain('rules.js is a protected file')
    for (const file of [null, '{}', '{"v":1,"parts":[{"id":"rules","v":1,"files":["rules.js"]}],"fixed":[]}', '{"v":1,"parts":[],"fixed":["rules.js"]}']) {
      game({ file: fixed })
      if (file === null) rmSync(path.join(work, 'parts.json')); else writeFileSync(path.join(work, 'parts.json'), file)
      expect(L.fixedProblem(from, work), String(file)).toContain('parts.json is not as it was')
    }
  })
  test('stay protected when the switch is off, and the builder still hears of them', () => {
    const c = game({ file: fixed })
    vi.stubEnv('PARTS', 'off')
    writeFileSync(path.join(work, 'rules.js'), '')
    expect(L.fixedProblem(from, work)).toContain('rules.js')
    expect(L.partTools(c)).toEqual([])
    expect(L.partsPart(c).join()).toMatch(/^# Protected files\n[^]*rules\.js/)
    expect(L.partsPart(c).join()).not.toContain('part({')
  })
})

describe('take', () => {
  test('copies the files, adds numbers and moments, and the game bundles once it is connected', async () => {
    const c = game(), said = await L.partTool(c, { take: 'lift' })
    for (const x of ['Taken: lift', 'param liftSlow', 'dial liftSlow', 'moment lift-done', "import { lift } from './lift.js'", 'below the first import', 'Do not add points', 'bot(ctx)']) expect(said).toContain(x)
    expect(files()['lift.js']).toBe(LIFT)
    const m = manifest()
    expect([m.params, m.dials.map((d) => d.key), m.moments.map((x) => x.key), m.scoring]).toEqual([{ ...MANIFEST.params, liftSlow: 0.75 }, ['liftSlow'], ['lift-done'], { label: 'Score', maxPerSecond: 105, maxPerRun: 50_100 }])
    expect(L.partsIn(work)!.parts).toEqual([{ id: 'rules', v: 1, files: ['rules.js'] }, { id: 'lift', v: 1, files: ['lift.js'] }])
    await fileTool(c.ws, 'edit_file', { path: 'main.js', old: "import { speed } from './rules.js'", new: "import { speed } from './rules.js'\nimport { lift } from './lift.js'" })
    await fileTool(c.ws, 'edit_file', { path: 'main.js', old: 'defineGame({ speed })', new: 'defineGame({ speed, startRun: (ctx) => lift(ctx)() })' })
    expect(await scanSource(work)).toEqual([])
    const b = await bundle(work)
    expect('code' in b && b.code).toContain('lift-done')
    await refused(c, 'lift', 'in this game already')
  })
  test('a part from the folder of another game is copied from there', async () => {
    part('speeds', { ...plain, from: 'fps', files: ['rules.js'] })
    const c = game()
    rmSync(path.join(work, 'rules.js'))
    await L.partTool(c, { take: 'speeds' })
    expect(files()['rules.js']).toBe('export const speed = 3\n')
  })
  test('is refused where it does not fit, and changes nothing', async () => {
    part('far', { ...plain, tried: ['racer'], files: ['far.js'] }, ping('far.js'))
    part('real', { ...plain, look: ['real'], files: ['real.js'] }, ping('real.js'))
    part('lacks', { ...plain, needs: ['a moon'], files: ['lacks.js'] }, ping('lacks.js'))
    part('bell', { ...plain, holds: ['prompt'], files: ['bell.js'] }, ping('bell.js'))
    part('call', { ...plain, from: 'engine', how: 'engine', files: [] })
    part('gone', { ...plain, files: ['gone.js'] })
    part('net', { ...plain, files: ['net.js'] }, { 'net.js': "fetch('https://example.com')\n" })
    const c = game()
    await L.partTool(c, { take: 'lift' })
    await refused(c, 'bell', 'does not go together with “lift a stone”')
    await refused(c, 'far', /does not work in the shooter/)
    await refused(c, 'real', 'another look')
    await refused(c, 'lacks', 'a moon')
    await refused(c, 'rules', 'in this game already')
    await refused(c, 'call', 'nothing to copy')
    await refused(c, 'gone', 'missing on our side')
    await refused(c, 'net', 'breaks a rule for games')
  })
  test('never writes over a file, also with other letters', async () => {
    const c = game()
    writeFileSync(path.join(work, 'Lift.js'), 'export const mine = 1\n')
    await refused(c, 'lift', 'has a file called lift.js already')
  })
  test('takes only ids from the library, never a path', async () => {
    const c = game()
    for (const id of ['../rules', '..', 'lift/../lift', 'lift.js', '../../templates/fps', 'C:\\lift', '__proto__', 'constructor', 'lift\u0000']) await refused(c, id, 'There is no part')
    for (const args of [{}, { take: 5 }, { take: ' ' }, { take: ['lift'] }, { take: 'lift', show: 'lift' }]) { const before = files(); await expect(L.partTool(c, args)).rejects.toThrow('exactly one of'); expect(files()).toEqual(before) }
    // A model that fills in every field means the one that says something.
    expect(await L.partTool(c, { find: '', show: '', take: 'lift' })).toContain('Taken')
  })
  test('keeps to 40 files and 400 KB', async () => {
    const c = game(), n = Object.keys(files()).length
    for (let i = 0; i < 40 - n; i++) writeFileSync(path.join(work, `f${i}.js`), '')
    await refused(c, 'lift', 'at most 40 files')
    rmSync(path.join(work, 'f0.js'))
    writeFileSync(path.join(work, 'f1.js'), `//${'a'.repeat(400 * 1024 - 1000)}`)
    await refused(c, 'lift', 'at most 400 KB')
    writeFileSync(path.join(work, 'f1.js'), '')
    await L.partTool(c, { take: 'lift' })
    expect(Object.keys(files())).toHaveLength(40)
  })
  test('goes over no lock of the creator', async () => {
    const lock = (on: string, key?: string) => { const c = game(), before = snapshot(from); c.ws.guard = (now) => overLocks({ locks: [{ id: 'l', on, key }] as never, before }, { ...(now.manifest && { manifest: now.manifest }), ...(now.file && { files: { ...before.files, [now.file]: '' } }) }); return c }
    await refused(lock('points'), 'lift', 'The creator has locked')
    await refused({ ...game({ guard: (now) => (now.file === 'lift.js' ? 'The creator has locked the file lift.js.' : null) }) }, 'lift', 'locked the file lift.js')
    await L.partTool(lock('colours'), { take: 'lift' })
    expect(files()['lift.js']).toBe(LIFT)
  })
  test('a number of the game stays as it is, and something else of that name is not touched', async () => {
    await L.partTool(game({ manifest: { params: { ...MANIFEST.params, liftSlow: 0.6 } } }), { take: 'lift' })
    expect(manifest().params).toMatchObject({ liftSlow: 0.6 })
    await refused(game({ manifest: { params: { ...MANIFEST.params, liftSlow: 'often' } } }), 'lift', 'something else called liftSlow')
  })
  test('full lists: a dial is left out, a moment is not', async () => {
    const dials = Array.from({ length: MOST_DIALS }, (_, i) => ({ key: `d${i}`, label: `Dial ${i}`, min: 0, max: 2, step: 1 }))
    await L.partTool(game({ manifest: { dials } }), { take: 'lift' })
    expect(manifest().dials).toHaveLength(MOST_DIALS)
    expect(manifest().params).toMatchObject({ liftSlow: 0.75 })
    await refused(game({ manifest: { moments: Array.from({ length: MOST_MOMENTS }, (_, i) => ({ key: `m${i}`, label: `thing ${i} happens` })) } }), 'lift', `${MOST_MOMENTS} are possible`)
  })
  test('deleting and taking again does not raise the limits for points twice', async () => {
    const c = game()
    for (let i = 0; i < 3; i++) { await L.partTool(c, { take: 'lift' }); rmSync(path.join(work, 'lift.js')) }
    expect(manifest().scoring).toEqual({ label: 'Score', maxPerSecond: 105, maxPerRun: 50_100 })
    expect(L.partsIn(work)!.parts.map((p) => p.id)).toEqual(['rules', 'lift'])
  })
  test('a broken manifest is said, not repaired', async () => {
    const c = game()
    writeFileSync(path.join(work, 'manifest.json'), '{')
    await refused(c, 'lift', 'Repair manifest.json first')
  })
  test('a part that cannot be played together stays out of a game that is', async () => {
    part('alone', { ...plain, matches: false, files: ['alone.js'] }, ping('alone.js'))
    const rooms = [{ way: 'team', most: 4, line: 'Up to {n} play together.', bots: true }]
    await refused(game({ manifest: { rooms }, settings: { together: { way: 'team' } } }), 'alone', 'works alone only')
    expect(await L.partTool(game({ manifest: { rooms } }), { take: 'alone' })).toContain('Taken')
  })
  test('is not there in a repair and without the switch', async () => {
    const c = game({ kind: 'autofix' })
    expect([L.partTools(c), L.partsPart(c)]).toEqual([[], []])
    await refused(c, 'lift', 'There is no tool')
    const d = game()
    expect(L.partTools(d)).toHaveLength(1)
    vi.stubEnv('PARTS', 'off')
    expect([L.partTools(d), L.partsPart(d)]).toEqual([[], []])
    await refused(d, 'lift', 'There is no tool')
  })
})

describe('find and show', () => {
  test('find names what fits and why the rest does not', async () => {
    part('far', { ...plain, name: 'A far moon', what: 'A moon that can be carried away.', tried: ['racer'], files: ['far.js'] }, ping('far.js'))
    const c = game()
    expect(await L.partTool(c, { find: 'carrying a stone' })).toMatch(/^- lift: .*Ready to take\.\n- far: .*This one has it/)
    expect(await L.partTool(c, { find: 'speed, fast' })).toContain('It is in this game')
    expect(await L.partTool(c, { find: 'submarine' })).toContain('No part does this')
    expect((await L.partTool(c, { find: '' })).split('\n')).toHaveLength(3)
    for (let i = 0; i < 40; i++) part(`many-${i}`, { ...plain, files: [`many${i}.js`] })
    expect((await L.partTool(c, { find: 'stone' })).length).toBeLessThanOrEqual(1500)
  })
  test('show gives label and code within its limit, paid from what the job may read', async () => {
    const c = game({ readRoom: 5000 }), text = await L.partTool(c, { show: 'lift' })
    expect(text).toContain(LIFT.trim())
    expect(c.ws.readRoom).toBe(5000 - text.length)
    part('long', { ...plain, files: ['long.js'] }, { 'long.js': 'export const a = 1 // some words\n'.repeat(2000) })
    expect((await L.partTool(game(), { show: 'long' })).length).toBeLessThanOrEqual(12_000)
    const d = game({ readRoom: 1000 }), cut = await L.partTool(d, { show: 'long' })
    expect(cut.length).toBeLessThanOrEqual(1000)
    expect(cut).toContain('[cut, ')
    await expect(L.partTool(game({ readRoom: 50 }), { show: 'lift' })).rejects.toThrow('Not read')
    const set = await L.partTool(game(), { show: 'rules' })
    expect(set).toContain('Read it there with read_file')
    expect(set).not.toContain('export const speed')
  })
  test('parts of a game that is still hidden are not shown', async () => {
    part('gun', { ...plain, name: 'Gun on the car', tried: ['gunrace'], from: 'gunrace', how: 'set', files: ['gun.js'] })
    const c = game()
    expect(await L.partTool(c, { find: '' })).not.toContain('gun')
    await refused(c, 'gun', 'There is no part')
    vi.stubEnv('PLOOT_TEST_GAMES', 'gunrace')
    expect(await L.partTool(c, { find: '' })).toContain('- gun ')
  })
})

test('the task: what is there, what can be taken, what is protected, in at most 1,800 letters', () => {
  const c = game({ file: '{"v":1,"parts":[{"id":"rules","v":1,"files":["rules.js"]},{"id":"own-hook","v":1,"files":["hook.js"]}],"fixed":["rules.js"]}' }), [text, ...more] = L.partsPart(c)
  expect(more).toEqual([])
  for (const x of ['- lift: Pick up', '- rules (rules.js): How fast', 'Made for this game: hook.js.', 'Protected files, nobody can change or delete them: rules.js.']) expect(text).toContain(x)
  for (let i = 0; i < 40; i++) part(`many-${i}`, { ...plain, files: [`many${i}.js`], what: 'Something long. '.repeat(15) })
  const full = L.partsPart(c)[0]!
  expect(full.length).toBeLessThanOrEqual(1800)
  expect(full).toContain('There are more')
  expect(full).toContain('Protected files')
})

describe('the real library', () => {
  const repo = path.resolve(import.meta.dirname, '..')
  beforeEach(() => { process.chdir(repo); vi.stubEnv('PLOOT_TEST_GAMES', 'gunrace') })
  afterEach(() => { process.chdir(root) })
  const real = (t: TemplateId): BuildContext => {
    const file = L.partsFileFor(t)
    work = mkdtempSync(path.join(tmpdir(), 'ploot-parts-real-'))
    copySource(templateDir(t), work)
    writeFileSync(path.join(work, 'parts.json'), file ?? '{"v":1,"parts":[],"fixed":[]}')
    const read = readManifest(work)
    if ('error' in read) throw new Error(read.error)
    return { game: { id: 'nobody', template: t, second: null, settings: '{}' }, job: { kind: 'milestone', milestone: 'core' }, from: 1, ws: { root: work, original: read.manifest, lockScoring: false, editOnly: false } } as unknown as BuildContext
  }
  test('has no broken label', () => { expect(L.labelFaults()).toEqual([]) })
  test('every part that can be taken is taken, by itself and beside the others, where it was tried', async () => {
    for (const p of L.labels().filter((x) => x.how === 'take')) for (const t of p.tried) {
      const c = real(t)
      expect(await L.partTool(c, { take: p.id }), `${p.id} in ${t}`).toContain(`Taken: ${p.id}`)
      expect(await scanSource(work), `${p.id} in ${t}`).toEqual([])
    }
    for (const t of TEMPLATE_IDS) {
      const c = L.labels().some((p) => p.how === 'take' && p.tried.includes(t)) ? real(t) : null
      for (const p of L.labels()) if (c && p.how === 'take' && p.tried.includes(t)) expect(await L.partTool(c, { take: p.id }), `${p.id} in ${t}`).toContain('Taken')
    }
  })
  test('parts.json and the task are small, and the race keeps its protected files', () => {
    for (const t of ['fps', 'motorsport', 'gunrace'] as const) {
      const file = L.partsFileFor(t)
      expect(file?.length ?? 0, t).toBeLessThan(800)
      expect((L.partsPart(real(t))[0] ?? '').length, t).toBeLessThanOrEqual(1800)
    }
    const race = ['craft.js', 'car.js', 'tune.js', 'contact.js', 'race.js', 'net.js', 'unseen.js']
    expect(JSON.parse(L.partsFileFor('motorsport')!).fixed).toEqual(race)
    expect(JSON.parse(L.partsFileFor('gunrace')!).fixed).toEqual(expect.arrayContaining(race))
  })
})
