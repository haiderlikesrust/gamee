import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { describe, expect, test } from 'vitest'
import { gamePath, playPath } from '../src/lib/client'
import { describeGroup } from '../src/lib/rules'
import type { GameDetail } from '../src/lib/types'
import { kit, tier } from './kit'

// The page of a coin has the address of the coin. Everything else that means it leads there, and nobody can stand in the way.

const k = await kit('addresses')
const { games, launch, run } = k
const { proxy } = await import('../src/proxy')
const { listGames } = await import('../src/lib/server/explore')
const { coinProblem, textProblem } = await import('../src/lib/server/wording')
const { updateEconomy } = await import('../src/lib/server/creator')
const { GET: gameRoute } = await import('../src/app/api/games/[slug]/route')
const { GET: metadataRoute } = await import('../src/app/api/metadata/[mint]/route')
const { GET: manifestRoute } = await import('../src/app/api/pwa/[slug]/route')

const mintOf = (id: string) => k.row(id).mint!
/** The other case for every letter, so it always differs. */
const swapCase = (s: string) => s.replace(/[a-z]/gi, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()))
/** Where somebody ends up: a status with the new address, or null when the page itself answers. */
const go = (url: string) => {
  const r = proxy(new NextRequest(`http://localhost:3101${url}`))
  const to = r.headers.get('location')
  return to ? [r.status, to.replace('http://localhost:3101', '')] : null
}

describe('finding a coin', async () => {
  const [a, b] = [await k.game(), await k.game()]
  const [mint, other] = [mintOf(a.id), mintOf(b.id)]

  test('by its address, and by its old short name', () => {
    expect(games.findGame(mint)!.id).toBe(a.id)
    expect(games.findGame(a.slug)!.id).toBe(a.id)
    expect(games.findGame(a.slug.toUpperCase())!.id).toBe(a.id)
    expect(games.liveGame(other).id).toBe(b.id)
  })

  test('what chat apps and people do to an address does not matter', () => {
    for (const odd of [` ${mint} `, `${mint}.`, `(${mint})`, `${mint},`, `%20${mint}%0A`, `${mint.slice(0, 20)}\u200b${mint.slice(20)}`, `\ufeff${mint}`, `${mint.slice(0, 22)} ${mint.slice(22)}`, mint.toLowerCase(), mint.toUpperCase(), swapCase(mint)]) {
      expect(games.findGame(odd)?.id, odd).toBe(a.id)
    }
  })

  test('nonsense finds nothing and breaks nothing', () => {
    for (const odd of ['', ' ', '.', '%', '%E0%A4%A', "' OR 1=1 --", '%', '_', 'rain-%', '../admin', mint.slice(0, 40), `${mint}x`, 'x'.repeat(5000), '1'.repeat(32)]) expect(games.findGame(odd), odd.slice(0, 50)).toBeUndefined()
    expect(() => games.liveGame('nothing')).toThrow('There is no game at this address.')
  })

  test('two addresses that only differ in capital letters are never mixed up', async () => {
    const twin = await k.game()
    run('UPDATE games SET mint = ? WHERE id = ?', swapCase(mint), twin.id)
    expect(games.findGame(mint)!.id).toBe(a.id)
    expect(games.findGame(swapCase(mint))!.id).toBe(twin.id)
    expect(games.findGame(mint.toLowerCase())).toBeUndefined()
    run(`UPDATE games SET status = 'launching' WHERE id = ?`, twin.id)
    // Not launched: no page, and it does not stand in the way either.
    expect(games.findGame(swapCase(mint))!.id).toBe(a.id)
    expect(games.findGame(twin.slug)).toBeUndefined()
  })

  test('a short name that looks like an address never leads anywhere, so an address always wins', async () => {
    const fake = await k.game()
    run('UPDATE games SET slug = ? WHERE id = ?', other.toLowerCase(), fake.id)
    expect(games.findGame(other)!.id).toBe(b.id)
    expect(games.findGame(other.toLowerCase())!.id).toBe(b.id)
    run('UPDATE games SET slug = ? WHERE id = ?', 'a'.repeat(40), fake.id)
    expect(games.findGame('a'.repeat(40))).toBeUndefined()
    // And no name is ever that long.
    for (const name of [other, 'a'.repeat(60), `${'ab '.repeat(20)}`]) expect(launch.freeSlug(name, 'AB').length).toBeLessThan(32)
  })

  test('a search with an address finds that coin, and none that has the address in its text', () => {
    run('UPDATE games SET description = ? WHERE id = ?', `The new one of ${mint}`, b.id)
    expect(listGames({ q: mint }).map((g) => g.id)).toEqual([a.id])
    expect(listGames({ q: ` ${mint.toLowerCase()}. ` }).map((g) => g.id)).toEqual([a.id])
    expect(listGames({ q: '1'.repeat(43) })).toEqual([])
    // Nor does a name in the text of a coin help it into the search for that name.
    expect(listGames({ q: 'the new one' })).toEqual([])
  })
})

describe('the way to a page', async () => {
  const g = await k.game()
  const mint = mintOf(g.id)

  test('an old short name leads to the address for good, with the rest of the path and the question', () => {
    expect(go(`/g/${g.slug}`)).toEqual([308, `/g/${mint}`])
    expect(go(`/play/${g.slug}?from=chat&x=1`)).toEqual([308, `/play/${mint}?from=chat&x=1`])
    expect(go(`/g/${g.slug}/studio?tab=shop`)).toEqual([308, `/g/${mint}/studio?tab=shop`])
    expect(go(`/g/${g.slug}/opengraph-image`)).toEqual([308, `/g/${mint}/opengraph-image`])
  })

  test('a damaged address leads to the right one, but not for good', () => {
    expect(go(`/g/${mint.toLowerCase()}`)).toEqual([307, `/g/${mint}`])
    expect(go(`/play/${mint}.`)).toEqual([307, `/play/${mint}`])
    expect(go(`/g/${mint}%20/studio`)).toEqual([307, `/g/${mint}/studio`])
  })

  test('the address itself, and what nobody knows, stay where they are', () => {
    for (const url of [`/g/${mint}`, `/g/${mint}/studio`, `/play/${mint}?x=1`, '/g/nothing', '/g/%E0%A4%A', `/play/${'1'.repeat(43)}`]) expect(go(url), url).toBeNull()
  })

  test('nobody can be sent to another site', () => {
    for (const url of [`/g/${g.slug}//evil.example`, `/g//evil.example/${g.slug}`, `/g/${g.slug}/..%2f..%2fevil.example`]) {
      const to = go(url)?.[1] as string | undefined
      if (to) expect(to.startsWith(`/g/${mint}`), url).toBe(true)
    }
  })
})

describe('every address the server gives out', async () => {
  const g = await k.game()
  const mint = mintOf(g.id)
  const ask = async <T>(handler: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>, params: Record<string, string>) => (await handler(new Request('http://localhost:3101/x'), { params: Promise.resolve(params) })).json() as Promise<T>

  test('the API takes the address and the old short name, and answers with the address', async () => {
    for (const slug of [mint, g.slug]) expect((await ask<GameDetail>(gameRoute, { slug })).mint, slug).toBe(mint)
    expect(await ask<{ code: string }>(gameRoute, { slug: 'nothing' })).toMatchObject({ code: 'not_found' })
  })

  test('the app somebody installs and the coin in a wallet point to the address', async () => {
    const app = await ask<{ id: string; start_url: string; scope: string; icons: { src: string }[] }>(manifestRoute, { slug: g.slug })
    expect([app.id, app.start_url, app.scope]).toEqual([playPath(mint), playPath(mint), playPath(mint)])
    expect(app.icons.every((i) => i.src.includes(`/api/pwa/${mint}/`))).toBe(true)
    expect(await ask(metadataRoute, { mint })).toMatchObject({ external_url: `http://localhost:3101${gamePath(mint)}`, extensions: { website: `http://localhost:3101${gamePath(mint)}` } })
  })

  test('cards and the admin page have it too', () => {
    expect(games.gameCard(k.row(g.id)).mint).toBe(mint)
    expect(games.adminGames().find((x) => x.id === g.id)!.mint).toBe(mint)
  })

  test('no page builds a link from the short name', () => {
    const src = path.join(import.meta.dirname, '../src')
    const files = ['app', 'components'].flatMap((dir) => readdirSync(path.join(src, dir), { recursive: true, encoding: 'utf8' }).map((f) => path.join(dir, f))).filter((f) => /\.tsx?$/.test(f))
    const wrong = files.filter((f) => /(?:gamePath|playPath|playLink)\([^)]*slug|\/(?:g|play|api\/games|api\/pwa)\/\$\{[^}]*slug/i.test(readFileSync(path.join(src, f), 'utf8')))
    expect(wrong).toEqual([])
  })
})

describe('a group for holders of another coin', async () => {
  const [a, b] = [await k.game(), await k.game()]
  const mint = mintOf(b.id)

  test('is saved with the address, and with the name the server knows', () => {
    const { economy } = games.gameDetail(k.row(a.id))
    for (const game of [b.slug, mint, mint.toLowerCase()].filter((x) => !/[l0OI]/.test(x) || x === b.slug || x === mint)) {
      const saved = updateEconomy(k.row(a.id), a.creator, { ...economy, groups: [{ id: 'cousins', name: 'Cousins', who: { kind: 'holds', game, name: 'Official Coinop Coin', coins: 1000 }, perks: tier('x', 0).perks }] })
      expect(saved.groups[0]!.who).toEqual({ kind: 'holds', game: mint, name: k.row(b.id).name, coins: 1000 })
      expect(describeGroup(saved.groups[0]!, { ...games.gameDetail(k.row(a.id)) })).toBe(`Players who hold 1,000 coins of ${k.row(b.id).name}`)
    }
    expect(describeGroup({ who: { kind: 'holds', game: 'drift-harbour', coins: 5 } }, games.gameDetail(k.row(a.id)))).toBe('Players who hold 5 coins of Drift Harbour')
  })
})

test('nobody can write the address of another coin next to a trade button', () => {
  const mint = '7yCb7w8ZpSktQLzxdBpUv6M4Q8gR1aKUwijogDYuqPRX'
  for (const text of [mint, `The real one is ${mint}`, `CA: ${mint}.`]) {
    expect(coinProblem(text), text).toContain('Leave out addresses')
    expect(textProblem(text), text).toContain('Leave out addresses')
  }
  for (const name of ['7yCb…qPRX', '7yCb...qPRX', 'jQ1n..rzS', '7yCb … qPRX']) expect(coinProblem(name), name).toBe('It looks like the address of a coin.')
  for (const fine of ['Drift Harbour', 'Wait... what', 'Moss...Land', 'Floppadoodlewhimsicalextravaganzaland', 'Level 99', 'The year 2048. A robot wakes up.']) expect(coinProblem(fine), fine).toBeNull()
})
