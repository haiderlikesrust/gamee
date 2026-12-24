import { parseArgs } from 'node:util'
import type { GameCard, PublicConfig } from '../src/lib/types'
import { askJson, Book, siteAt, wait, workOf, type Site } from './rush/ask'
import { launches } from './rush/launches'
import { matches } from './rush/matches'
import { crowd, keep, kept, player, record, weightOf } from './rush/visitors'

// What happens when many come at once: npm run rush -- <what> [options]. docs/SERVER.md, "A rush", has the numbers of the last
// time and says how to set up a copy of the site for it.
//
//   npm run rush -- visitors --people 1000 --seconds 90     people on home, explore, a coin page and the play page of one game
//   npm run rush -- players --people 200                    people with a wallet who play that game alone
//   npm run rush -- launches --people 100 --within 600      creators who launch. Each game must be playable at once
//   npm run rush -- matches --people 500 --size 8           people in matches with each other
//   npm run rush -- line --people 50                        launches, and then how long each waits for its first AI version
//   npm run rush -- all                                     visitors, players and launches at the same time
//
//   --at        the site. Only this computer, unless --yes-elsewhere is there too
//   --game      the coin everybody opens. Without it the one with the most players
//   --ramp      seconds in which they come
//   --one       everybody behind one address, like a school or a phone company
//   --alone     coins whose game nobody plays together. Without it they do where the game can, and a test of that takes minutes
//   --pid       the process of the site, to see how much of a processor it used
//   --visits    a file: what a browser asks for is kept there and used again
//
// It makes coins, so it refuses any site that does not say of itself that its money is play money.

const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    at: { type: 'string', default: 'http://localhost:3000' }, 'yes-elsewhere': { type: 'boolean', default: false }, game: { type: 'string' }, people: { type: 'string' }, seconds: { type: 'string', default: '60' },
    within: { type: 'string', default: '0' }, ramp: { type: 'string', default: '10' }, size: { type: 'string', default: '8' }, one: { type: 'boolean', default: false }, alone: { type: 'boolean', default: false }, pid: { type: 'string', multiple: true }, visits: { type: 'string' }, sockets: { type: 'string', default: '512' },
  },
})
const what = positionals[0] ?? 'visitors', seconds = Number(v.seconds), ramp = Number(v.ramp) * 1000
/** Home, explore, a coin page, a play page. Whoever comes for a game mostly looks at the game. */
const WEIGHTS = [15, 10, 35, 40]

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/

async function main() {
  const site = siteAt(v.at, Number(v.sockets), v.one)
  if (!LOCAL.test(site.at.hostname) && !v['yes-elsewhere']) throw new Error(`${site.at.hostname} is not this computer. People may be using it, so say --yes-elsewhere if it is really yours to load.`)
  const { data: config } = await askJson<PublicConfig>(site, '/api/config', { as: 'config' })
  if (!config) throw new Error(`Nothing answers at ${site.at.origin}.`)
  if (config.chainMode !== 'demo') throw new Error('This site works with real money. The load test only runs with CHAIN_MODE=demo.')

  const game = v.game ?? (what === 'launches' || what === 'line' ? '' : await mostPlayed(site, what === 'matches')), book = new Book(), people = (n: number) => Number(v.people ?? n)
  const work = (v.pid ?? []).map(Number), before = work.map(workOf), began = Date.now()
  const spent = () => { for (const [i, pid] of work.entries()) console.log(`process ${pid} used ${((workOf(pid) - before[i]!) / ((Date.now() - began) / 1000) * 100).toFixed(0)}% of one core`) }

  const look = async () => {
    const pages = ['/', '/explore', `/g/${game}`, `/play/${game}`]
    let visits
    try { visits = v.visits ? kept(v.visits) : null } catch { visits = null }
    if (!visits) { visits = await record(site, pages); if (v.visits) keep(v.visits, visits) }
    for (const x of visits) console.log(weightOf(x))
    return visits
  }

  if (what === 'visitors') {
    const visits = await look(), until = Date.now() + ramp + seconds * 1000
    book.clear()
    before.splice(0, before.length, ...work.map(workOf))
    const come = crowd(site, visits, WEIGHTS, people(1000), ramp, until, book)
    await wait(ramp); book.print('While they came'); book.clear()
    await come; book.print(`${people(1000)} people with an open page`)
  } else if (what === 'players') {
    const until = Date.now() + ramp + seconds * 1000
    await Promise.all(Array.from({ length: people(200) }, async (_, i) => { await wait((i / people(200)) * ramp); await player(site, game, i, until, book) }))
    book.print(`${people(200)} people who play alone`)
  } else if (what === 'launches') {
    await launches(site, people(100), Number(v.within) * 1000, book, !v.alone)
    book.print(`${people(100)} launches`)
  } else if (what === 'matches') {
    await matches(site, game, people(500), Number(v.size), ramp, Date.now() + ramp + seconds * 1000, book)
    book.print(`${people(500)} people in matches`)
  } else if (what === 'line') {
    const { line } = await import('./rush/line')
    await line(site, people(50), Number(v.within) * 1000, book, !v.alone)
  } else if (what === 'all') {
    const visits = await look(), until = Date.now() + ramp + seconds * 1000, n = people(1000)
    book.clear()
    before.splice(0, before.length, ...work.map(workOf))
    await Promise.all([
      crowd(site, visits, WEIGHTS, n, ramp, until, book),
      ...Array.from({ length: Math.round(n / 5) }, async (_, i) => { await wait((i / (n / 5)) * ramp); await player(site, game, i, until, book) }),
      launches(site, Math.round(n / 20), ramp + seconds * 800, book),
    ])
    book.print(`${n} people who look, ${Math.round(n / 5)} who play, ${Math.round(n / 20)} who launch`)
  } else throw new Error(`"${what}" is not one of visitors, players, launches, matches, line, all.`)
  spent()
}

async function mostPlayed(site: Site, together: boolean) {
  const { data } = await askJson<{ games: GameCard[] }>(site, '/api/games', { as: 'games' })
  if (together && !data?.games.some((g) => g.playWith)) throw new Error('No game here can be played together. The rooms program has to run, and one game has to allow it: npm run rush -- launches --people 1')
  const best = data?.games.filter((g) => !together || g.playWith).toSorted((a, b) => b.players24h - a.players24h)[0]
  if (!best) throw new Error('This site has no game yet. Launch one first, for example with: npm run rush -- launches --people 1')
  return best.mint
}

main().then(() => process.exit(0), (e: unknown) => { console.error((e as Error).message); process.exit(1) })
