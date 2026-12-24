import { vi } from 'vitest'
import { createLobby } from '../rooms/lobby'
import { macOf, NONCE, PROOF, proofOf } from '../rooms/key'
import type { Bench } from '../rooms/kit/bench'
import { chance, fakeTime } from '../rooms/kit/time'
import { CHAT_OFF } from '../src/lib/chat-wire'
import type { Together } from '../src/lib/rooms'
import type { Settings } from '../src/lib/types'
import { ROOMS_URL, somebodyAlone, together } from './match-real'
import { freshAddress, type Kit, type Matches } from './match-stage'
import { createPage, type PageOptions } from './together-kit'

export type OurPage = ReturnType<Awaited<ReturnType<typeof whole>>['page']>

// All of it at once: the real link of the page, the real functions of our site with its database and its money, and the real
// rooms. Only the network, the clock and the games are pretended. For what happens between them when a connection breaks.

export async function whole(k: Kit, M: Matches) {
  const E = await import('../src/lib/server/env'), R = await import('../src/lib/server/rooms'), P = await import('../src/lib/server/play'), mac = macOf(E.programKey())
  const time = fakeTime(), today = () => Date.now()
  let seed = 0, down = false
  const make = () => createLobby({ mac, today, random: chance(++seed), oops: (e) => { throw e } })
  const b = { time, today, mac, lobby: make(), site: { word: () => Math.random().toString(36).slice(2, 12).padEnd(16, 'x') } } as unknown as Bench & { lobby: ReturnType<typeof make> }
  const tick = () => { b.lobby.tick(time.now()); time.after(10, tick) }; tick()

  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string>; body?: string }) => {
    if (down || !url.startsWith(ROOMS_URL)) throw new Error('offline')
    const path = url.slice(ROOMS_URL.length).split('?')[0]!, body = init.body ? JSON.parse(init.body) as { ids?: string[]; code?: string; game?: string; id?: string } : {}
    if (path === '/rooms/stats') b.lobby.chatOff(url.endsWith(`?${CHAT_OFF}`))
    const text = path === '/rooms/report' ? JSON.stringify(b.lobby.report(body.id!, time.now())) : JSON.stringify(path === '/rooms/matches' ? { matches: b.lobby.matches(body.ids!, time.now()) } : path === '/rooms/stats' ? b.lobby.stats(time.now()) : b.lobby.look(body.game!, body.code!, time.now()))
    return new Response(text, { headers: { [PROOF]: proofOf(mac, init.headers[NONCE]!, text) } })
  })
  M.askWith()

  return {
    b, R, P,
    /** The program does not answer our site. Players do not notice. */
    down: (is: boolean) => { down = is },
    /** The program starts again and knows nothing. */
    restart() { (b as { lobby: unknown }).lobby = make() },
    open(game: string, as: NonNullable<Together['as']>, minutes = 0) {
      together(k, game, { way: 'versus', as }, [{ way: 'versus', as, most: as === 'turns' ? 2 : 8, line: 'Up to {n}.', bots: true }])
      k.run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ ...(JSON.parse(k.row(game).settings) as Settings), minutes }), game)
      somebodyAlone(k, game)
    },
    page(game: string, o: PageOptions & { w: string | null; from?: string }) {
      const it = { at: o.from ?? freshAddress(), wallet: o.w }
      const page = createPage(b, { thinks: 120, ...o, ours: {
        enter: (body) => R.enterRoom(k.row(game), body, it.wallet, it.at),
        worth: (match, session) => R.worthFor(k.row(game), match, session), got: (match, session) => R.gotFrom(k.row(game), match, session), report: (id, session) => R.reportFrom(k.row(game), id, session),
      } })
      return Object.assign(page, { from: it.at, /** Another network, or somebody signs in: from the next question on. */ now(as: Partial<typeof it>) { Object.assign(it, as) } })
    },
    /** Lets time go by on every clock, and every answer of the site arrive in between. */
    async pass(ms: number, until: () => boolean = () => false) {
      for (let t = 0; t < ms; t += 20) {
        k.pass(20); time.run(20)
        for (let i = 0; i < 3; i++) await new Promise<void>((go) => { setImmediate(go) })
        if (until()) return true
      }
      return until()
    },
  }
}
