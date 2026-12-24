import sharp from 'sharp'
import { afterEach, describe, expect, test } from 'vitest'
import { SORT_IDS } from '../src/lib/explore'
import { blankEconomy } from '../src/lib/rules'
import type { Draft } from '../src/lib/types'
import { contest, DAY, event, fees, HOUR, kit, plan, wallet } from './kit'

// The site's own coin: named by one server setting, first in every list, and out of reach for everybody else.

const MINT = 'CgMiv9LbNyy1NRtbeocPeFhmMBADYVfhHayCNqKC34aW'
const [owner, stranger] = [wallet(), wallet()]
const k = await kit('platform', { PLATFORM_MINT: MINT, ADMIN_WALLETS: `${wallet()}, ${owner}` })
const { games, launch, rounds, run } = k
const { env } = await import('../src/lib/server/env')
const { platformState, platformWarning } = await import('../src/lib/server/platform')
const { featured } = await import('../src/lib/server/activity')
const { listGames } = await import('../src/lib/server/explore')
const { planEvent } = await import('../src/lib/server/creator')
const { saveImage } = await import('../src/lib/server/uploads')
const { coinProblem, nameProblem } = await import('../src/lib/server/wording')

const SORTS = SORT_IDS
const paying = { treasury: plan({ fees: fees({ prizes: 50, events: 50 }), contests: [contest({ share: 10 })] }) }
const [first, own, third] = [await k.game(paying), await k.game(paying), await k.game(paying)]
const ids = (q: Parameters<typeof listGames>[0]) => listGames(q).map((g) => g.id)

describe('a setting that does not work changes nothing', () => {
  afterEach(() => { env().PLATFORM_MINT = MINT })
  const quiet = () => {
    for (const sort of SORTS) expect(listGames({ sort }).some((g) => g.platform)).toBe(false)
    expect(ids({ sort: 'new' })).toHaveLength(3)
    expect(games.gameDetail(k.row(own.id)).platform).toBe(false)
  }

  test('not set', () => {
    env().PLATFORM_MINT = undefined
    quiet()
    expect(platformState()).toEqual({ is: 'unset' })
    expect(platformWarning()).toBeNull()
  })

  test('not an address, not from here, wrong capitals, and not live: the page and the log say why', () => {
    const mint = k.row(own.id).mint!
    const cases: [string, string][] = [['Ploot', 'This is not the address'], ['1'.repeat(44), 'No coin with this address'], [mint.toLowerCase(), 'some capitals are different'], ["' OR 1=1 --", 'This is not the address']]
    for (const [set, why] of cases) {
      env().PLATFORM_MINT = set
      quiet()
      expect(platformState()).toMatchObject({ is: 'broken', mint: set, why: expect.stringContaining(why) })
      expect(platformWarning()).toContain(why)
    }
    env().PLATFORM_MINT = mint
    run(`UPDATE games SET status = 'launching' WHERE id = ?`, own.id)
    expect(listGames().some((g) => g.platform)).toBe(false)
    expect(platformState()).toMatchObject({ is: 'broken', why: expect.stringContaining('is not live') })
    run(`UPDATE games SET status = 'live' WHERE id = ?`, own.id)
  })
})

describe('the coin of the site', () => {
  test('comes first in every order, once', () => {
    run('UPDATE games SET mint = ?, creator = ? WHERE id = ?', MINT, owner, own.id)
    run('UPDATE games SET market_cap_usd = 1 WHERE id = ?', own.id)
    k.played(first.id, stranger, 5)
    for (const sort of SORTS) {
      const list = ids({ sort })
      expect(list[0], sort).toBe(own.id)
      expect(list, sort).toHaveLength(3)
      expect(new Set(list).size, sort).toBe(3)
    }
    // The others keep their order among each other.
    expect(ids({ sort: 'played' }).slice(1)).toEqual([first.id, third.id])
    expect(listGames().map((g) => g.platform)).toEqual([true, false, false])
    expect(games.gameDetail(k.row(own.id)).platform).toBe(true)
    expect(games.gameDetail(k.row(first.id)).platform).toBe(false)
  })

  test('shows in a search or under a filter only when it belongs there', () => {
    const { name } = k.row(own.id)
    expect(ids({ q: name })).toEqual([own.id])
    expect(ids({ q: 'RAIN' })[0]).toBe(own.id)
    expect(ids({ q: k.row(third.id).name })).toEqual([third.id])
    expect(ids({ q: k.row(third.id).mint! })).toEqual([third.id])
    expect(ids({ kind: 'fps' })).toEqual([])
    expect(ids({ kind: 'racer' })[0]).toBe(own.id)
    expect(ids({ creator: first.creator })).toEqual([first.id])
  })

  test('stands in front of an event at the top of the home page', () => {
    planEvent(k.row(third.id), third.creator, event(2 * HOUR, DAY))
    k.pass(3 * HOUR)
    for (const g of [first, own, third]) rounds.openRounds(g.id)
    expect(featured().map((g) => g.id)).toEqual([own.id, third.id, first.id])
    expect(featured(1).map((g) => g.id)).toEqual([own.id])
  })

  test('the admin page hears who launched it', () => {
    expect(platformState()).toMatchObject({ is: 'works', mint: MINT, launchedBy: owner, ours: true })
    expect(platformWarning()).toBeNull()
    run('UPDATE games SET creator = ? WHERE id = ?', stranger, own.id)
    expect(platformState()).toMatchObject({ is: 'works', ours: false })
    expect(platformWarning()).toContain('not in ADMIN_WALLETS')
    run('UPDATE games SET creator = ? WHERE id = ?', owner, own.id)
  })
})

describe('its name', async () => {
  const logo = await saveImage(await sharp({ create: { width: 64, height: 64, channels: 3, background: '#ffcf4a' } }).png().toBuffer(), { width: 512, height: 512 })
  const draft = (more: Partial<Draft> = {}) => ({ name: 'Lamp Oil', symbol: 'LAMP', logo, description: '', prompt: 'Run and jump over gaps in the sky', builder: 'claude', economy: blankEconomy(), ...more })
  const code = (d: unknown, who: string) => launch.prepareLaunch(d, who, 0n).then(() => 'ok', (e: { code: string }) => e.code)

  const TAKEN = [
    'Ploot', 'PLOOT', 'ploot', 'PL00T', 'Pl0ot', 'PIOOT', 'P1oot', 'P|oot', 'Plooot', 'Plloot', 'Ploots', 'Plootz', 'PlootX', 'Plooto', 'MyPloot', 'myploot', 'XPLOOT', 'Ploot2', 'Pl Oot', 'Pl-oot', 'Ploo.t', 'Plo ot', 'p l o o t', 'The Ploot Coin', 'Ploot Games',
    'Plöòt', 'Рloot', '𝐏𝐥𝐨𝐨𝐭', 'ＰＬＯＯＴ', 'Plo\u200bot', 'Official Ploot', 'Platform Coin', 'The site’s own coin', 'Launchpad token',
    // Other alphabets, money signs, letters in boxes, pictures and swapped letters.
    'pløøt', 'PŁOOT', 'P£OOT', 'ᑭᒪOOT', '卩ㄥㄖㄖㄒ', 'Ploo†', 'Ploo7', 'PLOO₮', 'PL🅾🅾T', '🅿🅻🅾🅾🆃', '🇵🇱🇴🇴🇹', 'PL○○T', 'Pl⚽🏀t', 'Pl🪙🪙t', 'Pl🪙ot', 'P!oot', 'РІООТ', 'ρlοοτ', 'Pl∅∅t', 'ƤLOOT', 'Lpoot', 'Ploto',
    'The Official Coin', 'Our own coin', 'Native token', 'Pinned coin', 'Coin of this site', 'The token of the platform', '📌 Lamp Oil', '📍Lamp',
  ]
  const FREE = ['Plot Twist', 'The Plot', 'PLOT', 'Plots', 'Loot Goblin', 'LOOT', 'Looter', 'Pluto', 'Platoon', 'Pilot Run', 'Exploit', 'Sploot', 'Sploot the dog', 'SPLOOT', 'DropLoot', 'Drop Loot', 'droploot', 'TOPLOOT', 'Top Loot', 'VIP Loot', 'Deep Loot', 'PumpLoot', 'Group Looters', 'Stop Looting', 'Up Loot', 'Pool Toy', 'Polo Shirt', 'Pilot 007', 'Pop Lootbox', 'Platformer Kid', 'Platform Nine', 'Copper Coin', 'Lamp Oil',
    'Bitcoin Opossum', 'Coin Op', 'Coin Hop', '🔥 OP', 'GG 🎮 P', 'Smørrebrød', 'Привет мир', 'Ελλάδα', 'コイン', '金币', 'Official Trump', 'Main Street Coin', 'The People’s Coin', 'Pinned Down', 'Our Coin', 'Go!', '🇨🇴 Colombia', '🇵🇱 Poland', 'Platform 9¾']

  test.each(TAKEN)('nobody else gets “%s”', async (name) => {
    expect(nameProblem(name)).not.toBeNull()
    expect(await code(draft({ name }), stranger)).toBe('bad_name')
  })

  test('ordinary names stay free', () => {
    for (const name of FREE) expect(nameProblem(name), name).toBeNull()
  })

  test('a description cannot say that this is the coin of the site either', async () => {
    for (const text of ['The coin of this site.', 'The official token of this platform.', 'The site’s own coin', 'Official launchpad coin', 'The coin of PL00T', 'pløøt team coin', 'From the owners of this website']) {
      expect(coinProblem(text), text).not.toBeNull()
      expect(await code(draft({ description: text }), stranger), text).not.toBe('ok')
    }
    for (const text of ['A coin for the platform game lovers', 'Collect platform coins and jump.', 'Our coin pays for every hat.', '📌 Read the rules first.', 'Drop loot everywhere', 'We love a dog that does a sploot', 'The plot is simple: loot and run', 'The team behind this game', 'Works on every platform. Coin prizes every day.']) expect(coinProblem(text), text).toBeNull()
  })

  test('the ticker is taken too', async () => {
    for (const symbol of ['PLOOT', 'PL00T', 'PIOOT', 'PLOOTS', 'XPLOOT']) expect(await code(draft({ symbol }), stranger), symbol).toBe('bad_symbol')
    for (const symbol of ['PLOT', 'LOOT', 'SPLOOT', 'TOPLOOT', 'COIN', 'LAMP']) expect(await code(draft({ symbol }), stranger), symbol).toBe('ok')
  })

  test('the owner can launch it, and it is a coin like every other', async () => {
    const p = await launch.prepareLaunch(draft({ name: 'Ploot', symbol: 'PLOOT', description: 'The coin of Ploot itself.' }), owner, 0n)
    expect(k.row(p.gameId)).toMatchObject({ name: 'Ploot', symbol: 'PLOOT', slug: 'ploot', creator: owner })
    // Its name does not make it the coin of the site. Only the setting does.
    run(`UPDATE games SET status = 'live' WHERE id = ?`, p.gameId)
    expect(games.gameCard(k.row(p.gameId)).platform).toBe(false)
    for (const t of ['versions', 'events']) run(`DELETE FROM ${t} WHERE game_id = ?`, p.gameId)
    run(`DELETE FROM games WHERE id = ?`, p.gameId)
  })

  test('that is for the wallets in ADMIN_WALLETS and nobody else, whatever is sent along', async () => {
    const d = { ...draft({ name: 'Ploot' }), creator: owner, wallet: owner, platform: true, admin: true }
    for (const who of [stranger, first.creator, owner.toLowerCase(), `${owner} `, '']) expect(await code(d, who), who).toBe('bad_name')
    const p = await launch.prepareLaunch({ ...draft(), platform: true }, stranger, 0n)
    run(`UPDATE games SET status = 'live' WHERE id = ?`, p.gameId)
    expect(games.gameCard(k.row(p.gameId)).platform).toBe(false)
  })

  test('the owner gets the name and nothing more', async () => {
    expect(nameProblem('Ploot support team', true)).toContain('support team')
    expect(nameProblem('Кoinop', true)).toContain('one alphabet')
    expect(coinProblem('Made by Ploot.')).toContain('Ploot')
    expect(coinProblem('Made by Ploot.', true)).toBeNull()
  })
})
