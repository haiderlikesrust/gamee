import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import * as ws from 'ws'

// The part of ws 8 that is used here. The types in node_modules are those of ws 7, which an older library brings along.

export interface WebSocket {
  readonly readyState: number; readonly OPEN: number; readonly bufferedAmount: number
  send(data: string | Uint8Array, o?: { binary?: boolean; compress?: boolean }): void
  ping(): void
  close(code?: number, reason?: string): void
  terminate(): void
  pause(): void
  on(what: 'message', fn: (data: Buffer, binary: boolean) => void): this
  on(what: 'close', fn: (code: number, reason: Buffer) => void): this
  on(what: 'error', fn: (e: Error) => void): this
  on(what: 'open' | 'ping' | 'pong', fn: () => void): this
}
interface Server { handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, done: (ws: WebSocket) => void): void }

const real = ws as unknown as {
  /** Only for tests and for measuring: a page has its own. */
  WebSocket: new (url: string, o?: { origin?: string; perMessageDeflate?: boolean; headers?: Record<string, string>; handshakeTimeout?: number }) => WebSocket
  WebSocketServer: new (o: { noServer: true; maxPayload: number; maxFragments: number; perMessageDeflate: false; clientTracking: false; closeTimeout: number }) => Server
}
export const { WebSocketServer, WebSocket: Socket } = real
