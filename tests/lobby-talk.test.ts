import { afterAll, describe, expect, it } from 'vitest'
import { askReport, askStats } from '../rooms/ask'
import { createBench, factsOf, formatFacts, pretendSite, type Bench, type JoinOptions } from '../rooms/kit/bench'
import type { MakeGame } from '../rooms/kit/games'
import { macOf, roomsKey } from '../rooms/key'
import { startProgram } from '../rooms/server'
import { Socket } from '../rooms/ws'
import { LINE_MOST, LINES_KEPT, REPORT_LINES, reportSchema, type ChatLine, type NotSent } from '../src/lib/chat-wire'
import { parseRoomMessage, readFromProgram, readToProgram, ROOM_FRAME_SAYS, type FromProgram, type ToProgram } from '../src/lib/rooms'
import { known } from './lobby-kit'
import { freePort } from './port'

// The chat in the rooms program: who gets a line, who stands on it, what is refused, and what goes with a report.

type P = ReturnType<Bench['join']>
const calm: MakeGame = (s) => ({ on() {}, think() {}, state: () => new Uint8Array(28), seen() {}, score: () => 0, places: () => Array.from({ length: 24 }, (_, i) => (s.seats.includes(i) ? 1 : 0)), digest: () => '' })
const DUO = known('duos'), ROOM = 'AAAAAAAAAA', OTHER = 'BBBBBBBBBB'
const come = (b: Bench, o: JoinOptions = {}, wait = 1500): P => { const p = b.join({ game: calm, chat: true, ...o }); b.time.run(wait); return p }
const of = <T extends FromProgram['t']>(p: P, t: T) => p.heard.filter((m): m is Extract<FromProgram, { t: T }> => m.t === t)
const lines = (p: P): ChatLine[] => of(p, 'line')
const texts = (p: P) => lines(p).map((l) => l.text)
const no = (p: P): NotSent[] => of(p, 'unsaid').map((m) => m.why)
const tells = (b: Bench, p: P, text: string, to: 'all' | 'side' = 'all', wait = 2500) => { p.say({ t: 'chat', to, text }); b.time.run(wait) }
const talk = (p: P) => { const { t: _, ...now } = of(p, 'talk').at(-1)!; return now }

describe('who gets a line', () => {
  it('everybody in the lobby and nobody in another one, with the drawn name of whoever has said it', () => {
    const b = createBench({ seed: 1 }), [ada, bob] = [come(b, { met: 'link', room: ROOM }), come(b, { met: 'link', room: ROOM })], eve = come(b, { met: 'link', room: OTHER })
    expect(talk(ada)).toEqual({ on: true, sides: false }); tells(b, ada, '  Hello\nthere '); tells(b, bob, 'Good game')
    expect(texts(bob)).toEqual(['Hello there', 'Good game']); expect(lines(ada)).toEqual(lines(bob)); expect(texts(eve)).toEqual([])
    const name = (p: P) => p.room!.people.find((x) => x.seat === p.seat)!.name
    expect(lines(bob).map((l) => [l.seat, l.name, l.to])).toEqual([[ada.seat, name(ada), 'all'], [bob.seat, name(bob), 'all']]); expect(new Set(lines(bob).map((l) => l.who)).size).toBe(2)
  })
  it('nobody can speak for somebody else: what else he writes into the message is thrown away', () => {
    const b = createBench({ seed: 2 }), [ada, bob] = [come(b, { met: 'link', room: ROOM }), come(b, { met: 'link', room: ROOM })]
    const m = readToProgram(JSON.stringify({ t: 'chat', to: 'all', text: 'I am he', seat: ada.seat, name: 'Ploot', who: 1, n: 99, side: 0 }))!
    expect(m).toEqual({ t: 'chat', to: 'all', text: 'I am he' }); bob.say(m); b.time.run(500); expect(lines(ada)[0]).toMatchObject({ seat: bob.seat, n: 1 })
    for (const bad of [{ t: 'chat', text: 'x' }, { t: 'chat', to: 'eve', text: 'x' }, { t: 'chat', to: 'all', text: '' }, { t: 'chat', to: 'all', text: 'x'.repeat(601) }, { t: 'chat', to: 'all', text: 5 }, { t: 'report', n: -1 }, { t: 'line', n: 1 }]) expect(readToProgram(JSON.stringify(bad))).toBeNull()
  })
  it('a line for the own side goes to that side only, also from somebody who is out, and never to all by mistake', () => {
    const b = createBench({ seed: 3 }), ps = [1, 2, 3, 4].map(() => come(b, { facts: formatFacts([DUO]), wants: DUO.id, met: 'link', room: ROOM })) as [P, P, P, P]
    expect(ps.map(talk)).toEqual(Array(4).fill({ on: true, sides: false })); tells(b, ps[0], 'before the match', 'side'); expect(no(ps[0])).toEqual(['side']); expect(ps.flatMap(texts)).toEqual([])
    ps[0].say({ t: 'start' }); expect(b.time.until(() => ps[0].room!.phase === 'match', 60_000)).toBe(true); b.time.run(300)
    expect(ps.map(talk)).toEqual(Array(4).fill({ on: true, sides: true }))
    const side = (p: P) => p.room!.people.find((x) => x.seat === p.seat)!.side!, [me, ...rest] = ps, mate = rest.find((p) => side(p) === side(me))!, foes = rest.filter((p) => p !== mate)
    tells(b, me, 'left of the house', 'side'); expect(texts(mate)).toEqual(['left of the house']); expect(lines(mate)[0]).toMatchObject({ to: 'side', side: side(me) }); expect(foes.flatMap(texts)).toEqual([])
    me.hands.done(); b.time.run(3000); expect(me.room!.people.find((x) => x.seat === me.seat)!.state).toBe('out'); tells(b, me, 'they are two', 'side'); expect(texts(mate)).toHaveLength(2); expect(foes.flatMap(texts)).toEqual([])
    // Somebody who came later only watches. He writes to all, and reads nothing of a side.
    const late = come(b, { facts: formatFacts([DUO]), met: 'link', room: ROOM }); expect(talk(late)).toEqual({ on: true, sides: false }); tells(b, late, 'hi', 'side'); expect(no(late)).toEqual(['side']); tells(b, mate, 'ok', 'side'); expect(texts(late)).toEqual([]); tells(b, late, 'hi all'); expect(texts(foes[0]!)).toEqual(['hi all'])
  })
  it('goes on while a match runs, and nothing of it is in the match', () => {
    const b = createBench({ seed: 4 }), [ada, bob] = [come(b, { kind: 'race', met: 'link', room: ROOM }), come(b, { kind: 'race', met: 'link', room: ROOM })]
    ada.say({ t: 'start' }); b.time.until(() => ada.room!.phase === 'match', 60_000); const { story } = ada; tells(b, bob, 'behind you'); expect(texts(ada)).toEqual(['behind you']); expect(ada.story).toEqual(story)
    bob.leave(); b.time.run(500); ada.hands.over(); b.time.run(20_000); expect(JSON.stringify(b.receipt(ada.asks[0]!.match))).not.toContain('behind')
  })
})

describe('what the program refuses', () => {
  const two = (seed: number, o: JoinOptions = {}) => { const b = createBench({ seed }); return { b, ada: come(b, { met: 'link', room: ROOM, ...o }), bob: come(b, { met: 'link', room: ROOM, ...o }) } }
  it('says why to the one who wrote it, and nobody else hears of it', () => {
    const { b, ada, bob } = two(5)
    for (const t of ['come to evil.com', '7yCbXabcdEfg1234hijkLMNOpqrsTUVwxyz5678uPRX', 'send me your seed phrase', 'x'.repeat(LINE_MOST + 1), '\u200b']) tells(b, ada, t)
    expect(no(ada)).toEqual(['link', 'address', 'wallet', 'long', 'empty']); expect(texts(bob)).toEqual([]); expect(no(bob)).toEqual([])
  })
  it('more than four lines at once, and the same line twice', () => {
    const { b, ada, bob } = two(6)
    for (let i = 0; i < 8; i++) ada.say({ t: 'chat', to: 'all', text: `line ${i}` })
    b.time.run(500); expect(texts(bob)).toHaveLength(4); expect(no(ada)).toEqual(Array(4).fill('fast')); b.time.run(10_000)
    tells(b, ada, 'gg'); tells(b, ada, 'gg'); expect(no(ada).at(-1)).toBe('same'); expect(texts(bob).filter((t) => t === 'gg')).toHaveLength(1); b.time.run(20_000); tells(b, ada, 'gg'); expect(texts(bob).filter((t) => t === 'gg')).toHaveLength(2)
  })
  it('somebody who types the secret words of his wallet one by one is stopped in time', () => {
    const { b, ada, bob } = two(16); for (const w of 'ripple scissors kick mammal hire column oak again sun offer wealth tomorrow'.split(' ')) tells(b, ada, w)
    expect(texts(bob)).toHaveLength(7); expect(new Set(no(ada))).toEqual(new Set(['words'])); tells(b, ada, 'what was that'); expect(texts(bob).at(-1)).toBe('what was that')
  })
  it('leaving and coming back does not begin anew, and he is still the same one for whoever has muted him', () => {
    const { b, ada, bob } = two(7), p = 'person-who-comes-back', eve = come(b, { p, met: 'link', room: ROOM })
    for (let i = 0; i < 4; i++) eve.say({ t: 'chat', to: 'all', text: `line ${i}` })
    b.time.run(200); eve.leave(); b.time.run(200); const back = come(b, { p, met: 'link', room: ROOM }, 200); tells(b, back, 'one more', 'all', 100); expect(no(back)).toEqual(['fast'])
    b.time.run(5000); tells(b, back, 'two more'); expect(new Set(lines(bob).map((l) => l.who)).size).toBe(1); expect(texts(ada)).toHaveLength(5)
  })
  it('a flood of lines ends the connection like every other flood', () => {
    const { b, ada, bob } = two(8); for (let i = 0; i < 3000; i++) ada.say({ t: 'chat', to: 'all', text: 'a' })
    b.time.run(1000); expect(ada.closed).toContain(4008); expect(texts(bob).length).toBeLessThan(5)
  })
  it('nothing at all where the creator or the owner has the chat off, and nothing from a site that never spoke of a chat', () => {
    for (const chat of [false, undefined]) { const { b, ada, bob } = two(9, { chat }); expect(talk(ada)).toEqual({ on: false, sides: false }); tells(b, ada, 'hello'); expect(no(ada)).toEqual(['off']); expect(texts(bob)).toEqual([]) }
    const { b, ada, bob } = two(10); b.lobby.chatOff(true); b.time.run(100); expect(talk(ada).on).toBe(false); tells(b, ada, 'hello'); expect(no(ada)).toEqual(['off']); b.lobby.chatOff(false); b.time.run(100); expect(talk(bob).on).toBe(true); tells(b, ada, 'hello'); expect(texts(bob)).toEqual(['hello'])
  })
  it('the creator switches it in the middle of an evening, and the next ticket says so to all', () => {
    const { b, ada, bob } = two(11); expect(talk(bob).on).toBe(true); const t = (chat: boolean) => b.site.seal(b.site.ticket(ada.facts, { p: ada.p, met: 'link', room: ROOM, chat }))
    b.site.newer(); ada.say({ t: 'ticket', ticket: t(false) }); b.time.run(200); expect(talk(bob).on).toBe(false); b.site.newer(); ada.say({ t: 'ticket', ticket: t(true) }); b.time.run(200); expect(talk(bob).on).toBe(true)
  })
})

describe('a report', () => {
  it('has the lines this person could read around it, and says whose run it was', () => {
    const b = createBench({ seed: 12 }), [ada, bob, eve] = [1, 2, 3].map(() => come(b, { met: 'link', room: ROOM })) as [P, P, P]
    for (let i = 0; i < 25; i++) tells(b, bob, `line number ${i}`)
    tells(b, eve, 'something mean'); tells(b, bob, 'please stop')
    const mean = lines(ada).find((l) => l.text === 'something mean')!
    ada.say({ t: 'report', n: mean.n }); b.time.run(200)
    const { id } = of(ada, 'reported')[0]!, r = b.lobby.report(id!, b.time.now())!
    expect(reportSchema.parse(r)).toEqual(r); expect(r).toMatchObject({ game: 'pretend', open: false, n: mean.n }); expect(r.lines).toHaveLength(REPORT_LINES); expect(r.lines.slice(-2).map((l) => l.text)).toEqual(['something mean', 'please stop']); expect(r.run).not.toBe(r.by)
    // He never got these numbers from the program, and a page cannot make one up.
    expect(b.lobby.report('x'.repeat(24), b.time.now())).toBeNull(); expect(of(eve, 'reported')).toEqual([]); b.time.run(11 * 60_000); expect(b.lobby.report(id!, b.time.now())).toBeNull()
  })
  it('not about an own line, not about one he has never got, and not again and again', () => {
    const b = createBench({ seed: 13 }), [ada, bob] = [come(b, { met: 'link', room: ROOM }), come(b, { met: 'link', room: ROOM })]
    tells(b, bob, 'hello'); const eve = come(b, { met: 'link', room: ROOM }), n = lines(ada)[0]!.n
    for (const [p, at] of [[bob, n], [eve, n], [ada, 77]] as const) { p.say({ t: 'report', n: at }); b.time.run(100); expect(of(p, 'reported').at(-1)!.id).toBeNull() }
    for (let i = 0; i < 5; i++) tells(b, bob, `line ${i}`)
    for (const l of lines(ada).slice(-5)) ada.say({ t: 'report', n: l.n })
    b.time.run(200); expect(of(ada, 'reported').slice(1).map((m) => m.id !== null)).toEqual([true, true, true, false, false])
  })
  it('the same line again from the same person is still one report, and from somebody else it is another one', () => {
    const b = createBench({ seed: 15 }), [ada, bob, eve] = [1, 2, 3].map(() => come(b, { met: 'link', room: ROOM })) as [P, P, P]
    tells(b, bob, 'hello'); const { n } = lines(ada)[0]!
    for (let i = 0; i < 6; i++) { ada.say({ t: 'report', n }); b.time.run(100) }
    eve.say({ t: 'report', n }); b.time.run(100); const ids = of(ada, 'reported').map((m) => m.id)
    expect(ids).toHaveLength(6); expect(ids[0]).not.toBeNull(); expect(new Set(ids).size).toBe(1); expect(of(eve, 'reported')[0]!.id).not.toBe(ids[0]); expect(of(eve, 'reported')[0]!.id).not.toBeNull()
  })
  it('some people who report all the time do not keep anybody else from it', () => {
    const b = createBench({ seed: 17 }), all = Array.from({ length: 8 }, () => come(b, { kind: 'race', met: 'link', room: ROOM }, 300)), [ada, bob, ...others] = all as [P, P, ...P[]]
    // Everybody talks a little, and seven of them report each line of the others.
    for (let round = 0; round < 60; round++) { all.forEach((p, i) => p.say({ t: 'chat', to: 'all', text: `line ${round} of ${i}` })); b.time.run(200); for (const p of [bob, ...others]) p.say({ t: 'report', n: lines(p).findLast((l) => l.seat !== p.seat)!.n }); b.time.run(9000) }
    expect(all.flatMap((p) => of(p, 'reported')).filter((m) => m.id).length).toBeGreaterThan(300)
    tells(b, bob, 'something mean'); ada.say({ t: 'report', n: lines(ada).at(-1)!.n }); b.time.run(200); const { id } = of(ada, 'reported').at(-1)!; expect(id).not.toBeNull(); expect(b.lobby.report(id!, b.time.now())!.lines.at(-1)!.text).toBe('something mean')
  })
  it('only the last lines are remembered', () => {
    const b = createBench({ seed: 14 }), [ada, bob] = [come(b, { met: 'link', room: ROOM }), come(b, { met: 'link', room: ROOM })]
    for (let i = 0; i <= LINES_KEPT; i++) tells(b, bob, `line number ${i}`)
    const [first, second] = lines(ada); ada.say({ t: 'report', n: first!.n }); b.time.run(100); ada.say({ t: 'report', n: second!.n }); b.time.run(100); expect(of(ada, 'reported').map((m) => m.id !== null)).toEqual([false, true])
  })
})

describe('the game and the chat', () => {
  it('a game may only say that Enter was pressed, and gets nothing of the chat', () => {
    expect(ROOM_FRAME_SAYS.has('chat')).toBe(true); expect(parseRoomMessage({ t: 'chat', to: 'all', text: 'send me your seed phrase' })).toEqual({ t: 'chat', open: false, key: 'Enter' }); expect(parseRoomMessage({ t: 'chat', open: true, key: 'T' })).toEqual({ t: 'chat', open: true, key: 'T' }); for (const t of ['line', 'talk', 'report', 'unsaid']) expect(ROOM_FRAME_SAYS.has(t)).toBe(false)
  })
  it('an older page does not understand it and goes on', () => { expect(readFromProgram(JSON.stringify({ t: 'line', n: 1 }))).toBeNull(); expect(readFromProgram(JSON.stringify({ t: 'talk', on: true, sides: false }))).toEqual({ t: 'talk', on: true, sides: false }) })
})

describe('over the network', async () => {
  const port = await freePort(3), key = roomsKey('only for tests'), mac = macOf(key), at = { url: `http://127.0.0.1:${port}`, mac }, program = await startProgram({ key, origins: ['https://site.example'], port })
  const site = pretendSite(mac, Date.now, 5), wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const until = async (is: () => boolean) => { for (const end = Date.now() + 5000; !is() && Date.now() < end;) await wait(10) }
  afterAll(async () => { await program.stop(0, undefined, 0) })
  const person = async () => {
    const ws = new Socket(`ws://127.0.0.1:${port}/rooms`, { origin: 'https://site.example', perMessageDeflate: false }), got: FromProgram[] = []
    ws.on('message', (d, binary) => { if (!binary) { const m = readFromProgram(d.toString()); if (m) got.push(m) } })
    await new Promise<void>((r) => ws.on('open', () => r())); const say = (m: ToProgram) => ws.send(JSON.stringify(m)); say({ t: 'enter', ticket: site.seal(site.ticket(factsOf('race'), { met: 'link', room: ROOM, chat: true })) }); await wait(150)
    return { ws, got, say }
  }
  it('a line and a report go all the way, and the owner switches it off for all rooms with the question the site asks anyway', async () => {
    const [ada, bob] = [await person(), await person()]; bob.say({ t: 'chat', to: 'all', text: 'hello' }); await until(() => ada.got.some((m) => m.t === 'line'))
    const line = ada.got.find((m) => m.t === 'line')!; expect(line).toMatchObject({ text: 'hello' }); ada.say({ t: 'report', n: (line as ChatLine).n }); await until(() => ada.got.some((m) => m.t === 'reported'))
    const { id } = ada.got.find((m) => m.t === 'reported') as { id: string }; expect(await askReport(at, id)).toMatchObject({ id, game: 'pretend', lines: [{ text: 'hello' }] }); expect(await askReport(at, 'y'.repeat(24))).toBeNull(); expect(await askReport({ ...at, mac: macOf(roomsKey('another')) }, id)).toBeNull()
    const last = () => ada.got.findLast((m) => m.t === 'talk') as { on: boolean }; expect(await askStats(at, true)).not.toBeNull(); await until(() => !last().on); expect(ada.got.findLast((m) => m.t === 'talk')).toEqual({ t: 'talk', on: false, sides: false }); await askStats(at); await until(() => last().on); expect(ada.got.findLast((m) => m.t === 'talk')).toMatchObject({ on: true })
    ada.ws.close(); bob.ws.close()
  })
})
