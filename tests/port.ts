import { createServer, type AddressInfo } from 'node:net'

/** A port that is free now, and the `more` behind it. Two suites on one computer, or two files of one suite, never meet on the same one. */
export async function freePort(more = 0): Promise<number> {
  const free = (port: number) => new Promise<number | null>((ok) => {
    const s = createServer()
    s.on('error', () => ok(null))
    s.listen(port, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => ok(p)) })
  })
  for (;;) {
    const p = await free(0)
    if (p && (await Promise.all(Array.from({ length: more }, (_, i) => free(p + 1 + i)))).every(Boolean)) return p
  }
}
