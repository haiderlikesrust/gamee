import { parseGameMessage, type HostToGame } from '../src/lib/bridge'
import { oldWay } from '../src/lib/match'
import { CLOSED, readDown, readFromProgram, type Facts, type FromProgram, type RoomInfo, type RoomProof, type ToProgram } from '../src/lib/rooms'

// The page around a game in a room, for tests in a real browser: a frame, a WebSocket to the rooms program, and what the
// site's own page has to do between the two. tests/room-stage.ts puts it into a page of its own.

interface Setup { socket: string; frame: string; /** Milliseconds a message needs there and back, on top of the real way. */ ping: number }
declare global {
  interface Window {
    room: ReturnType<typeof sit>
    /** The site signs a ticket for this person. null: into any room. */
    ticket(room: string | null): Promise<string>
    /** What the page of the site knows of the player and the things of the game. */
    known: Omit<Extract<HostToGame, { t: 'init' }>, 't' | 'v'>
  }
}

function sit({ socket, frame: src, ping }: Setup) {
  const me = {
    seat: -1, code: null as string | null, info: null as RoomInfo | null, facts: null as Facts | null, format: null as string | null, load: 0, ready: false, left: false, connected: false, match: 0,
    overs: [] as { match: number; why: string }[], results: [] as { match: number; score: number; says: number[] | null }[], proofs: [] as RoomProof[], asks: [] as { what: string; match: string }[],
    errors: [] as string[], said: [] as string[], closed: [] as number[], up: 0, down: 0, perf: null as { fps: number; low: number } | null,
    leave, cut, prove: () => post({ t: 'prove' }), post,
  }
  let ws: WebSocket | null = null, reached = 0, tries = 0, frame: HTMLIFrameElement | null = null
  /** Everything in order, a little later. Two timers of a browser can go off the wrong way round, so each only takes what is next. */
  const lane = () => { let last = 0; const held: (() => void)[] = []; return (fn: () => void) => { if (!ping) { fn(); return } last = Math.max(last, performance.now() + ping / 2); held.push(fn); setTimeout(() => held.shift()!(), last - performance.now()) } }
  const goes = lane(), comes = lane()
  const wire = (d: string | ArrayBuffer) => { const to = ws; me.up += typeof d === 'string' ? d.length : d.byteLength; goes(() => { if (to?.readyState === WebSocket.OPEN) to.send(d) }) }
  const say = (m: ToProgram) => wire(JSON.stringify(m))
  function post(m: HostToGame) { frame?.contentWindow?.postMessage(m, '*') }

  addEventListener('message', (e) => {
    if (!frame || e.source !== frame.contentWindow) return
    const g = parseGameMessage(e.data)
    if (!g) { me.errors.push(`The page cannot read ${JSON.stringify(e.data)?.slice(0, 200)}`); return }
    if (g.t === 'net') { wire(g.b); return }
    me.said.push(g.t)
    const format = me.facts!.formats?.find((f) => f.id === me.format), way = format ? oldWay(format) : me.facts!.ways.find((w) => w.way === me.info?.way) ?? me.facts!.ways[0]!
    if (g.t === 'hello') post({ t: 'setup', ...me.facts!.settings, room: { way: way.way, as: way.as, most: way.most, side: way.side, seat: me.seat, ...(format && { format }) } })
    else if (g.t === 'ready') { me.ready = true; post({ t: 'init', v: 1, ...window.known }); if (me.info) post({ t: 'room', room: me.info }); say({ t: 'ready', load: me.load }) }
    else if (g.t === 'error') me.errors.push(`${g.phase}: ${g.message}\n${g.stack}`)
    else if (g.t === 'slow') say({ t: 'fit', hidden: document.hidden, slow: g.slow })
    else if (g.t === 'proof') me.proofs.push(g)
    else if (g.t === 'perf') me.perf = { fps: g.fps, low: g.low }
    else if (g.t === 'result') { me.results.push({ match: g.match, score: g.score, says: g.says }); say(g) }
    else if (g.t === 'start' || g.t === 'done' || g.t === 'over' || g.t === 'score' || g.t === 'deal') say(g)
    else if (g.t === 'leave') leave()
  })
  function hear(raw: string) {
    me.down += raw.length
    const m = readFromProgram(raw)
    if (!m) { me.errors.push(`The page cannot read ${raw.slice(0, 200)}`); return }
    if (m.t === 'welcome') { me.seat = m.seat; me.code = m.code; tries = 0 }
    else if (m.t === 'load') opens(m)
    else if (m.t === 'room') { me.info = m.room; if (me.ready) post({ t: 'room', room: m.room }) }
    else if (m.t === 'go') { me.match = m.match; reached = 0; post(m) }
    else if (m.t === 'need' || m.t === 'dealt') post(m)
    else if (m.t === 'over') { me.overs.push(m); post({ t: 'over', match: m.match, why: m.why, places: null }) }
    else if (m.t === 'ask') { me.asks.push(m); if (m.what === 'end') void window.ticket(me.code).then((ticket) => say({ t: 'ticket', ticket })) }
  }
  function opens(m: Extract<FromProgram, { t: 'load' }>) {
    const same = me.ready && JSON.stringify(me.facts) === JSON.stringify(m.facts) && me.format === (m.format ?? null)
    me.load = m.load; me.facts = m.facts; me.format = m.format ?? null
    if (same) { say({ t: 'ready', load: m.load }); return }
    me.ready = false
    frame ??= document.querySelector('iframe')!
    frame.src = src
  }
  async function enter(room: string | null, back: boolean) {
    const ticket = await window.ticket(room), mine = ws = new WebSocket(socket)
    mine.binaryType = 'arraybuffer'
    mine.onopen = () => { me.connected = true; say({ t: 'enter', ticket, ...(back && { back: { match: me.match, seen: reached } }) }) }
    mine.onmessage = (e: MessageEvent<string | ArrayBuffer>) => comes(() => {
      if (ws !== mine) return
      const { data } = e
      if (typeof data === 'string') { hear(data); return }
      me.down += data.byteLength
      for (const i of readDown(new Uint8Array(data))?.items ?? []) if (i.k === 'event') reached = Math.max(reached, i.n)
      if (me.ready) post({ t: 'net', b: data })
    })
    mine.onclose = (e) => {
      if (ws !== mine) return
      ws = null; me.connected = false; me.closed.push(e.code)
      if (!me.left && (CLOSED[e.code as keyof typeof CLOSED]?.again ?? true) && tries < 5) setTimeout(() => { if (!ws && !me.left) void enter(me.code, true) }, 500 * 2 ** tries++)
    }
  }
  function leave() { say({ t: 'leave' }); me.left = true; frame?.remove(); frame = null }
  /** The connection breaks and comes back on its own. */
  function cut() { ws?.close() }
  void enter(null, false)
  return me
}
declare const SETUP: Setup
window.room = sit(SETUP)
