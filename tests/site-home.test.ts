import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { describe, expect, test } from 'vitest'
import { contest, DAY, event, fees, HOUR, kit, plan, wallet } from './kit'

// What the home page and the cards show about the whole site.

const k = await kit('site')
const { games, rounds, run } = k
const { featured, kinds, latest, pulse } = await import('../src/lib/server/activity')
const { listGames } = await import('../src/lib/server/explore')
const { shareImage, SHARE_SIZE } = await import('../src/lib/server/share')
const creator = await import('../src/lib/server/creator')
const { templatesOnDisk } = await import('../src/lib/server/ai/templates')

const paying = { treasury: plan({ fees: fees({ prizes: 50, events: 50 }), contests: [contest({ share: 10 }), contest({ id: 'week', name: 'The long hunt', every: 'week', share: 40 })] }) }
const say = (id: string, type: string, message: string, level = 'info') => run('INSERT INTO events(game_id, ts, type, level, message) VALUES(?,?,?,?,?)', id, Date.now(), type, level, message)

test('a site without games is quiet, and shows only kinds that can be built', async () => {
  expect(latest()).toEqual([])
  expect(await pulse()).toEqual({ games: 0, players: 0, building: 0, prizesUsd: 0 })
  expect(featured()).toEqual([])
  expect(kinds().map((x) => x.id)).toEqual(templatesOnDisk())
  expect(kinds().every((x) => x.games === 0)).toBe(true)
})

describe('the prize on a card', () => {
  test('is the contest with the most to win, and an event as soon as one is on', async () => {
    const g = await k.game(paying)
    expect(games.gameCard(k.row(g.id)).prize).toBeNull()
    rounds.openRounds(g.id)
    const week = games.gameCard(k.row(g.id)).prize!
    expect([week.name, week.event]).toEqual(['The long hunt', false])
    expect(week.usd).toBeGreaterThan(0)
    // The same number as on the page of the game.
    expect(week.usd).toBeCloseTo(games.gameDetail(k.row(g.id)).contests.find((c) => c.id === 'week')!.prizeUsd, 6)

    creator.planEvent(k.row(g.id), g.creator, event(2 * HOUR, DAY))
    expect(games.gameCard(k.row(g.id)).prize!.event).toBe(false)
    k.pass(3 * HOUR)
    rounds.openRounds(g.id)
    expect(games.gameCard(k.row(g.id)).prize).toMatchObject({ name: 'Boss weekend', event: true })
    expect(featured()[0]!.id).toBe(g.id)
  })
})

describe('lately on the site', () => {
  test('one busy game does not fill it, and nor does one kind of news', async () => {
    const [a, b, c] = [await k.game(), await k.game(), await k.game()]
    for (let i = 0; i < 9; i++) for (const g of [a, b, c]) { say(g.id, 'burn', `The treasury took ${i} RAIN out of the supply for good.`, 'good'); k.pass(1000) }
    say(a.id, 'round', 'Boss weekend has started. The prize is set aside. More words that nobody needs here.', 'good')
    say(a.id, 'published', 'Version 1 is live.', 'good')
    const news = latest(50)
    for (const keys of [news.map((n) => n.kind as string), news.map((n) => n.game.slug)]) {
      expect(Math.max(...keys.map((x) => keys.filter((y) => y === x).length))).toBeLessThanOrEqual(2)
    }
    expect(news.map((n) => n.ts)).toEqual(news.map((n) => n.ts).sort((x, y) => y - x))
    expect(news.find((n) => n.kind === 'event')!.text).toBe('Boss weekend has started.')
    // The version every game starts with is not news.
    expect(news.some((n) => n.kind === 'built')).toBe(false)
  })
  test('a game that is not live is not mentioned', async () => {
    const g = await k.game()
    say(g.id, 'burn', 'The treasury took 5 RAIN out of the supply for good.', 'good')
    expect(latest(50).some((n) => n.game.slug === g.slug)).toBe(true)
    run(`UPDATE games SET status = 'failed' WHERE id = ?`, g.id)
    expect(latest(50).some((n) => n.game.slug === g.slug)).toBe(false)
  })
  test('a run without a point is not news', async () => {
    const g = await k.game()
    k.played(g.id, wallet(), 0)
    expect(latest(50).some((n) => n.game.slug === g.slug && n.kind === 'score')).toBe(false)
    k.played(g.id, wallet(), 7)
    expect(latest(50).find((n) => n.game.slug === g.slug && n.kind === 'score')!.text).toBe('Best score of the day: 7.')
  })
  test('the numbers count players once', async () => {
    const g = await k.game(); const ann = wallet(); const before = (await pulse()).players
    k.played(g.id, ann, 10); k.played(g.id, ann, 20); k.played(g.id, wallet(), 5)
    expect((await pulse()).players).toBe(before + 2)
    expect(listGames({ sort: 'played' })[0]!.players24h).toBeGreaterThanOrEqual(2)
  })
})

test('a version shows its picture and the part it was made for', async () => {
  const g = await k.game()
  expect(games.gameDetail(k.row(g.id)).versions[0]).toMatchObject({ n: 1, picture: null, milestone: null })
  writeFileSync(path.join(k.DATA, 'games', g.id, 'v1', 'screenshot.jpg'), 'x')
  expect(games.gameDetail(k.row(g.id)).versions[0]!.picture).toBe(`/api/play/${g.id}/1/screenshot.jpg`)
})

test('the picture for chats is a JPEG in the right size, with and without a logo, and is made once', async () => {
  const g = await k.game()
  mkdirSync(path.join(k.DATA, 'uploads'), { recursive: true })
  const plain = (name: string, size: number, background: string) => sharp({ create: { width: size, height: size, channels: 3, background } }).webp().toFile(path.join(k.DATA, 'uploads', name))
  await Promise.all([plain('cover1.webp', 640, '#225588'), plain('logo1.webp', 128, '#cc2222')])
  await expect(shareImage(k.row(g.id), '/uploads/missing.webp')).rejects.toMatchObject({ status: 404 })
  for (const logo of ['', '/uploads/logo1.webp']) {
    run('UPDATE games SET logo = ? WHERE id = ?', logo, g.id)
    const made = await shareImage(k.row(g.id), '/uploads/cover1.webp')
    expect(await sharp(made).metadata()).toMatchObject({ format: 'jpeg', ...SHARE_SIZE })
    const { data, info } = await sharp(made).raw().toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)]
    // The logo sits in the lower left corner, and the play button in the middle.
    expect(at(122, 508)[0]! > 150).toBe(logo !== '')
    expect(at(560, 315).every((v) => v > 240)).toBe(true)
    expect(Buffer.from(await shareImage(k.row(g.id), '/uploads/cover1.webp')).equals(Buffer.from(made))).toBe(true)
  }
})
