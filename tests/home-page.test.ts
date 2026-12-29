import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import sharp from 'sharp'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { rows } from '../src/components/home/all-games'
import { fitting } from '../src/components/home/moving'
import { Stars } from '../src/components/home/stars'
import { Wall } from '../src/components/home/wall'
import { newCoinShares, percentOf } from '../src/lib/prizes'
import type { Starter } from '../src/lib/server/starters'
import { kit, wallet } from './kit'

// The home page as a visitor gets it: what it promises, what it must never say, and what changes when coins, payouts,
// rooms or one of the three star games come and go.

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, prefetch: () => {} }), usePathname: () => '/' }))
vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: null, connecting: false }) }))

const k = await kit('home-page')
const { default: Home } = await import('../src/app/page')
const { stars, starsPreview } = await import('../src/lib/server/stars')
const { starters } = await import('../src/lib/server/starters')
const { gamesCounted } = await import('../src/lib/server/home')
const { tradeFees } = await import('../src/lib/server/fees')
const { pinCoin, unpinCoin } = await import('../src/lib/server/platform')
const { env } = await import('../src/lib/server/env')
const stops = await import('../src/lib/server/stops')

const markup = (e: ReactElement) => renderToStaticMarkup(e)
const page = async () => markup(await Home())
/** What can be read, without the tags. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, ' ')
const section = (html: string, id: string) => new RegExp(`<section[^>]*aria-labelledby="${id}".*?</section>`, 's').exec(html)![0]
const ready = starters(), KINDS = { car: 'motorsport', hunting: 'hunt' } as const
/** As if the folder of this game were in games/templates. */
const added = (kind: string) => ({ ...ready[0]!, id: kind, name: `The ${kind}`, tryPath: `/try/${kind}`, createPath: `/create?start=${kind}` }) as unknown as Starter

afterEach(() => { vi.unstubAllEnvs(); stops.go('payouts') })

describe('the first screen', () => {
  test('has the three stars largest, the car first for whoever sees one thing, and the way to play and to launch', async () => {
    const first = section(await page(), 'hello')
    for (const star of stars()) expect(first).toContain(`alt="${star.alt}"`)
    expect(first.match(/fetchPriority="high"/gi)).toHaveLength(1)
    expect(new RegExp(`<img[^>]*fetchPriority="high"[^>]*>`, 'i').exec(first)![0]).toContain(stars().find((s) => s.id === 'car')!.alt)
    expect(first).toMatch(/<a href="\/try\/fps"[^>]*>(?:(?!<\/a>).)*Play now, free/)
    expect(first).toMatch(/<form[^>]* action="\/create"[^>]*>(?:(?!<\/form>).)*name="name"/)
    expect(words(first)).toContain('Launch a game. Players earn its coin.')
  })
  test('shows real coins before games without one', async () => {
    expect(words(await page())).not.toContain('Live now.')
    const g = await k.game({}, { buyers: [wallet()] }), html = await page()
    expect(section(html, 'hello')).toContain(`href="/g/${k.row(g.id).mint}"`)
    expect(html.indexOf('Live now.')).toBeGreaterThan(0)
    expect(html.indexOf('Live now.')).toBeLessThan(html.indexOf('id="stars"'))
    expect(html).toContain(`/explore?kind=${k.row(g.id).template}`)
  })
  test('a coin without a game is shown as a coin, never as something to play', async () => {
    const g = await k.game({}, { buyers: [wallet()] }), { mint, version_n, template } = k.row(g.id)
    expect(section(await page(), 'hello')).toContain(`href="/g/${mint}"`)
    k.run(`UPDATE games SET version_n = NULL, template = 'none', origin = 'registered' WHERE id = ?`, g.id)
    pinCoin(k.row(g.id), wallet())
    const html = await page()
    expect(section(html, 'hello')).not.toContain(mint!)
    expect(section(html, 'games')).toContain(`href="/g/${mint}"`)
    expect(words(section(html, 'games'))).toContain('This coin has no game yet')
    expect(html).not.toContain(`/play/${mint}`)
    unpinCoin()
    k.run(`UPDATE games SET version_n = ?, template = ?, origin = 'launched' WHERE id = ?`, version_n, template, g.id)
  })
})

describe('the three stars', () => {
  test('a game that is not there yet has no way to play it, one small pill and nothing more', async () => {
    const html = await page()
    for (const id of ['hunting'] as const) {
      expect(starters().some((s) => (s.id as string) === KINDS[id])).toBe(false)
      const star = stars().find((s) => s.id === id)!
      expect([star.game, star.making]).toEqual([null, true])
      expect(html).not.toContain(`/try/${KINDS[id]}`)
      expect(html).not.toContain(`start=${KINDS[id]}`)
    }
    // On the first screen and further down.
    expect(html.match(/In the making/g)).toHaveLength(2)
    expect(words(html)).not.toMatch(/coming soon|next on ploot|play (racing|hunting)|playable soon/i)
    const scenes = section(html, 'stars').match(/<li .*?<\/li>/gs)!
    expect(scenes).toHaveLength(3)
    expect(scenes.map((s) => /<a |<button/.test(s))).toEqual([true, true, false])
  })
  test('the same window gets its Play button as soon as the game is on the list, and only then', () => {
    // The car race is finished, so only the hunting can be in the making.
    for (const [id, left] of [['car', 1], ['hunting', 0]] as const) {
      const now = stars([...ready.filter((s) => !(Object.values(KINDS) as string[]).includes(s.id)), added(KINDS[id])]), star = now.find((s) => s.id === id)!
      expect(star).toMatchObject({ name: `The ${KINDS[id]}`, making: false, game: { tryPath: `/try/${KINDS[id]}`, createPath: `/create?start=${KINDS[id]}` } })
      expect(now.filter((s) => s.making)).toHaveLength(left)
      for (const html of [markup(h(Stars, { stars: now })), markup(h(Wall, { stars: now, places: [] }))]) {
        expect(html).toContain(`href="/try/${KINDS[id]}"`)
        expect(html.match(/In the making/g) ?? []).toHaveLength(left)
      }
    }
  })
  test('a finished game that is gone for a while is not called unfinished', () => {
    const shooter = stars([]).find((s) => s.id === 'shooter')!
    expect([shooter.game, shooter.making]).toEqual([null, false])
  })
  test('the preview is off, and cannot be switched on where people are', () => {
    expect(starsPreview()).toBe(false)
    vi.stubEnv('PREVIEW_STARS', 'true')
    expect(stars().every((s) => s.game)).toBe(true)
    vi.stubEnv('NODE_ENV', 'production')
    expect(starsPreview()).toBe(false)
    vi.stubEnv('NODE_ENV', 'development')
    const e = env() as { CHAIN_MODE: string }, was = e.CHAIN_MODE
    try { e.CHAIN_MODE = 'mainnet'; expect(starsPreview()).toBe(false) } finally { e.CHAIN_MODE = was }
  })
  test('their footage is there, silent, small enough, starts before it is loaded, and the still is as sharp as the largest clip', async () => {
    for (const { id, clip, scene } of stars()) {
      expect(clip, id).not.toBeNull()
      expect(scene, id).not.toBeNull()
      const at = (f: string) => path.join('public', f)
      expect(clip!.tall?.length, id).toBeGreaterThan(0)
      for (const { src: f, w, h } of [...clip!.steps, ...clip!.tall!]) {
        // The first screen of a phone and of a normal computer is made of the small ones.
        expect(statSync(at(f)).size, f).toBeLessThan(w <= 512 && w > h ? 220e3 : w <= 768 && w > h ? 520e3 : Math.max(w, h) <= 960 ? 1e6 : f.includes('-xl') ? 10e6 : 5e6)
        const bytes = readFileSync(at(f)), of = (s: string) => bytes.indexOf(s)
        expect(of('moov'), f).toBeGreaterThan(0)
        expect(of('moov'), f).toBeLessThan(of('mdat'))
        expect(of('avc1'), f).toBeGreaterThan(0)
        expect([of('soun'), of('mp4a')], f).toEqual([-1, -1])
      }
      for (const f of [clip!.still, scene!.still]) expect(await sharp(at(f)).metadata(), f).toMatchObject({ format: 'webp', width: clip!.steps.at(-1)!.w, height: clip!.steps.at(-1)!.h })
      expect([scene!.still, scene!.tall!].every((f) => existsSync(at(f)))).toBe(true)
    }
    const at = (file: string) => /SCENE_AT = ([\d.]+)/.exec(readFileSync(file, 'utf8'))![1]
    expect(at('scripts/star-clips.mjs')).toBe(at('src/lib/server/stars.ts'))
  })
})

describe('which file a window takes', () => {
  const step = (w: number, h: number) => ({ src: `${w}x${h}`, w, h }), all = [step(512, 288), step(960, 540), step(1920, 1080), step(2560, 1440)], tall = [step(540, 960), step(1080, 1920)]
  const takes = (w: number, h: number, ratio = 1, lower = false, clip = { steps: all, tall } as Parameters<typeof fitting>[0], phone = false) => fitting(clip, { w, h }, ratio, { lower, phone })?.src
  test('the smallest that is sharp, by the pixels it is drawn with', () => {
    expect([takes(400, 225), takes(900, 506), takes(1100, 619), takes(1120, 630), takes(1920, 1080), takes(2476, 1238), takes(5000, 2800)]).toEqual(['960x540', '960x540', '960x540', '1920x1080', '1920x1080', '2560x1440', '2560x1440'])
    expect([takes(370, 208, 3), takes(900, 506, 2)]).toEqual(['960x540', '1920x1080'])
  })
  test('a phone gets the lightest one too, and never one of the large ones', () => {
    const phone = (w: number, h: number) => takes(w, h, 3, false, { steps: all, tall }, true)
    expect([phone(180, 144), phone(370, 208), phone(350, 300)]).toEqual(['512x288', '960x540', '960x540'])
  })
  test('counts what the window cuts off', () => expect([takes(900, 800), takes(470, 420)]).toEqual(['1920x1080', '960x540']))
  test('the upright cut for an upright window, one size less on a weak line, and what is there when some are missing', () => {
    expect([takes(370, 462, 2), takes(500, 700)]).toEqual(['1080x1920', '540x960'])
    expect([takes(1900, 1000, 1, true), takes(300, 160, 1, true)]).toEqual(['960x540', '960x540'])
    expect([takes(1900, 1000, 1, false, { steps: [all[1]!] }), takes(370, 462, 1, false, { steps: all, tall: [] }), takes(300, 150, 1, false, { small: 's', wide: 'w' }), takes(900, 450, 1, false, { small: 's', wide: 'w' }), takes(9, 9, 1, false, {})]).toEqual(['960x540', '960x540', 's', 'w', undefined])
  })
  test('every game knows the sizes of its clips', () => {
    for (const g of ready.filter((x) => x.clip)) { expect(g.clip!.steps!.map((s) => s.src), g.id).toEqual(expect.arrayContaining([g.clip!.small, g.clip!.wide])); for (const s of g.clip!.steps!) expect(s.w, s.src).toBeGreaterThanOrEqual(640) }
  })
})

describe('the rest of the page', () => {
  test('counts the games of the list, and links every one of them', async () => {
    const html = await page(), all = section(html, 'starts-title')
    expect(words(all)).toContain(`${gamesCounted(ready.length)}. Free to play.`)
    for (const g of ready) expect([all.includes(`href="${g.tryPath}"`), all.includes(`href="${g.createPath}"`)], g.id).toEqual([true, true])
    expect(all.match(/role="listitem"/g)).toHaveLength(ready.length)
    expect([gamesCounted(1), gamesCounted(12), gamesCounted(31)]).toEqual(['One game', 'Twelve games', '31 games'])
  })
  test('puts any number of games into rows, none lost and none alone', () => {
    for (let n = 1; n <= 30; n++) {
      const list = Array.from({ length: n }, (_, i) => i), out = rows(list)
      expect(out.flat()).toEqual(list)
      if (n > 2) expect(Math.min(...out.map((r) => r.length)), `${n} games`).toBeGreaterThan(1)
      expect(Math.max(...out.map((r) => r.length)), `${n} games`).toBeLessThanOrEqual(9)
    }
    expect(rows(Array.from({ length: 12 })).map((r) => r.length)).toEqual([3, 4, 5])
  })
  test('takes the fee from the settings', async () => {
    const s = newCoinShares({ fees: await tradeFees() }), fee = words(section(await page(), 'fee'))
    expect([s.total, s.others, s.treasury, s.build].map(percentOf)).toEqual(['1.25%', '0.95%', '0.15%', '0.15%'])
    for (const bps of [s.total, s.others, s.treasury, s.build, s.game]) expect(fee).toContain(percentOf(bps))
    expect(fee).toContain('Ploot adds no fee of its own')
    expect(fee).toContain('Until the AI has built the first version')
    expect(fee).toContain('no launch fee and no subscription')
  })
  test('marks what is made up as an example, and says that a price can fall', async () => {
    const earn = words(section(await page(), 'earn'))
    expect(earn).toContain('Example wallet')
    expect(earn).toMatch(/Lamp Oil Example/)
    expect(earn).toContain('it can go down')
    expect(earn).toContain('little trading pays little')
    expect(earn).toContain('Prizes start when the AI has built the first version of a game.')
    expect(earn).toContain('free without a wallet')
    expect(earn).toContain('without buying anything')
  })
  test('promises no earning while payouts are off, and says when they stand still', async () => {
    const on = await page()
    expect(on).toContain('Beat the boss')
    stops.stop('payouts', 'test')
    const paused = words(await page())
    expect(paused).toContain('Prizes are paid when payouts run again.')
    stops.go('payouts')
    // A demo always pays, so this has to be a site on a real chain.
    const e = env() as { PAYOUTS_ENABLED: boolean; CHAIN_MODE: string }, was = { ...e }
    try {
      Object.assign(e, { PAYOUTS_ENABLED: false, CHAIN_MODE: 'devnet' })
      const off = await page()
      expect(off).not.toMatch(/Players earn|Beat the boss/)
      expect(words(off)).toContain('Its coin is the money.')
      expect(words(off)).toContain('Payouts are switched off on this site right now')
    } finally { Object.assign(e, was) }
  })
  test('speaks of playing together only where there are rooms', async () => {
    expect(words(await page())).not.toContain('whether people play it together')
  })
  test('works without scripts: nothing plays, every seat has its coin, and both fields are plain forms', async () => {
    const html = await page()
    expect(html).not.toContain('<video')
    expect(html).not.toContain('seat-empty')
    expect(html.match(/<form[^>]* action="\/create"/g)).toHaveLength(3)
    expect(html.match(/<h1/g)).toHaveLength(1)
  })
})
