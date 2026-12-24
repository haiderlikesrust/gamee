import type { FromProgram, ToProgram } from '../../src/lib/rooms'
import { Socket } from '../ws'
import type { Lobby } from '../lobby'
import { chance, type FakeTime, type Time } from './time'

// Connections for pretend players. A WebSocket never loses anything and never mixes up the order. So a lost packet is a
// wait, for itself and for everything behind it, and that is what a player with a bad connection feels.

export interface WireOptions {
  /** Milliseconds to the program and back. */
  ping: number
  /** Part of the packets that get lost: 0.01 is one in a hundred. */
  loss?: number
  /** How much the way there differs: 0.1 is up to a tenth more or less. */
  jitter?: number
}
/** One direction. Milliseconds in, milliseconds of the arrival out. every: how often something is sent, because later packets are how the loss is noticed. */
export function leg({ ping, loss = 0, jitter = 0.1 }: WireOptions, r: () => number, every = 50): (at: number) => number {
  let last = 0
  return (at) => {
    let t = at + (ping / 2) * (1 + (r() + r() - 1) * jitter), wait = Math.max(200, ping * 1.5)
    for (let n = 0; n < 5 && r() < loss; n++) { t += n === 0 ? Math.min(wait, 3 * every + ping) : wait; wait *= 2 }
    return last = Math.max(last + 0.01, t)
  }
}

/** What a page hears. */
export interface Plug { text(m: FromProgram): void; binary(b: Uint8Array): void; closed(code: number): void }
/** What a page can do. */
export interface Link {
  text(m: ToProgram): void
  binary(b: Uint8Array): void
  /** The page is closed. The program hears it at once. */
  close(): void
  /** The cable is pulled. Nobody hears anything, and the program notices only when no answer comes, 10 to 15 s later. */
  cut(notice?: number): void
  /** Nothing gets through for so long, in both directions, and then all of it at once. Only on the pretend way. */
  stall?(ms: number): void
}
export type Connect = (plug: Plug) => Link

/** To a lobby in the same process, on a clock that is not real. */
export function toLobby(lobby: Lobby, time: FakeTime, o: WireOptions, seed: number): Connect {
  return (plug) => {
    const r = chance(seed), up = leg(o, r), down = leg(o, r)
    let guest: ReturnType<Lobby['enter']> | null = null, on = true, dead = false, sign = time.now(), still = 0
    const soon = (way: typeof up, fn: () => void) => time.after(Math.max(way(time.now()), still) - time.now(), () => { if (!dead) fn() })
    const close = (code: number) => { if (on) { on = false; soon(down, () => { dead = true; plug.closed(code) }) } }
    const line = {
      text: (m: FromProgram) => { if (on) { const s = JSON.stringify(m); soon(down, () => plug.text(JSON.parse(s) as FromProgram)) } },
      binary: (b: Uint8Array) => { if (on) soon(down, () => plug.binary(b)) },
      close, behind: () => 0, ping: () => o.ping,
    }
    const heard = (fn: () => void) => soon(up, () => { if (on) { sign = time.now(); fn() } })
    const lost = (since: number) => { if (on && guest && 'lost' in guest) guest.lost(since); on = false }
    return {
      text: (m) => heard(() => {
        if (guest && 'text' in guest) { if (!guest.text(m, time.now())) close(1000); return }
        if (m.t !== 'enter') return close(4002)
        guest = lobby.enter(m.ticket, m.back, line, time.now())
        if ('no' in guest) close(guest.no)
      }),
      binary: (b) => heard(() => { if (guest && 'binary' in guest) guest.binary(b, time.now()) }),
      close: () => { soon(up, () => { dead = true; lost(time.now()) }) },
      // The program asks for a sign of life every 5 s and waits 10 s for it.
      cut: (notice = 12_500) => { if (!dead) { dead = true; const last = sign; time.after(notice, () => lost(last)) } },
      stall(ms) { still = Math.max(still, time.now() + ms) },
    }
  }
}

/** To the real program. ping, loss and jitter come on top of the real way there, in both directions. */
export function toProgram(url: string, origin: string, time: Time, o: WireOptions, seed: number): Connect {
  return (plug) => {
    const ws = new Socket(url, { origin, perMessageDeflate: false, handshakeTimeout: 5000 }), r = chance(seed), up = leg(o, r), down = leg(o, r)
    const soon = (way: typeof up, fn: () => void) => { if (o.ping > 0) time.after(way(time.now()) - time.now(), fn); else fn() }
    const early: (string | Uint8Array)[] = []
    let open = false, cut = false
    const send = (d: string | Uint8Array) => { if (open) soon(up, () => { if (!cut && ws.readyState === ws.OPEN) ws.send(d) }); else early.push(d) }
    ws.on('open', () => { open = true; for (const d of early.splice(0)) send(d) })
    ws.on('error', () => {})
    ws.on('message', (d, binary) => soon(down, () => { if (!cut) { if (binary) plug.binary(d); else plug.text(JSON.parse(d.toString()) as FromProgram) } }))
    ws.on('close', (code) => soon(down, () => { if (!cut) plug.closed(code) }))
    return { text: (m) => send(JSON.stringify(m)), binary: send, close: () => soon(up, () => ws.close(1000)), cut: () => { cut = true; ws.terminate() } }
  }
}
