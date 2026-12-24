import { vi } from 'vitest'
import { createLobby } from '../rooms/lobby'
import { macOf, NONCE, PROOF, proofOf } from '../rooms/key'
import type { MakeGame } from '../rooms/kit/games'
import { createPlayer, type Player } from '../rooms/kit/player'
import { chance, fakeTime } from '../rooms/kit/time'
import { toLobby } from '../rooms/kit/wire'
import { openTicket, readMatches, type RoomWay, type Together } from '../src/lib/rooms'
import type { Manifest, Settings } from '../src/lib/types'
import { freshAddress, SECOND, type Kit, type Match, type Matches, type Stage, type Who } from './match-stage'

// The same matches with the real program of rooms/: our site signs the tickets, pretend players carry them into a room, the
// room says "ask", and the site asks the program. Only the network and the clock are pretended.

/** Where the real program would be. Give it to kit() as ROOMS_URL. */
export const ROOMS_URL = 'http://localhost:3699'
export const ROOMS: Manifest['rooms'] = [
  { way: 'team', most: 8, line: 'Up to {n} together.', bots: true },
  ...(['last', 'race', 'fight'] as const).map((as) => ({ way: 'versus' as const, as, most: 8, line: 'Up to {n}.', bots: true })),
]
/** The creator has switched it on, and our room test has passed. */
export function together(k: Kit, game: string, t: Together, rooms: Manifest['rooms'] = ROOMS) {
  const row = k.row(game)
  if (!k.get('SELECT 1 FROM versions WHERE game_id = ? AND n = ? AND rooms IS NOT NULL', game, row.version_n!)) {
    k.publish(game, { rooms })
    k.run(`UPDATE versions SET rooms = 'works' WHERE game_id = ? AND n = ?`, game, k.row(game).version_n!)
  }
  k.run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ ...(JSON.parse(k.row(game).settings) as Settings), together: t }), game)
}
/** Somebody plays alone, so that whoever comes next is not the only one here. */
export function somebodyAlone(k: Kit, game: string) {
  const id = `alone-${Math.random().toString(36).slice(2)}`, now = Date.now()
  k.run('INSERT INTO sessions(id, game_id, version_n, wallet, tier, started_at, last_seen, runs) VALUES(?,?,1,NULL,?,?,?,1)', `s-${id}`, game, 'everyone', now, now)
  k.run('INSERT INTO runs(id, session_id, game_id, wallet, started_at) VALUES(?,?,?,NULL,?)', id, `s-${id}`, game, now)
}

/** What a player does in his match. */
interface Script { done?: number; over?: number; score: number; says: number[] | null }
const played = (s: Script): MakeGame => () => {
  let said = false
  return {
    on() {}, seen() {}, digest: () => '', state: () => new Uint8Array(8), score: () => s.score, places: () => s.says,
    think(clock, hands, _, host) {
      if (s.done !== undefined && clock >= s.done && !said) { said = true; hands.done() }
      if (host && s.over !== undefined && clock >= s.over) hands.over()
    },
  }
}

export async function realStage(k: Kit, M: Matches): Promise<Stage> {
  const E = await import('../src/lib/server/env'), R = await import('../src/lib/server/rooms'), mac = macOf(E.programKey())
  type Program = { lobby: ReturnType<typeof createLobby>; time: ReturnType<typeof fakeTime>; ids: Set<string>; at: number }
  /** A program for every match, so that nobody comes into the match of another case. */
  const programs = new Set<Program>()
  let down = false, seed = 0
  const forGame = (p: Program, ms: number) => { for (let left = ms; left > 0; left -= 100) { const n = Math.min(left, 100); k.pass(n); p.time.run(n) } p.at = Date.now() }

  // What rooms/server.ts answers over the network, with the real questions of rooms/ask.ts.
  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string>; body?: string }) => {
    if (down || !url.startsWith(ROOMS_URL)) throw new Error('offline')
    const path = url.slice(ROOMS_URL.length), body = init.body ? JSON.parse(init.body) as { ids?: string[]; code?: string; game?: string } : {}
    const what = path === '/rooms/matches' ? 'matches' : path === '/rooms/stats' ? 'stats' : `look:${body.code}`
    if (init.headers.Authorization !== `Bearer ${mac(what)}`) return new Response('no', { status: 401 })
    let answer: unknown
    if (what === 'matches') answer = { matches: body.ids!.map((id) => {
      const p = [...programs].find((x) => x.ids.has(id))
      if (!p) return null
      // A short wait of the test is one for the program too.
      const late = Date.now() - p.at
      if (late > 0 && late <= 30 * SECOND) { p.time.run(late); p.at = Date.now() }
      return p.lobby.matches([id], p.time.now())[0]
    }) }
    else if (what === 'stats') answer = { people: 0, games: {}, open: {} }
    else answer = [...programs].map((p) => p.lobby.look(body.game!, body.code!, p.time.now())).find((l) => l.people > 0) ?? { names: [], people: 0, most: 0, way: null, phase: 'waiting', left: null }
    const text = JSON.stringify(answer)
    return new Response(text, { headers: { [PROOF]: proofOf(mac, init.headers[NONCE]!, text) } })
  })
  M.askWith()

  return {
    down: (is) => { down = is },
    kill: () => programs.clear(),
    reset: () => { down = false; programs.clear() },
    async begin(game, who: Who[], o = {}) {
      const way: RoomWay = o.way ?? 'versus', link = o.met === 'link'
      together(k, game, { way: 'both', as: o.as ?? 'last' })
      somebodyAlone(k, game)
      const time = fakeTime(), lobby = createLobby({ mac, today: Date.now, random: chance(++seed), oops: (e) => { throw e } }), p: Program = { lobby, time, ids: new Set(), at: Date.now() }
      programs.add(p)
      const tick = () => { lobby.tick(time.now()); time.after(25, tick) }
      tick()
      const runs: Match['runs'] = [], scripts: Script[] = [], players: Player[] = []
      let code: string | undefined
      for (const w of who) {
        const got = await R.enterRoom(k.row(game), { want: link ? 'friends' : 'any', way, ...(code ? { code } : {}), ...(w.session ? { sessionId: w.session } : {}) }, w.w, w.from ?? freshAddress())
        if ('nobody' in got) throw new Error('Nobody is here')
        const t = openTicket(got.ticket, mac, Date.now())!
        if (link) code = t.room!
        runs.push({ sessionId: got.session.sessionId, runId: t.id })
        const s: Script = { score: 10, says: null }; scripts.push(s)
        let ticket: string | null = got.ticket
        const me = createPlayer({ time, connect: toLobby(lobby, time, { ping: 40 }, seed * 100 + players.length), ticket: () => { const x = ticket; ticket = null; return x }, game: played(s), loads: 300 })
        players.push(me); me.enter(link ? code! : null)
        forGame(p, 100)
      }
      // Friends press "Start", strangers never have to.
      const wait = (what: () => boolean, most: number) => { for (let n = 0; !what(); n += 50) { if (n > most) throw new Error(`Waited too long in ${game}: ${JSON.stringify(players.map((x) => [x.room?.phase, x.closed, x.asks]))}`); forGame(p, 50) } }
      if (link) { wait(() => players.every((x) => x.room?.people.length === who.length && x.room.people.every((y) => y.state === 'here')), 30_000); players[0]!.say({ t: 'start' }) }
      wait(() => players.every((x) => x.asks.some((a) => a.what === 'start')), 40_000)
      const id = players[0]!.asks.find((a) => a.what === 'start')!.match
      p.ids.add(id)
      await o.then?.()
      if (!o.quiet) await M.startMatch(k.row(game), id)
      wait(() => players.every((x) => x.room?.phase === 'match'), 10_000)
      forGame(p, 200)
      return {
        id, runs,
        worth: (i) => M.worthOfMatch(id, runs[i]!.runId), got: (i) => M.matchGot(id, runs[i]!.runId),
        async end(dones, e = {}) {
          const length = (e.length ?? Math.max(...dones.map((d) => d ?? 0)) + 1) * SECOND, clock = () => players[0]!.clock()
          p.at = Date.now()
          const jobs: { at: number; fn: () => void }[] = []
          players.forEach((x, i) => {
            const sat = e.seats?.[i], done = sat && 'done' in sat ? sat.done : dones[i] == null ? null : dones[i]! * SECOND
            Object.assign(scripts[i]!, { score: sat?.score ?? 10, says: sat?.says ?? null, ...(done != null ? { done } : {}), ...(e.why === 'host' ? { over: length } : {}) })
            if (sat?.out != null) jobs.push({ at: sat.out, fn: () => x.leave() })
            if (sat?.away) jobs.push({ at: 1000, fn: () => x.hide(true) }, { at: 1000 + Math.min(sat.away, 58_000), fn: () => x.hide(false) })
          })
          const go = (to: number) => { while (clock() < to) { for (const j of jobs.splice(0)) { if (j.at <= clock()) j.fn(); else jobs.push(j) } forGame(p, Math.min(100, Math.max(1, to - clock()))) } }
          go(length / 2); await e.during?.(); p.at = Date.now(); go(length)
          if (e.why === 'restart') lobby.halt(time.now())
          const over = () => lobby.matches([id], time.now())[0]?.phase === 'over'
          for (let n = 0; !over(); n += 100) { if (n > 60_000) throw new Error(`It never ended: ${JSON.stringify(lobby.matches([id], time.now()))}`); forGame(p, 100) }
          p.at = Date.now()
          for (const x of players) x.leave()
          if (e.ask !== false) await M.overMatch(k.row(game), id)
        },
      }
    },
  }
}
