import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

// What a coin from somewhere else says about itself comes from strangers. These are the tricks they could try.

Object.assign(process.env, { CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'https://ploot.games' })
const { allowed, fetchForeign, isPicture, isPublic, linkOf, plain, readDetails } = await import('../src/lib/server/foreign-picture')
type Web = import('../src/lib/server/foreign-picture').Web

/** Everything the server was asked for, and how much it could send. */
const asked: string[] = []
let sent = 0
const pages: Record<string, (res: http.ServerResponse) => void> = {}
const server = http.createServer((req, res) => { asked.push(`${req.headers.host}${req.url}`); (pages[req.url!] ?? ((r) => { r.statusCode = 404; r.end('no') }))(res) })
let port = 0
beforeAll(async () => { await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); port = (server.address() as AddressInfo).port })
afterAll(() => { server.closeAllConnections(); server.close() })
beforeEach(() => { asked.length = 0; sent = 0; for (const k of Object.keys(pages)) delete pages[k] })

/** The real way out, only without encryption and to the server above. addresses: what DNS says. */
const web = (addresses: string[] | null, open: (ip: string) => boolean = () => true): Web => ({
  resolve: async () => (addresses ?? ['127.0.0.1']).map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
  request: (url, o, on) => http.request({ ...o, host: url.hostname, port, path: url.pathname }, on),
  isPublic: open,
})
const says = (what: unknown) => (res: http.ServerResponse) => void res.end(typeof what === 'string' || Buffer.isBuffer(what) ? what : JSON.stringify(what))
const endless = (res: http.ServerResponse) => {
  const chunk = Buffer.alloc(1 << 20, 0x89)
  const more = () => { while (!res.destroyed && sent < 1 << 30) { sent += chunk.length; if (!res.write(chunk)) return void res.once('drain', more) } }
  more()
}
const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(40)])
const why = (p: Promise<unknown>) => p.then(() => 'read', (e: { why?: string }) => e.why ?? String(e))

describe('where it may read', () => {
  test('only https, only known places, no port and no password', () => {
    for (const ok of ['https://ipfs.io/ipfs/Qm1', 'https://gateway.pinata.cloud/ipfs/Qm1', 'https://pump.mypinata.cloud/ipfs/Qm1', 'https://arweave.net/abc', 'https://ploot.games/m/abc']) expect(allowed(ok).href).toBe(ok)
    expect(allowed('ipfs://Qm1/logo.png').href).toBe('https://ipfs.io/ipfs/Qm1/logo.png')
    expect(allowed('ipfs://ipfs/Qm1').href).toBe('https://ipfs.io/ipfs/Qm1')
    expect(allowed('ar://abc').href).toBe('https://arweave.net/abc')
    for (const bad of [
      'http://ipfs.io/ipfs/Qm1', 'https://ipfs.io:8443/x', 'https://a:b@ipfs.io/x', 'https://ipfs.io@127.0.0.1/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://0x7f000001/', 'https://localhost/x', 'https://evil.com/ipfs.io', 'https://ipfs.io.evil.com/x',
      'https://evilipfs.io/x', 'https://mypinata.cloud/x', 'https://a.b.mypinata.cloud/x', 'https://x.mypinata.cloud.evil.com/x', 'file:///etc/passwd', 'data:image/png;base64,AAAA', 'javascript:alert(1)', 'ftp://ipfs.io/x', '//ipfs.io/x', '', '   ', 'x'.repeat(600), null, 7, {}, 'https://ploot.games.evil.com/m/x', 'http://ploot.games/m/x',
    ]) expect(() => allowed(bad), String(bad)).toThrow()
  })

  test('addresses inside a house, a computer or a data centre are not public', () => {
    for (const ip of ['1.1.1.1', '8.8.8.8', '104.18.0.1', '172.15.0.1', '172.32.0.1', '2606:4700::1', '2602:fea2:2::1']) expect(isPublic(ip), ip).toBe(true)
    for (const ip of ['127.0.0.1', '127.9.9.9', '0.0.0.0', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '100.100.100.200', '198.18.0.1', '224.0.0.1', '255.255.255.255',
      '::1', '::', 'fe80::1', 'fc00::1', 'fd00:ec2::254', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001::1', '2001:db8::1', 'fe80::1%eth0', '', 'nonsense', '127.1']) expect(isPublic(ip), ip).toBe(false)
  })

  test('a known name that leads to a private address is not asked, also when only one of its addresses does', async () => {
    pages['/ipfs/a'] = says('{}')
    for (const to of [['127.0.0.1'], ['10.0.0.5'], ['169.254.169.254'], ['::1'], ['1.1.1.1', '127.0.0.1'], []]) expect(await why(fetchForeign(new URL('https://ipfs.io/ipfs/a'), 100, web(to, isPublic))), to.join()).toMatch(/open internet/)
    expect(asked).toEqual([])
  })

  test('where the connection really ends is looked at too', async () => {
    pages['/ipfs/a'] = says('secret')
    // DNS said something harmless, and the way out went to this computer all the same.
    const tricked: Web = { ...web(null), resolve: async () => [{ address: '127.0.0.1', family: 4 }], isPublic: (ip) => asked.length === 0 && ip === '127.0.0.1' }
    expect(await why(fetchForeign(new URL('https://ipfs.io/ipfs/a'), 100, tricked))).toMatch(/open internet/)
  })

  test('a redirect is not followed', async () => {
    for (const code of [301, 302, 303, 307, 308]) {
      pages['/ipfs/a'] = (res) => { res.writeHead(code, { location: `http://127.0.0.1:${port}/secret` }); res.end() }
      pages['/secret'] = says('secret')
      expect(await why(fetchForeign(new URL('https://ipfs.io/ipfs/a'), 100, web(null)))).toMatch(/does not follow/)
    }
    expect(asked.some((a) => a.endsWith('/secret'))).toBe(false)
  })
})

describe('how much it reads', () => {
  test('a picture of 1 GB is given up after a few MB, whether it says its size or not', async () => {
    pages['/ipfs/big'] = endless
    expect(await why(fetchForeign(new URL('https://ipfs.io/ipfs/big'), 5 << 20, web(null)))).toBe('It is larger than 5 MB.')
    expect(sent).toBeLessThan(64 << 20)
    pages['/ipfs/said'] = (res) => { res.writeHead(200, { 'content-length': String(1 << 30) }); res.flushHeaders() }
    expect(await why(fetchForeign(new URL('https://ipfs.io/ipfs/said'), 5 << 20, web(null)))).toBe('It is larger than 5 MB.')
  })

  test('one that never answers, or drips, is given up', async () => {
    const drips = (res: http.ServerResponse) => { const t = setInterval(() => res.write('x'), 100); res.on('close', () => clearInterval(t)) }
    pages['/ipfs/drip'] = drips
    pages['/ipfs/never'] = () => {}
    const from = Date.now()
    expect(await Promise.all(['drip', 'never'].map((p) => why(fetchForeign(new URL(`https://ipfs.io/ipfs/${p}`), 1000, web(null), 600))))).toEqual(Array(2).fill('The place where it is kept did not answer in time.'))
    expect(Date.now() - from).toBeLessThan(3000)
  })

  test('one that breaks off, or comes packed, does not count', async () => {
    pages['/ipfs/cut'] = (res) => { res.writeHead(200, { 'content-length': '500' }); res.write('{"a":1}'); setTimeout(() => res.destroy(), 50) }
    expect(await why(fetchForeign(new URL('https://ipfs.io/ipfs/cut'), 1000, web(null)))).not.toBe('read')
    pages['/ipfs/zip'] = (res) => { res.writeHead(200, { 'content-encoding': 'gzip' }); res.end('x') }
    expect(await why(fetchForeign(new URL('https://ipfs.io/ipfs/zip'), 1000, web(null)))).toMatch(/packed/)
  })
})

describe('what it takes from it', () => {
  test('text, links and a picture', async () => {
    pages['/ipfs/m'] = says({ name: 'ignored', description: 'A  coin\nfor ploot', image: 'https://ipfs.io/ipfs/p', twitter: 'https://x.com/ploot', telegram: 'https://t.me/ploot', website: 'https://ploot.games' })
    pages['/ipfs/p'] = says(PNG)
    expect(await readDetails('https://ipfs.io/ipfs/m', web(null))).toEqual({ description: 'A coin for ploot', links: { x: 'https://x.com/ploot', telegram: 'https://t.me/ploot', website: 'https://ploot.games/' }, picture: PNG, trouble: null })
  })

  test('a page of a script, a wrong kind of file and an endless one leave nothing behind but a sentence', async () => {
    const empty = { description: '', links: {}, picture: null }
    for (const bad of ['<script>alert(1)</script>', '[1,2]', 'null', '"text"', '']) {
      pages['/ipfs/m'] = says(bad)
      expect(await readDetails('https://ipfs.io/ipfs/m', web(null)), bad).toMatchObject({ ...empty, trouble: expect.stringContaining('not what a coin says') })
    }
    pages['/ipfs/m'] = endless
    expect(await readDetails('https://ipfs.io/ipfs/m', web(null))).toMatchObject({ ...empty, trouble: expect.stringContaining('64 KB') })
    expect(await readDetails('https://evil.com/m', web(null))).toMatchObject({ ...empty, trouble: expect.stringContaining('evil.com') })
    expect(await readDetails('', web(null))).toMatchObject(empty)
  })

  test('an SVG, a page or a private address in place of the picture is refused, and the text stays', async () => {
    for (const [image, body] of [['https://ipfs.io/ipfs/p', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], ['https://ipfs.io/ipfs/p', '<?xml version="1.0"?><svg/>'], ['https://ipfs.io/ipfs/p', 'GIF89a'], ['http://169.254.169.254/latest/meta-data', ''], ['https://localhost/x.png', ''], [{ a: 1 }, ''], [undefined, '']] as const) {
      asked.length = 0
      pages['/ipfs/m'] = says({ description: 'Fine', image })
      pages['/ipfs/p'] = says(body)
      const out = await readDetails('https://ipfs.io/ipfs/m', web(null))
      expect(out, String(image)).toMatchObject({ description: 'Fine', picture: null, trouble: expect.stringMatching(/^Its picture could not be read\./) })
      expect(asked.every((a) => /^(ipfs\.io|gateway\.pinata\.cloud)(:\d+)?\/ipfs\/[mp]$/.test(a)), asked.join()).toBe(true)
    }
  })

  test('the other place of IPFS counts when the first has nothing', async () => {
    pages['/ipfs/m'] = (res) => { if (asked.length === 1) { res.statusCode = 504; res.end() } else res.end('{"description":"here"}') }
    expect((await readDetails('https://ipfs.io/ipfs/m', web(null))).description).toBe('here')
    expect(asked.map((a) => a.split('/')[0]!.split(':')[0]).sort()).toEqual(['gateway.pinata.cloud', 'ipfs.io'])
  })

  test('only links to the right places', () => {
    expect(linkOf('x', 'x.com/ploot')).toBe('https://x.com/ploot')
    expect(linkOf('x', 'https://twitter.com/ploot?s=1#a')).toBe('https://twitter.com/ploot')
    for (const bad of ['javascript:alert(1)', 'https://x.com.evil.com/a', 'https://x.com/', 'http://x.com/a', 'https://a:b@x.com/a', 'data:text/html,x', '', null, 5, 'x'.repeat(300)]) expect(linkOf('x', bad), String(bad)).toBeUndefined()
    for (const bad of ['javascript:alert(1)', 'http://a.com', 'https://127.0.0.1/', 'https://localhost', 'https://u:p@a.com', 'https://[::1]/', 'https://a.com:81/']) expect(linkOf('website', bad), bad).toBeUndefined()
    expect(linkOf('telegram', 'https://t.me/ploot')).toBe('https://t.me/ploot')
  })

  test('text is only text', () => {
    expect(plain('Plo\u202eot\u200b\u0000\u2066', 32)).toBe('Ploot')
    expect(plain('a\n\n\tb\u2028c', 32)).toBe('a b c')
    expect(plain(`Z${'\u0301'.repeat(500)}algo`, 32)).toBe('\u0179\u0301\u0301algo')
    expect([...plain('🎮'.repeat(100), 32)]).toHaveLength(32)
    expect(plain('\ud800x\udfff', 32)).toBe('x')
    expect(plain('x'.repeat(5_000_000), 10)).toBe('x'.repeat(10))
    for (const none of [null, 5, {}, ['a'], '\u3164\u200b']) expect(plain(none, 32)).toBe('')
    // Tags stay letters, and React writes them as letters.
    expect(plain('<img src=x onerror=alert(1)>', 64)).toBe('<img src=x onerror=alert(1)>')
  })

  test('a picture is known by its first bytes', () => {
    expect(isPicture(PNG)).toBe(true)
    expect(isPicture(Buffer.from('\xff\xd8\xff\xe0', 'latin1'))).toBe(true)
    expect(isPicture(Buffer.from('RIFF1234WEBPVP8 ', 'latin1'))).toBe(true)
    for (const no of ['', '\x89PN', 'RIFF1234WAVE', '<svg', '%PDF', 'MZ']) expect(isPicture(Buffer.from(no, 'latin1')), no).toBe(false)
  })
})
