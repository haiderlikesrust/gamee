import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { useState } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { problemsOf, refusedField } from '../src/components/rules/problems'
import { reviveSettings } from '../src/components/rules/draft'
import { parseGameMessage, type HostToGame } from '../src/lib/bridge'
import { aboutOf } from '../src/lib/lock'
import { blankEconomy, diffSettings } from '../src/lib/rules'
import { isSignPicture, NO_COIN, readSigns, SIGN_LINE, SIGN_PICTURE, signLineProblem, signPath, signsOf, type Signs } from '../src/lib/signs'
import { settingsSchema, type Draft, type Settings } from '../src/lib/types'
import { mount } from './hooks'
import { kit, wallet } from './kit'

vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('./hooks')).react }))

// The coin inside its own game: what a page and our own tests hand over, what a creator can say about it, and that none
// of it decides anything. That a run comes out the same with signs and without is checked with real games by
// scripts/again-check.ts: the player there has signs, and our side plays the run again without.

const k = await kit('signs')
const creator = await import('../src/lib/server/creator')
const server = await import('../src/lib/server/signs')
const { imageFile, saveImage } = await import('../src/lib/server/uploads')
const { GET } = await import('../src/app/api/uploads/[file]/route')
const { useSigns } = await import('../src/components/game/sign-wire')
const { default: sharp } = await import('sharp')

const blank = (): Settings => settingsSchema.parse({})
const withSigns = (signs: Partial<NonNullable<Settings['signs']>>): Settings => ({ ...blank(), signs: { on: true, line: '', wish: '', ...signs } })
/** The worst a logo can be: every pixel another colour. */
const noise = async (side: number) => { const raw = Buffer.alloc(side * side * 3); for (let i = 0, x = 7; i < raw.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; raw[i] = x >> 16 } return sharp(raw, { raw: { width: side, height: side, channels: 3 } }).png().toBuffer() }
const logo = async (bytes?: Buffer) => saveImage(bytes ?? await sharp({ create: { width: 640, height: 640, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 })
const get = async (file: string) => GET(new Request(`http://localhost:3101/uploads/${file}`), { params: Promise.resolve({ file }) })
const code = (fn: () => unknown) => { try { fn(); return 'accepted' } catch (e) { return (e as { code?: string }).code } }

describe('the small picture', () => {
  test('is square, clean and small, also for the worst logo there can be', async () => {
    for (const bytes of [await noise(700), await sharp({ create: { width: 900, height: 300, channels: 4, background: { r: 200, g: 20, b: 20, alpha: 0.4 } } }).withExif({ IFD0: { Copyright: 'somebody' } }).png().toBuffer()]) {
      const small = await server.shrink(bytes), m = await sharp(small).metadata()
      expect([m.format, m.width, m.height, m.exif]).toEqual(['webp', SIGN_PICTURE.px, SIGN_PICTURE.px, undefined])
      expect(small.length).toBeLessThanOrEqual(SIGN_PICTURE.bytes)
      expect(isSignPicture(server.signData(small))).toBe(true)
    }
  })
  test('is made once, also when many ask at the same moment', async () => {
    const saved = await logo(), files = await Promise.all(Array.from({ length: 30 }, () => server.signFile(saved)))
    expect(new Set(files).size).toBe(1)
    expect(readdirSync(path.dirname(files[0]!)).filter((f) => f.startsWith(path.basename(files[0]!, '.webp')))).toEqual([path.basename(files[0]!)])
  })
  test('is served beside the logo, stays in browsers for good, and nothing else gets out that way', async () => {
    const saved = await logo(), res = await get(path.basename(signPath(saved)!))
    expect([res.status, res.headers.get('content-type'), res.headers.get('cache-control')]).toEqual([200, 'image/webp', (await get(path.basename(saved))).headers.get('cache-control')])
    const bytes = Buffer.from(await res.arrayBuffer())
    expect(bytes.length).toBeLessThan(readFileSync(imageFile(saved)!).length + 1)
    expect((await sharp(bytes).metadata()).width).toBe(256)
    for (const bad of [`${'a'.repeat(24)}-sign.webp`, '-sign.webp', '../signs/x-sign.webp', `${path.basename(saved, '.webp')}-sign-sign.webp`, `${path.basename(saved, '.webp')}-small.webp`, `${path.basename(saved)}-sign`]) await expect(get(bad), bad).resolves.toMatchObject({ status: 404 })
  })
  test('has an address only for a logo of ours', () => {
    expect(signPath(`/uploads/${'0a'.repeat(12)}.webp`)).toBe(`/uploads/${'0a'.repeat(12)}-sign.webp`)
    for (const bad of ['', '/brand/x.png', 'https://evil.example/a.webp', '/uploads/../x.webp', `/uploads/${'0a'.repeat(12)}-sign.webp`]) expect(signPath(bad)).toBeNull()
  })
})

describe('what a game is told', () => {
  test('name, ticker and line, until the creator says no', () => {
    const g = { name: 'Goblin Wars', symbol: 'GOW', settings: blank() }
    expect(signsOf(g)).toEqual({ name: 'Goblin Wars', ticker: 'GOW', line: '' })
    expect(signsOf({ ...g, settings: withSigns({ line: 'The goblins never sleep', wish: 'secret plan' }) })).toEqual({ name: 'Goblin Wars', ticker: 'GOW', line: 'The goblins never sleep' })
    expect(signsOf({ ...g, settings: withSigns({ on: false, line: 'x' }) })).toBeNull()
  })
  test('a game takes only what it can paint, whatever a page sends', () => {
    const ok = server.signData(Buffer.from('RIFFxxxxWEBP'))
    expect(readSigns({ name: 'A', ticker: '$ABC', line: ' two   words ', logo: ok, price: 5 })).toEqual({ name: 'A', ticker: 'ABC', line: 'two words', logo: ok })
    expect(readSigns({ name: 'N'.repeat(500), ticker: 'T'.repeat(500), line: 'L'.repeat(500) })).toEqual({ name: 'N'.repeat(32), ticker: 'T'.repeat(10), line: 'L'.repeat(SIGN_LINE) })
    for (const logo of ['https://evil.example/a.webp', 'data:image/svg+xml;base64,AAAA', 'data:text/html,x', `${ok}"><script>`, `data:image/webp;base64,${'A'.repeat(SIGN_PICTURE.text)}`, 7, {}]) expect(readSigns({ name: 'A', ticker: 'B', logo })).toEqual({ name: 'A', ticker: 'B', line: '' })
    // Null is an answer of the creator. Nothing at all is a run that is played again.
    expect([null, undefined, 'x', {}, { name: 5 }].map(readSigns)).toEqual([null, undefined, undefined, undefined, undefined])
    expect(readSigns({ ticker: 'GOW' })).toEqual({ name: 'GOW', ticker: 'GOW', line: '' })
  })
  test('a game cannot send signs itself', () => { expect(parseGameMessage({ t: 'signs', signs: NO_COIN })).toBeNull() })
  test('our own tests get the coin with its logo, and an emblem when there is no coin', async () => {
    const g = await k.game(), row = { ...k.row(g.id), logo: await logo(), settings: blank() }
    expect(await server.signsWithLogo(row)).toMatchObject({ name: row.name, ticker: 'RAIN', logo: expect.stringMatching(/^data:image\/webp;base64,/) as string })
    expect(await server.signsWithLogo({ ...row, logo: '/uploads/gone.webp' })).toEqual({ name: row.name, ticker: 'RAIN', line: '' })
    expect(await server.signsWithLogo({ ...row, settings: withSigns({ on: false }) })).toBeNull()
    const one = await server.standIn()
    expect(isSignPicture(one.logo)).toBe(true)
    expect(readSigns(one)).toEqual(one)
  })
})

describe('the page hands them over', () => {
  const P = `/uploads/${'1b'.repeat(12)}.webp`, coin: Signs = { name: 'Goblin Wars', ticker: 'GOW', line: '' }
  const said: HostToGame[] = [], post = (m: HostToGame) => { said.push(m) }
  const png = Buffer.from('RIFFxxxxWEBP'), data = `data:image/webp;base64,${png.toString('base64')}`
  let asked: string[] = [], answer: () => Promise<Response>
  vi.stubGlobal('FileReader', class { result: unknown; onload?: () => void; readAsDataURL(b: Blob) { void b.arrayBuffer().then((a) => { this.result = `data:${b.type};base64,${Buffer.from(a).toString('base64')}`; this.onload?.() }) } })
  beforeEach(() => {
    said.length = 0; asked = []
    answer = async () => new Response(new Blob([png], { type: 'image/webp' }))
    vi.stubGlobal('fetch', (url: string) => { asked.push(url); return answer() })
  })
  const logoOf = (n: number) => P.replace('1b1b', `1${n}1b`)

  test('at once without the picture, and once more with it', async () => {
    const h = mount(() => useSigns(coin, logoOf(1), post))
    expect(h.current()).toEqual(coin)
    await h.settle(20)
    expect(said).toEqual([{ t: 'signs', signs: { ...coin, logo: data } }])
    // A game that opens now has it from the start, and is told nothing twice.
    expect(h.current()).toEqual({ ...coin, logo: data })
    await h.settle(20)
    expect([said.length, asked]).toEqual([1, [signPath(logoOf(1))]])
  })
  test('nothing is posted before a game asked', async () => {
    const h = mount(() => useSigns(coin, logoOf(2), post))
    await h.settle(20)
    expect(said).toEqual([])
    expect(h.current()).toEqual({ ...coin, logo: data })
  })
  test('a logo that cannot be had is no error, and the next game asks again', async () => {
    answer = async () => new Response('gone', { status: 404 })
    const h = mount(() => useSigns(coin, logoOf(3), post))
    h.current(); await h.settle(20)
    answer = async () => new Response(new Blob(['<html>'], { type: 'text/html' }))
    const again = mount(() => useSigns(coin, logoOf(3), post))
    again.current(); await again.settle(20)
    answer = () => Promise.reject(new Error('offline'))
    const third = mount(() => useSigns(coin, logoOf(3), post))
    expect(third.current()).toEqual(coin); await third.settle(20)
    expect([said, asked.length]).toEqual([[], 3])
  })
  test('a creator who changes his mind while the game is open sees it at once', async () => {
    let set!: (s: Signs | null) => void
    const h = mount(() => { const [signs, change] = useState<Signs | null>(coin); set = change; return useSigns(signs, null, post) })
    h.current()
    const change = async (next: Signs | null) => { set(next); await h.settle() }
    await change({ ...coin, line: 'Hold the line' }); await change(null); await change(coin)
    expect(said).toEqual([{ t: 'signs', signs: { ...coin, line: 'Hold the line' } }, { t: 'signs', signs: null }, { t: 'signs', signs: coin }])
    expect(asked).toEqual([])
  })
})

describe('what a creator says about it', () => {
  test.each(['b u y now', 'B.U.Y', 'buyyy', 's3ll it', '100× soon', '100xgem', '10 sol a day', '5 bucks', 'to da moon', 'Buy $GOW now', 'Selling fast', 'To the moon', 'Next stop, 2 the moon', '100x', 'x100 soon', 'Price goes up', '$5 each', 'Up 40% today', 'Free money', 'free tokens', 'Win SOL', 'Earn while you play', 'Best investment', 'Get rich', 'Ape in', 'HODL', 'Holders only', 'Pump it', 'Guaranteed gains', 'Jackpot', 'Airdrop soon', 'Prix: achetez', 'Compra ahora', 'Jetzt kaufen', 'Bùy it', 'Check the chart'])('refuses "%s"', (line) => {
    expect(signLineProblem(line)).toMatch(/^Leave out “.+”\. A sign in the game names your coin and never sells it\.$/)
  })
  test.each(['Soldiers of gold', 'Earth and sand', 'Tradewinds', 'A sober yeti', '', 'The goblins never sleep', 'Hold the line', 'Free the valley', 'Over the moon', 'Moonlit nights', 'Season 2', 'Since 2026', 'Fear the 3 kings', 'Home of the goblins', 'Bettany was here', 'Runs on lamp oil', 'La forêt vous regarde', '月の下で', 'Charting the unknown'])('takes "%s"', (line) => { expect(signLineProblem(line)).toBeNull() })

  test('is on until he says no, and old settings know nothing about it', () => {
    expect(blank().signs).toBeUndefined()
    expect(settingsSchema.parse({ signs: {} }).signs).toEqual({ on: true, line: '', wish: '' })
    expect(settingsSchema.safeParse({ signs: { line: 'x'.repeat(SIGN_LINE + 1) } }).success).toBe(false)
    expect(settingsSchema.safeParse({ signs: { wish: 'x'.repeat(301) } }).success).toBe(false)
    // A draft keeps a line that is too long, so that somebody can make it shorter.
    expect(reviveSettings({ signs: { on: true, line: 'x'.repeat(60), wish: '' } }).signs?.line).toHaveLength(60)
  })
  test('the page and the server refuse the same line, and both point at the field', async () => {
    const g = await k.game(), row = () => k.row(g.id), book = (s: Settings) => ({ economy: blankEconomy(), settings: s })
    for (const line of ['Buy it now', 'Go to rain.com', 'Verify your wallet']) {
      let said = ''
      try { creator.updateSettings(row(), g.creator, withSigns({ line })) } catch (e) { said = (e as Error).message }
      expect(said, line).toMatch(/^The line on your signs does not work/)
      expect(refusedField(said, book(withSigns({ line })))).toBe('signs.line')
    }
    expect(problemsOf(book(withSigns({ line: 'Buy it now' })))).toMatchObject({ 'signs.line': expect.stringContaining('“Buy”') as string })
    expect(problemsOf(book(withSigns({ on: false, line: 'Buy it now' })))).toEqual({})
    // Nobody reads a line on signs that are off, so it does not stand in the way.
    expect(code(() => creator.updateSettings(row(), g.creator, withSigns({ on: false, line: 'Buy it now' })))).toBe('accepted')
    expect(problemsOf(book(withSigns({ line: 'x'.repeat(41) })))).toHaveProperty(['signs.line'])
  })
  test('is kept, players read what changed, and only the creator wrote it', async () => {
    const g = await k.game(), signs = { on: true, line: 'Hold the line', wish: 'My logo on every billboard. $GOW runs around the stadium' }
    creator.updateSettings(k.row(g.id), g.creator, { ...blank(), signs })
    const d = k.games.gameDetail(k.row(g.id))
    expect(d.settings.signs).toEqual(signs)
    expect(signsOf(d)).toMatchObject({ line: 'Hold the line' })
    expect(d.changes.map((c) => c.text).join(' ')).toMatch(/“Hold the line”/)
  })
  test('every change is a sentence, and nothing changed is none', () => {
    const lines = (a: Settings, b: Settings) => diffSettings(a, b, [])
    expect(lines(blank(), withSigns({}))).toEqual([])
    expect(lines(blank(), withSigns({ on: false }))).toEqual(['The coin is not on posters, flags and boards in the game any more.'])
    expect(lines(withSigns({ on: false }), blank())).toEqual(['The coin is on posters, flags and boards in the game.'])
    expect(lines(withSigns({ line: 'A' }), withSigns({ line: 'B' }))).toEqual(['The signs in the game say “B” now.'])
    expect(lines(withSigns({ line: 'A' }), withSigns({}))).toEqual(['The line on the signs in the game is gone.'])
    // The wish is between him and the AI until it is built.
    const wish = lines(blank(), withSigns({ wish: 'on the tower' }))
    expect(wish).toEqual(['The AI has a new wish from the creator for the signs with the coin.'])
  })
  test('what cannot be built is found in it before the launch, like everywhere else', () => {
    expect(aboutOf({ settings: withSigns({ line: 'L', wish: 'W' }) })).toMatchObject({ wishes: ['W'], lines: ['', 'L'].filter(Boolean) })
    expect(aboutOf({ settings: blank() })).toEqual(aboutOf({}))
  })
  test('goes along with the launch', async () => {
    const draft: Draft = { name: 'Goblin Wars', symbol: 'GOW', description: '', links: {}, prompt: 'A drift racer with my logo on every billboard. $GOW runs around the stadium', builder: 'claude', higgsfield: false, plugins: {}, logo: await logo(), economy: blankEconomy(), settings: withSigns({ line: 'The goblins never sleep', wish: 'On the gate' }) }
    const who = wallet(), p = await k.launch.prepareLaunch(draft, who, 0n)
    expect(k.games.gameDetail(k.row(p.gameId)).settings.signs).toEqual(draft.settings.signs)
    await expect(k.launch.prepareLaunch({ ...draft, name: 'Goblin Two', symbol: 'GOT', settings: withSigns({ line: 'Buy now' }) }, wallet(), 0n)).rejects.toMatchObject({ status: 400 })
  })
})

test('every base game hangs up a few signs, and writes nothing on them itself', () => {
  for (const t of readdirSync('games/templates')) {
    const file = `games/templates/${t}/posters.js`
    expect(existsSync(file), t).toBe(true)
    const text = readFileSync(file, 'utf8')
    expect(text, t).toMatch(/signs\.(poster|board|flag|band|mark)\(/)
    expect(text, t).not.toMatch(/fillText|\$[A-Z]{2}|\bbuy\b|price|Math\.random|ctx\.rng/i)
  }
})
