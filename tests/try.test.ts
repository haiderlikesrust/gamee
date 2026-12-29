import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, describe, expect, test } from 'vitest'
import { blankForm, readSaved } from '../src/app/create/form'
import { GET } from '../src/app/api/play/try/[kind]/[build]/[...path]/route'
import { buy, earned, earnLine, fillFor, firstPurse, playerOf, PRACTICE, priceFor, suggestedRules, tierOf, use, type TryGame } from '../src/lib/try'
import { sellsNothing } from '../src/lib/base-limits'
import { blankEconomy } from '../src/lib/rules'
import { ENGINE_FILES, TEMPLATES, TEMPLATE_IDS, type TemplateId } from '../src/lib/types'
import { kit, wallet } from './kit'

// The base games as something to play: the list, the files of /try/<kind>, its practice coins and the clips.

const k = await kit('try')
const D = await import('../src/lib/server/db')
const { clipFiles, starterClash, starters, starterOf } = await import('../src/lib/server/starters')
const { baseGame, serveTry, tryGame } = await import('../src/lib/server/try')
const { templatesOnDisk } = await import('../src/lib/server/ai/templates')
const { gameHeaders } = await import('../src/lib/server/play')

const O = 'https://ploot.example'
const repo = process.cwd(), kinds = templatesOnDisk()
const games = Object.fromEntries(await Promise.all(kinds.map(async (id) => [id, (await tryGame(id))!]))) as Partial<Record<TemplateId, TryGame>>
const parts = (g: TryGame) => g.src.split('/').slice(4) as [kind: string, hash: string, file: string]
/** A game is only offered when the engine of its look was built, and no engine runs here. */
const engines = (root: string) => { mkdirSync(path.join(root, 'public/engine/v1'), { recursive: true }); for (const f of Object.values(ENGINE_FILES)) writeFileSync(path.join(root, 'public/engine/v1', f), '') }
/** The headers of a response, with a nonce that can be compared. */
const plain = (h: Headers | Record<string, string>) => Object.fromEntries([...new Headers(h)].map(([key, v]) => [key, v.replace(/nonce-[^']+/g, 'nonce-N')]))

describe('the list of base games', () => {
  test('has exactly the games that are on disk, each with everything a page needs', () => {
    expect(starters().map((s) => s.id)).toEqual(kinds)
    for (const s of starters()) {
      expect(s).toMatchObject({ name: TEMPLATES[s.id].name, tryPath: `/try/${s.id}`, createPath: `/create?start=${s.id}` })
      expect(s.blurb.length).toBeGreaterThan(5)
      expect(existsSync(path.join('public', s.cover))).toBe(true)
    }
  })

  test('knows nothing about other words', () => {
    for (const odd of ['nope', '', 'FPS', '__proto__', 'constructor', '../fps', null, undefined, 3, ['fps']]) expect(starterOf(odd)).toBeNull()
    for (const id of TEMPLATE_IDS.filter((t) => !kinds.includes(t))) expect(starterOf(id)).toBeNull()
  })

  test('has a clip only when all three files are there', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'ploot-starters-')), id = kinds[0]!, files = Object.values(clipFiles(id)) as string[]
    cpSync(path.join(repo, 'games/templates', id), path.join(root, 'games/templates', id), { recursive: true })
    mkdirSync(path.join(root, 'public/brand/clips'), { recursive: true }); engines(root)
    try {
      process.chdir(root)
      const clip = () => starters().find((s) => s.id === id)!.clip
      expect(clip()).toBeNull()
      for (const f of files.slice(1)) writeFileSync(path.join(root, 'public', f), 'x')
      expect(clip()).toBeNull()
      writeFileSync(path.join(root, 'public', files[0]!), 'x')
      expect(clip()).toEqual(clipFiles(id))
    } finally {
      process.chdir(repo)
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('the files of /try', () => {
  test('come with the same headers as every other game, and only the page itself is never kept', async () => {
    for (const g of Object.values(games)) {
      const [kind, hash, index] = parts(g)
      const page = await serveTry(O, kind, hash, [index])
      expect(plain(page.headers)).toEqual(plain({ ...gameHeaders(O, 'N'), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }))
      const html = await page.text(), nonce = /nonce-([^']+)/.exec(page.headers.get('content-security-policy')!)![1]!
      expect(html).toContain(nonce)
      expect((await serveTry(O, kind, hash, [index])).headers.get('content-security-policy')).not.toContain(nonce)
      const main = await serveTry(O, kind, hash, ['main.js'])
      expect(plain(main.headers)).toEqual(plain({ ...gameHeaders(O, 'N'), 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=31536000, immutable' }))
      expect((await main.text()).length).toBeGreaterThan(1000)
    }
  })

  test('nothing else is served: no sources, no way out of the folder, no unknown kind', async () => {
    const [kind, hash] = parts(Object.values(games)[0]!)
    for (const p of [['manifest.json'], ['TEMPLATE.md'], ['assets', 'nope.png'], ['assets', '..', 'manifest.json'], ['..', '..', '..', 'package.json'], ['assets', '..%2f..'], ['assets', 'x.html'], [''], ['assets'], ['main.js', 'x']]) {
      await expect(serveTry(O, kind, hash, p), p.join('/')).rejects.toMatchObject({ status: 404 })
    }
    for (const odd of ['nope', '..', 'constructor']) await expect(serveTry(O, odd, hash, ['index.html'])).rejects.toMatchObject({ status: 404 })
    expect(await tryGame('nope')).toBeNull()
  })

  test('an address from before the game changed leads to the new page, and never serves new files under it', async () => {
    const g = Object.values(games)[0]!, [kind] = parts(g)
    const page = await serveTry(O, kind, 'an-old-one', ['index.html'])
    expect([page.status, page.headers.get('location'), page.headers.get('cache-control')]).toEqual([307, O + g.src, 'no-store'])
    expect(page.headers.get('content-security-policy')).toBeTruthy()
    await expect(serveTry(O, kind, 'an-old-one', ['main.js'])).rejects.toMatchObject({ status: 404 })
  })

  test('a changed folder gets a new address by itself, and a broken game says so without breaking anything else', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'ploot-try-')), id = kinds[0]!, dir = path.join(root, 'games/templates', id)
    cpSync(path.join(repo, 'games'), path.join(root, 'games'), { recursive: true }); engines(root)
    try {
      process.chdir(root)
      const before = (await tryGame(id))!.src
      expect(before).toBe(games[id]!.src)
      const main = path.join(dir, 'main.js'), code = readFileSync(main, 'utf8')
      writeFileSync(main, `${code}\n// A new line`)
      const after = (await tryGame(id))!.src
      expect(after).not.toBe(before)
      writeFileSync(main, `${code}\nfetch('https://example.com')`)
      utimesSync(main, new Date(2020, 1, 1), new Date(2020, 1, 1))
      await expect(serveTry(O, id, 'x', ['index.html'])).rejects.toMatchObject({ status: 503, code: 'not_ready' })
      // The next visitors share that answer instead of building the broken game once each.
      const failed = baseGame(id)
      expect(baseGame(id)).toBe(failed)
      await expect(failed).rejects.toThrow()
      writeFileSync(main, code)
      expect((await tryGame(id))!.src).toBe(before)
    } finally {
      process.chdir(repo)
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('visits leave nothing in the database', async () => {
    const tables = D.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`).map((t) => t.name)
    const rows = () => tables.map((t) => [t, D.get<{ n: number }>(`SELECT count(*) AS n FROM "${t}"`)!.n])
    const before = rows()
    for (const g of Object.values(games)) {
      const [kind, build, index] = parts(g)
      for (const file of [index, 'main.js', 'nope.js']) {
        const r = await GET(new Request(`${O}/api/play/try/${kind}/${build}/${file}`), { params: Promise.resolve({ kind, build, path: [file] }) } as never)
        expect(r.status).toBe(file === 'nope.js' ? 404 : 200)
      }
      await tryGame(kind)
    }
    expect(rows()).toEqual(before)
  })
})

describe('practice coins', () => {
  test('every base game has a shop, tiers and at most one thing that earns some', () => {
    for (const g of Object.values(games)) {
      if (sellsNothing(g.id)) { expect(g.items).toEqual([]); continue }
      expect(g.items.length).toBeGreaterThan(0)
      expect(g.tiers.length).toBeGreaterThan(1)
      expect(g.tiers[0]!.minHold).toBe(0)
      expect(g.rules.length).toBeLessThanOrEqual(1)
      for (const r of g.rules) {
        expect(r.limit).toEqual({ times: 3, per: 'run' })
        expect(earnLine(r, g.moments)).toMatch(/^When .+, you get [\d,]+ PRACTICE, up to 3 times a run\.$/)
        expect([1, 3, 4].map((n) => earned(g.rules, r.id, n) > 0)).toEqual([true, true, false])
      }
      // Nothing a visitor reads promises real coins.
      expect(JSON.stringify([g.items, g.tiers])).not.toMatch(/\bSOL\b|\$/)
    }
    expect(suggestedRules([])).toEqual([])
    expect(earned([], 'x', 1)).toBe(0)
  })

  test('a visitor earns some with something early, not with the final boss', () => {
    const moments = (...keys: string[]) => keys.map((key) => ({ key, label: key }))
    const rule = Object.values(games)[0]!.rules[0]!
    const when = (...keys: string[]) => suggestedRules([rule], moments(...keys))[0]!
    expect(when('enemy-beaten', 'wave-cleared', 'clean-wave', 'boss-beaten').when).toMatchObject({ on: 'moment', key: 'wave-cleared' })
    expect(when('drift', 'lap-finished', 'race-won').when).toMatchObject({ key: 'lap-finished' })
    expect(when('night', 'creature', 'low-health', 'beast-beaten').when).toMatchObject({ key: 'creature' })
    expect(when('rival-sits', 'creature-lost', 'creature-beaten', 'duel-won').when).toMatchObject({ key: 'creature-beaten' })
    // In the block world creatures come with the first night, and that is minutes away.
    expect(when('wood', 'ore', 'night', 'creature').when).toMatchObject({ key: 'ore' })
    // A game that knows nothing of the kind still pays somebody who plays for a minute, and only once: a minute passes once.
    expect(when('boss-comes', 'won')).toMatchObject({ when: { on: 'seconds', seconds: 60 }, limit: { times: 1, per: 'run' } })
    for (const g of Object.values(games)) {
      expect(g.rules).toHaveLength(1)
      expect(JSON.stringify(g.rules[0]!.when)).not.toMatch(/boss|beast|golem|won/)
    }
  })

  test('filling up reaches the tier somebody picked and never the next one', () => {
    for (const { tiers } of Object.values(games)) {
      for (const t of tiers) expect(tierOf(tiers, fillFor(tiers, t.id)).id).toBe(t.id)
      expect(tierOf(tiers, fillFor(tiers, 'not a tier')).id).toBe(tiers[0]!.id)
      expect(tierOf(tiers, firstPurse(tiers).balance).id).toBe(tiers[1]!.id)
    }
  })

  test('the shop takes the price the game shows, once for things to keep, and says why when it cannot', () => {
    for (const g of Object.values(games)) {
      const rich = { balance: fillFor(g.tiers, g.tiers.at(-1)!.id), inventory: {} }
      for (const item of g.items) {
        const r = buy(rich, item.id, g)
        if (!('purse' in r)) throw new Error(r.no)
        expect(r.purse).toEqual({ balance: rich.balance - priceFor(item, tierOf(g.tiers, rich.balance)), inventory: { [item.id]: 1 } })
        const twice = buy(r.purse, item.id, g)
        if (item.kind === 'consumable') {
          expect(twice).toMatchObject({ purse: { inventory: { [item.id]: 2 } } })
          expect(use(r.purse, item.id, g.items).inventory).toEqual({ [item.id]: 0 })
        } else {
          expect(twice).toMatchObject({ no: expect.stringContaining('already have') })
          expect(use(r.purse, item.id, g.items)).toBe(r.purse)
        }
        expect(buy({ balance: 0, inventory: {} }, item.id, g)).toMatchObject({ no: expect.stringMatching(new RegExp(`${PRACTICE}.*costs nothing`)) })
      }
      expect(buy(rich, 'not-there', g)).toHaveProperty('no')
      expect(rich.inventory).toEqual({})
      expect(use(rich, 'not-there', g.items)).toBe(rich)
      expect(playerOf(rich, g.tiers)).toMatchObject({ balance: rich.balance, groups: [], badges: [], tier: { id: g.tiers.at(-1)!.id } })
    }
  })
})

test('the create page remembers the chosen game, and forgets one that does not exist', () => {
  const saved = (start: unknown) => readSaved({ form: { ...blankForm('Neon', 'NEON'), start } })!.form.start
  expect(saved(kinds[0])).toBe(kinds[0])
  for (const odd of ['nope', 3, null, undefined]) expect(saved(odd)).toBeUndefined()
  expect(blankForm().start).toBeUndefined()
  expect(blankForm('', '', kinds[0]).start).toBe(kinds[0])
})

test('a launch keeps the chosen game, whatever the description asks for, and says that its creator chose it', async () => {
  const { saveImage } = await import('../src/lib/server/uploads')
  const logo = await saveImage(await sharp({ create: { width: 64, height: 64, channels: 3, background: '#335577' } }).png().toBuffer(), { width: 64, height: 64 })
  const draft = { name: 'Neon', symbol: 'NEON', description: '', logo, builder: 'claude', prompt: 'Drift karts through a rainy city at night', economy: blankEconomy() }
  const start = kinds.find((id) => id !== 'racer')!
  const [own, chosen] = [await k.launch.prepareLaunch(draft, wallet(), 0n), await k.launch.prepareLaunch({ ...draft, start }, wallet(), 0n)]
  expect(k.row(own.gameId).template).not.toBe(start)
  expect(k.row(chosen.gameId).template).toBe(start)
  expect(D.all<{ message: string }>(`SELECT message FROM events WHERE game_id = ? AND type = 'base'`, chosen.gameId).map((e) => e.message)).toEqual([`This game starts from the ${TEMPLATES[start].name} base, which its creator chose.`])
  await expect(k.launch.prepareLaunch({ ...draft, start: 'nope' }, wallet(), 0n)).rejects.toMatchObject({ status: 400 })
})

test('no coin can take the name of a game to start from, or the ticker of the practice coins', async () => {
  for (const t of Object.values(TEMPLATES)) expect(starterClash(t.name, 'NEON'), t.name).toMatchObject({ code: 'bad_name' })
  for (const name of ['DRIFT  RACER', 'Drift-Racer!', 'The Drift Racer', 'Drift Racer Coin', 'Dríft Racer']) expect(starterClash(name, 'NEON'), name).toMatchObject({ code: 'bad_name' })
  for (const name of ['Drift racer 2', 'Drift', 'Olive Rally', '帆', '🚀']) expect(starterClash(name, 'NEON'), name).toBeNull()
  expect(starterClash('Neon', PRACTICE)).toMatchObject({ code: 'bad_symbol' })
  expect(starterClash('Neon', 'PRACTICED')).toBeNull()
  const { saveImage } = await import('../src/lib/server/uploads')
  const logo = await saveImage(await sharp({ create: { width: 64, height: 64, channels: 3, background: '#335577' } }).png().toBuffer(), { width: 64, height: 64 })
  const draft = { name: 'Drift Racer', symbol: 'DRIFT', description: '', logo, builder: 'claude', prompt: 'Drift karts through a rainy city at night', economy: blankEconomy() }
  const before = D.get<{ n: number }>('SELECT count(*) AS n FROM games')!.n
  await expect(k.launch.prepareLaunch(draft, wallet(), 0n)).rejects.toMatchObject({ status: 400, code: 'bad_name' })
  await expect(k.launch.prepareLaunch({ ...draft, name: 'Neon', symbol: PRACTICE }, wallet(), 0n)).rejects.toMatchObject({ status: 400, code: 'bad_symbol' })
  expect(D.get<{ n: number }>('SELECT count(*) AS n FROM games')!.n).toBe(before)
})

describe('clips', () => {
  const clips = starters().filter((s) => s.clip)

  test('are small, silent, start before they are loaded, and have the right size', async () => {
    expect(clips.length).toBeGreaterThan(0)
    for (const { id, clip } of clips) {
      const [wide, small, still] = [clip!.wide, clip!.small, clip!.still].map((f) => path.join('public', f)) as [string, string, string]
      expect(statSync(wide).size + statSync(small).size + statSync(still).size, id).toBeLessThan(1_200_000)
      expect(await sharp(still).metadata()).toMatchObject({ format: 'webp', width: 1280, height: 640 })
      for (const [file, width, height] of [[wide, 1280, 640], [small, 640, 320]] as const) {
        const b = readFileSync(file), at = (box: string) => b.indexOf(box, 0, 'latin1')
        expect(at('moov')).toBeLessThan(at('mdat'))
        // One video track in H.264, and no sound.
        expect([at('avc1') > 0, at('vide') > 0, at('soun'), at('mp4a')]).toEqual([true, true, -1, -1])
        const box = b.indexOf('avc1', at('stsd'), 'latin1')
        expect([b.readUInt16BE(box + 28), b.readUInt16BE(box + 30)]).toEqual([width, height])
      }
    }
  })
})
