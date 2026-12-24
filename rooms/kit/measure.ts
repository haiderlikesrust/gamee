import { fork, spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { factsOf, pretendSite, type Kind } from './bench'
import { macOf, roomsKey } from '../key'
import { Socket, type WebSocket } from '../ws'
import { readDown, ROOM_MOST, TO_ALL, writeUp, type FromProgram } from '../../src/lib/rooms'

// What the program costs: npm run rooms:measure -- [seconds] [people] [sizes, like 8,16,24]. It starts the real program as a
// process of its own, lets pretend people play in rooms of 2 to ROOM_MOST, and reads processor time, memory and traffic. Short and
// with few people on purpose, because this computer is not only ours. Everything it starts it also stops.
//
// What one person sends is what the engine will send: his figure 15 times a second (36 bytes), two events a second (40
// bytes), the host 25 enemies on top (360 bytes, 10 times a second) and the state of the room once a second (200 bytes). In rooms
// above eight the host moves twelve computers instead (480 bytes).

const SECONDS = Math.min(60, Number(process.argv[2] ?? 20)), PEOPLE = Math.min(400, Number(process.argv[3] ?? 200)), PORT = Number(process.env.ROOMS_PORT ?? 3295), SIZES = process.argv[4]?.split(',').map(Number) ?? [2, 4, 8, ROOM_MOST]
const KEY = roomsKey('only for measuring'), ORIGIN = 'http://localhost:3000', site = pretendSite(macOf(KEY), Date.now)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Headers of WebSocket, TLS, TCP and IP around one message, with one packet for each: what a bill for traffic counts. */
const AROUND = 4 + 22 + 32 + 20 + 14

/** Windows counts processor time in steps of 15.6 ms, which is too coarse. So a small helper asks for the cycles of the process. */
function cycles(pid: number): { read(): Promise<number>; stop(): void } {
  if (process.platform !== 'win32') return { read: async () => NaN, stop() {} }
  const ps = spawn('powershell', ['-NoProfile', '-Command', `
    Add-Type -Namespace W -Name K -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool QueryProcessCycleTime(IntPtr h, out ulong c);'
    $p = Get-Process -Id ${pid}; $hz = (Get-CimInstance Win32_Processor).MaxClockSpeed; $c = [uint64]0
    while ($line = [Console]::In.ReadLine()) { [void][W.K]::QueryProcessCycleTime($p.Handle, [ref]$c); [Console]::Out.WriteLine($c / $hz / 1e6) }`], { stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = createInterface({ input: ps.stdout })[Symbol.asyncIterator]()
  return { async read() { ps.stdin.write('x\n'); return Number(String((await lines.next()).value).replace(',', '.')) }, stop() { ps.stdin.end() } }
}

interface Crowd { all: WebSocket[]; up: { n: number; bytes: number }; down: { n: number; bytes: number }; trips: number[]; closed: number; stop(): void }
async function crowd(rooms: number, size: number, kind: Kind): Promise<Crowd> {
  const c: Crowd = { all: [], up: { n: 0, bytes: 0 }, down: { n: 0, bytes: 0 }, trips: [], closed: 0, stop() { for (const t of timers) clearInterval(t); for (const w of c.all) w.terminate() } }
  const timers: NodeJS.Timeout[] = [], facts = factsOf(kind, { most: Math.max(size, 8) }), quick = kind === 'turns' ? 1 : 15
  for (let r = 0; r < rooms; r++) {
    const code = Array.from({ length: 10 }, (_, i) => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[(r * 7919 + i * 31 + r) % 32]).join('').slice(0, 7) + String(r).padStart(3, '0')
    for (let i = 0; i < size; i++) {
      const ws = new Socket(`ws://127.0.0.1:${PORT}/rooms`, { origin: ORIGIN, perMessageDeflate: false, headers: { 'x-forwarded-for': `10.0.${r}.${i}` } })
      let seat = -1, host = -1, era = 1, plays = false, n = 0
      const send = (d: Uint8Array | string) => { if (ws.readyState !== ws.OPEN) return; ws.send(d); c.up.n++; c.up.bytes += d.length }
      c.all.push(ws)
      ws.on('open', () => send(JSON.stringify({ t: 'enter', ticket: site.seal(site.ticket(facts, { met: 'link', room: code })) })))
      ws.on('error', () => {}); ws.on('close', () => { c.closed++ })
      ws.on('message', (d, binary) => {
        c.down.n++; c.down.bytes += d.length
        if (binary) { for (const x of readDown(d)!.items) if (x.k === 'event' && x.from === seat) c.trips.push(performance.now() - new Float64Array(x.body.slice(0, 8).buffer)[0]!); return }
        const m = JSON.parse(d.toString()) as FromProgram
        if (m.t === 'welcome') seat = m.seat
        else if (m.t === 'load') send(JSON.stringify({ t: 'ready', load: m.load }))
        else if (m.t === 'room') { ({ host: host = -1 as never, era } = m.room as { host: number; era: number }); plays = m.room.phase === 'match'; if (i === 0 && m.room.phase === 'waiting' && m.room.people.length === size && m.room.people.every((p) => p.state === 'here')) send(JSON.stringify({ t: 'start' })) }
      })
      timers.push(setTimeout(() => timers.push(setInterval(() => {
        if (!plays) return
        n++
        if (kind !== 'turns' || n % 3 === 0) send(writeUp({ k: 'state', body: new Uint8Array(36 + (seat === host && kind !== 'turns' ? size > 8 ? 480 : 240 : 0)).fill(n) }))
        if (kind === 'turns' ? n % 4 === 0 : (n + i) % 8 === 0) { const b = new Uint8Array(40); new Float64Array(b.buffer)[0] = performance.now(); send(writeUp({ k: 'event', to: TO_ALL, as: null, era: 0, open: null, body: b })) }
        if (seat === host && n % quick === 0) send(writeUp({ k: 'keep', era, body: new Uint8Array(200).fill(n) }))
      }, 1000 / quick)), Math.random() * 1000 / quick))
    }
    if (r % 20 === 19) await wait(100)
  }
  return c
}

interface Seen { rss: number; cpu: number }
const report = (p: ChildProcess) => new Promise<Seen>((ok) => { p.once('message', (m) => ok(m as Seen)); p.send('report') })
const pick = (list: number[], q: number) => list.toSorted((a, b) => a - b)[Math.floor(list.length * q)] ?? NaN

async function run(name: string, rooms: number, size: number, kind: Kind) {
  const it = fork('rooms/index.ts', { execArgv: ['--import', 'tsx', '--import', 'data:text/javascript,process.on("message",()=>{const c=process.cpuUsage();process.send({rss:process.memoryUsage().rss/2**20,cpu:(c.user+c.system)/1e6})})'], stdio: ['ignore', 'pipe', 'inherit', 'ipc'], env: { ...process.env, ROOMS_KEY: KEY, ROOMS_ORIGIN: ORIGIN, ROOMS_PORT: String(PORT) } })
  try {
    await new Promise((ok) => it.stdout!.once('data', ok)); await wait(1500)
    const empty = await report(it), people = rooms * size, c = await crowd(rooms, size, kind), clock = cycles(it.pid!)
    await clock.read(); await wait(5500)
    const [c0, a, t0] = [await clock.read(), await report(it), performance.now()], [u0, d0] = [{ ...c.up }, { ...c.down }]
    c.trips.length = 0; await wait(SECONDS * 1000)
    const [c1, b, s] = [await clock.read(), await report(it), (performance.now() - t0) / 1000], per = (x: { n: number; bytes: number }, y: typeof x) => ({ kb: ((x.bytes - y.bytes) / s / people) / 1024, n: (x.n - y.n) / s / people })
    const up = per(c.up, u0), down = per(c.down, d0), core = (Number.isNaN(c1) ? b.cpu - a.cpu : c1 - c0) / s
    clock.stop(); c.stop()
    const out = { name, people, closed: c.closed, core: core * 100, corePer100: people ? (core / people) * 1e4 : 0, emptyMb: empty.rss, mb: b.rss, kbEach: people ? ((b.rss - empty.rss) * 1024) / people : 0, up, down,
      // Traffic of 100 people as megabits a second, with everything around the messages.
      mbitUp: ((up.kb * 1024 + up.n * AROUND) * 800) / 1e6, mbitDown: ((down.kb * 1024 + down.n * AROUND) * 800) / 1e6, half: pick(c.trips, 0.5), most: pick(c.trips, 0.99) }
    console.log(`${name.padEnd(26)} ${String(people).padStart(4)} people  ${out.core.toFixed(1)}% of a core, ${out.corePer100.toFixed(1)}% for 100  ${out.mb.toFixed(0)} MB (empty ${out.emptyMb.toFixed(0)}, ${out.kbEach.toFixed(0)} KB each)  each up ${up.kb.toFixed(2)} KB/s in ${up.n.toFixed(1)}, down ${down.kb.toFixed(2)} KB/s in ${down.n.toFixed(1)}  100 people: ${out.mbitUp.toFixed(1)} Mbit/s in, ${out.mbitDown.toFixed(1)} out  there and back ${out.half.toFixed(0)} ms, 99% below ${out.most.toFixed(0)}${out.closed ? `  ${out.closed} CLOSED` : ''}`)
    return out
  } finally {
    it.kill('SIGKILL'); await wait(500)
  }
}
await run('nobody', 0, 0, 'race')
for (const size of SIZES) await run(`rooms of ${size}`, Math.floor(PEOPLE / size), size, size >= 8 ? 'fight' : size === 4 ? 'team' : 'race')
if (!process.argv[4]) await run('rooms of 2 with cards', PEOPLE / 2, 2, 'turns')
process.exit(0)
