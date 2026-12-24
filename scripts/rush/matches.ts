import { Socket, type WebSocket } from '../../rooms/ws'
import { readDown, readFromProgram, TO_ALL, writeUp, type MatchWorth, type RoomAnswer, type RoomInfo, type RoomWay } from '../../src/lib/rooms'
import { addressOf, askJson, Book, said, signIn, spread, type Site, wait } from './ask'

// People in matches, through the real doors: a ticket from the site, a socket to the rooms program, and everything a page
// sends while somebody plays. They sit in rooms of friends, because then the number of people in a room is known.
//
// What one person sends is what rooms/kit/measure.ts found out: his figure 15 times a second, two events a second, and the
// host twelve computers and the state of the room on top. That script measures the program alone. This one also loads the site.

const PER_SECOND = 15

export interface Seen { in: number; closed: Map<number, number>; trips: number[]; refused: number }

export async function matches(site: Site, game: string, people: number, size: number, ramp: number, until: number, book: Book): Promise<Seen> {
  const seen: Seen = { in: 0, closed: new Map(), trips: [], refused: 0 }, socks: WebSocket[] = [], timers: NodeJS.Timeout[] = []
  const at = `/api/games/${game}/rooms`
  const person = async (i: number, code: Promise<string | null> | null, tell?: (code: string | null) => void) => {
    const from = addressOf(site, 100_000 + i), me = await signIn(site, `friend-${i}`, from, book), waits = await code
    if (!me || (code && !waits)) { tell?.(null); seen.refused++; return }
    let sessionId: string | undefined, my: string | undefined = waits ?? undefined
    const enter = async () => {
      const { data } = await askJson<RoomAnswer>(site, at, { as: 'a ticket for a match', from, cookie: me.cookie, data: { want: 'friends', way: 'versus' as RoomWay, ...(my && { code: my }), ...(sessionId && { sessionId }) } }, book)
      if (!data || !('ticket' in data)) return null
      sessionId = data.session.sessionId
      return data
    }
    const first = await enter()
    if (!first) { tell?.(null); seen.refused++; return }
    const ws = new Socket(first.url, { origin: site.at.origin, perMessageDeflate: false, headers: { 'x-forwarded-for': from } })
    socks.push(ws)
    let seat = -1, host = -1, era = 1, plays = false, n = 0
    const send = (d: Uint8Array | string) => { if (ws.readyState === ws.OPEN) ws.send(d) }
    ws.on('open', () => send(JSON.stringify({ t: 'enter', ticket: first.ticket })))
    ws.on('error', () => {}).on('close', (c) => { if (seat >= 0) seen.in--; tell?.(null); if (Date.now() < until) seen.closed.set(c, (seen.closed.get(c) ?? 0) + 1) })
    ws.on('message', (d: Buffer, binary) => {
      if (binary) { for (const x of readDown(d)?.items ?? []) if (x.k === 'event' && x.from === seat) seen.trips.push(performance.now() - new Float64Array(x.body.slice(0, 8).buffer)[0]!); return }
      const m = readFromProgram(d.toString())
      if (m?.t === 'welcome') { seat = m.seat; seen.in++; my = m.code; tell?.(m.code) }
      else if (m?.t === 'load') send(JSON.stringify({ t: 'ready', load: m.load }))
      else if (m?.t === 'room') {
        const room = m.room as RoomInfo & { host?: number; era?: number }
        host = room.host ?? -1; era = room.era ?? 1; plays = room.phase === 'match'
        if (tell && (room.phase === 'waiting') && room.people.length === size && room.people.every((p) => p.state === 'here')) send(JSON.stringify({ t: 'start' }))
      } else if (m?.t === 'over') send(JSON.stringify({ t: 'result', match: m.match, score: 10, says: null }))
      else if (m?.t === 'ask') void (async () => {
        await askJson<MatchWorth>(site, `${at}/${m.what === 'start' ? 'start' : 'over'}`, { as: 'about a match', from, cookie: me.cookie, data: { match: m.match, sessionId } }, book)
        if (m.what === 'end') { const next = await enter(); if (next) send(JSON.stringify({ t: 'ticket', ticket: next.ticket })) }
      })()
    })
    timers.push(setInterval(() => {
      if (!plays) return
      n++
      send(writeUp({ k: 'state', body: new Uint8Array(36 + (seat === host ? 480 : 0)).fill(n) }))
      if ((n + i) % 8 === 0) { const b = new Uint8Array(40); new Float64Array(b.buffer)[0] = performance.now(); send(writeUp({ k: 'event', to: TO_ALL, as: null, era: 0, open: null, body: b })) }
      if (seat === host && n % PER_SECOND === 0) send(writeUp({ k: 'keep', era, body: new Uint8Array(200).fill(n) }))
    }, 1000 / PER_SECOND))
  }
  const rooms = Math.floor(people / size)
  await Promise.all(Array.from({ length: rooms }, async (_, r) => {
    await wait((r / rooms) * ramp)
    let tell!: (code: string | null) => void
    const code = new Promise<string | null>((ok) => { tell = ok })
    await Promise.all(Array.from({ length: size }, (_, i) => person(r * size + i, i ? code : null, i ? undefined : tell)))
  }))
  const most = seen.in
  await wait(Math.max(0, until - Date.now()))
  for (const t of timers) clearInterval(t)
  const t = spread(seen.trips)
  console.log(`\n${most} of ${rooms * size} people were in matches of ${size}, ${seen.in} at the end, ${seen.refused} were refused. There and back: half within ${said(t.half)}, 99 of 100 within ${said(t.nearly)}. Closed: ${[...seen.closed].map(([c, n]) => `${n} times ${c}`).join(', ') || 'none'}.`)
  for (const w of socks) w.terminate()
  return seen
}
