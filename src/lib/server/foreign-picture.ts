import { lookup as ask } from 'node:dns/promises'
import https, { type RequestOptions } from 'node:https'
import type { ClientRequest, IncomingMessage } from 'node:http'
import { BlockList, isIPv6, type LookupFunction } from 'node:net'
import { siteOrigin } from './http'

// What a coin from somewhere else says about itself. Its address on the chain points to a file that a stranger wrote, and
// that file points to a picture. So nothing in here is trusted: only https, only a few well known places, never a second
// address that an answer names, never a computer in our own network, and never more than a little of it. What comes out is
// plain text and the bytes of a picture, which uploads.ts then draws anew.

const JSON_MAX = 64 * 1024
const PICTURE_MAX = 5 * 1024 * 1024
/** For looking up the name, connecting and reading together. A file of IPFS that nobody asked for lately often takes five seconds. */
const PATIENCE = 12_000

/** Places where coins of pump.fun keep their pictures. */
const HOSTS = ['ipfs.io', 'gateway.pinata.cloud', 'arweave.net']
const PINATA = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.mypinata\.cloud$/
/** Everybody who keeps a file of IPFS has the same one, so both are asked and the first answer counts. */
const IPFS = ['https://ipfs.io', 'https://gateway.pinata.cloud']

export class NotRead extends Error {
  /** why: a sentence for the owner, who can then upload the picture himself. */
  constructor(readonly why: string) { super(why) }
}

/** The address itself, when it may be asked at all. */
export function allowed(text: unknown): URL {
  if (typeof text !== 'string' || !text || text.length > 500) throw new NotRead('The coin names no address for it.')
  const url = URL.parse(text.trim().replace(/^ipfs:\/\/(?:ipfs\/)?/i, `${IPFS[0]}/ipfs/`).replace(/^ar:\/\//i, 'https://arweave.net/'))
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) throw new NotRead('The address that the coin names is not a plain https address.')
  const own = URL.parse(siteOrigin())
  if (!HOSTS.includes(url.hostname) && !PINATA.test(url.hostname) && !(own?.protocol === 'https:' && own.host === url.host)) throw new NotRead(`It is kept at ${url.hostname.slice(0, 80)}, and this site does not read from there.`)
  return url
}

// ---- Only the open internet -----------------------------------------------

const closed = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) closed.addSubnet(net, bits, 'ipv4')
/** Inside the public part of IPv6, but for tests or wrapped around an address of the older kind. */
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) closed.addSubnet(net, bits, 'ipv6')
const open6 = new BlockList()
open6.addSubnet('2000::', 3, 'ipv6')

/** Whether anybody on the internet reaches this address, and not only somebody in the same house or on the same computer. */
export const isPublic = (ip: string): boolean => (isIPv6(ip) ? open6.check(ip, 'ipv6') && !closed.check(ip, 'ipv6') : /^\d+\.\d+\.\d+\.\d+$/.test(ip) && !closed.check(ip, 'ipv4'))

/** The ways to the outside, so that a test can put its own in their place. */
export interface Web {
  resolve(host: string): Promise<{ address: string; family: number }[]>
  request(url: URL, o: RequestOptions, on: (res: IncomingMessage) => void): ClientRequest
  isPublic(ip: string): boolean
}
const INTERNET: Web = { resolve: (host) => ask(host, { all: true }), request: (url, o, on) => https.request(url, o, on), isPublic }

const AWAY = 'The place where it is kept did not answer in time.'
const PRIVATE = 'The address that the coin names does not lead to the open internet.'

/** Exactly this address, at most max bytes of it. A redirect is an answer like every other wrong one. */
export function fetchForeign(url: URL, max: number, web: Web = INTERNET, patience = PATIENCE): Promise<Buffer> {
  return new Promise((done, no) => {
    let req: ClientRequest | undefined
    const end = (why: string) => { clearTimeout(clock); no(new NotRead(why)); req?.destroy() }
    const clock = setTimeout(() => end(AWAY), patience)
    // The connection goes to the very address that was checked. Were the name asked again, the second answer could be another.
    const lookup: LookupFunction = (host, o, back) => {
      web.resolve(host).then((all) => {
        if (!all.length || !all.every((a) => web.isPublic(a.address))) throw new NotRead(PRIVATE)
        if (o.all) back(null, all)
        else back(null, all[0]!.address, all[0]!.family)
      }).catch((e: Error) => back(e, '', 4))
    }
    // Without an agent: a kept connection would not ask lookup again.
    req = web.request(url, { method: 'GET', agent: false, lookup, headers: { accept: '*/*', 'accept-encoding': 'identity', 'user-agent': 'coin-details' } }, (res) => {
      if (!web.isPublic(res.socket.remoteAddress ?? '')) return end(PRIVATE)
      if (res.statusCode !== 200) return end(res.statusCode && res.statusCode >= 300 && res.statusCode < 400 ? 'The place where it is kept sends us on to another address, and this site does not follow.' : `The place where it is kept answered with ${res.statusCode}.`)
      if (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity') return end('The answer is packed in a way that this site does not open.')
      const big = `It is larger than ${max >= 1 << 20 ? `${max >> 20} MB` : `${max >> 10} KB`}.`
      if (Number(res.headers['content-length'] ?? 0) > max) return end(big)
      const parts: Buffer[] = []
      let size = 0
      res.on('data', (b: Buffer) => { size += b.length; if (size > max) end(big); else parts.push(b) })
      res.on('end', () => { clearTimeout(clock); if (res.complete) done(Buffer.concat(parts)); else no(new NotRead(AWAY)) })
      res.on('error', () => end(AWAY))
    })
    req.on('error', (e) => end(e instanceof NotRead ? e.why : 'The place where it is kept could not be reached.'))
    req.end()
  })
}

/** A file of IPFS from whoever has it first. */
async function anywhere(text: unknown, max: number, web?: Web): Promise<Buffer> {
  const url = allowed(text), more = /^\/ipfs\/\w/.test(url.pathname) ? IPFS.filter((o) => o !== url.origin).slice(0, 1).map((o) => new URL(url.pathname, o)) : []
  return Promise.any([url, ...more].map((u) => fetchForeign(u, max, web))).catch((e: AggregateError) => { throw e.errors[0] })
}

// ---- Words and links -------------------------------------------------------

/** Plain text on one line: nothing invisible, nothing that turns the direction, no towers of accents, at most so many letters. */
export function plain(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return ''
  const text = raw.slice(0, max * 20).normalize('NFC').replace(/\s+/gu, ' ').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]/gu, '').replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(/ {2,}/g, ' ').trim()
  return [...text].slice(0, max).join('').trim()
}

export interface Links { x?: string; telegram?: string; website?: string }
const PLACES = { x: ['x.com', 'twitter.com'], telegram: ['t.me', 'telegram.me'] }
/** An https address of the right place, or undefined. */
export function linkOf(kind: keyof Links, raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 200) return undefined
  const text = raw.trim(), url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port || !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(url.hostname) || url.href.length > 200) return undefined
  if (kind === 'website') return url.href
  return PLACES[kind].includes(url.hostname.replace(/^www\./, '')) && url.pathname.length > 1 ? `https://${url.hostname}${url.pathname}` : undefined
}

/** By what is in it, never by what somebody says it is. An SVG is a program and not a picture. */
export const isPicture = (b: Uint8Array): boolean => {
  const at = (from: number, text: string) => Buffer.from(b.buffer, b.byteOffset + from, Math.min(text.length, Math.max(0, b.length - from))).toString('latin1') === text
  return at(0, '\x89PNG\r\n\x1a\n') || at(0, '\xff\xd8\xff') || (at(0, 'RIFF') && at(8, 'WEBP'))
}

/** trouble: what could not be read and why, as sentences for the owner. */
export interface Details { description: string; links: Links; picture: Buffer | null; trouble: string | null }

export async function readDetails(uri: string, web?: Web): Promise<Details> {
  const out: Details = { description: '', links: {}, picture: null, trouble: null }
  const said = (what: string, e: unknown) => { if (!(e instanceof NotRead)) throw e; out.trouble = `${what} ${e.why}` }
  let about: Record<string, unknown>
  try {
    const bytes = await anywhere(uri, JSON_MAX, web)
    try { about = JSON.parse(bytes.toString('utf8')) as Record<string, unknown> } catch { throw new NotRead('What is kept there is not what a coin says about itself.') }
    if (!about || typeof about !== 'object' || Array.isArray(about)) throw new NotRead('What is kept there is not what a coin says about itself.')
  } catch (e) { said('Its picture and its text could not be read.', e); return out }
  out.description = plain(about.description, 500)
  const more = about.extensions && typeof about.extensions === 'object' ? about.extensions as Record<string, unknown> : {}
  for (const [kind, name] of [['x', 'twitter'], ['telegram', 'telegram'], ['website', 'website']] as const) {
    const link = linkOf(kind, about[name]) ?? linkOf(kind, more[name])
    if (link) out.links[kind] = link
  }
  try {
    const bytes = await anywhere(about.image, PICTURE_MAX, web)
    if (!isPicture(bytes)) throw new NotRead('It is not a PNG, JPG or WebP picture.')
    out.picture = bytes
  } catch (e) { said('Its picture could not be read.', e) }
  return out
}
