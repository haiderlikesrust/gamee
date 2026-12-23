import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { transform } from 'esbuild'
import { wordsMoment } from '../../bridge'
import { settingsSchema, type Economy, type Manifest } from '../../types'
import { describeThen, notInGame, readEconomy } from '../../rules'
import { get, type GameRow } from '../db'
import { dataPath, withoutSecrets } from '../env'
import { placeProblem } from './flavor'

// Whether a game's code really does what its manifest says, and what the creator's
// rules count on. A moment that never fires or a dial that turns nothing would look
// fine on the page and do nothing in the game, so a build with one is refused.

/** Code without comments and with joined strings, so that a mention in a comment does not count. */
export const plainCode = async (code: string) =>
  (await withoutSecrets(() => transform(code, { format: 'esm', target: 'es2022', legalComments: 'none', treeShaking: false, minifySyntax: true, logLevel: 'silent', charset: 'utf8' }))).code

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const literal = (s: string) => `["'\`]${escaped(s)}["'\`]`
const STRINGS = /["'`]([\w-]{1,80})["'`]/g

/** The first argument of every call of `name`, as it is written. */
function firstArguments(code: string, name: string): string[] {
  return [...code.matchAll(new RegExp(`\\b${name}\\(`, 'g'))].map((m) => {
    const from = m.index + m[0].length
    let depth = 0
    for (let i = from; i < Math.min(code.length, from + 400); i++) {
      const c = code[i]!
      if ('([{'.includes(c)) depth++
      else if (')]}'.includes(c)) { if (depth-- === 0) return code.slice(from, i).trim() } else if (c === ',' && depth === 0) return code.slice(from, i).trim()
    }
    return code.slice(from, from + 400)
  })
}

/** What a call can be about: ids written into it, and whether it also takes some that are worked out. */
function idsIn(code: string, name: string) {
  const args = firstArguments(code, name)
  const only = args.flatMap((a) => /^["'`]([\w-]+)["'`]$/.exec(a)?.[1] ?? [])
  return { only: new Set(only), any: new Set(args.flatMap((a) => [...a.matchAll(STRINGS)].map((m) => m[1]!))), open: args.some((a) => !/["'`][\w-]+["'`]/.test(a)) }
}
type Calls = ReturnType<typeof idsIn>
const calls = (c: Calls, id: string, code: string) => c.any.has(id) || (c.open && new RegExp(literal(id)).test(code))

const quoted = (ids: string[]) => ids.map((k) => `"${k}"`).join(', ')

/** Everything in a manifest that the code does not back up, as sentences for the builder. `code` comes from plainCode(). */
export function unwired(m: Manifest, code: string): string[] {
  const out: string[] = []
  const twice = (keys: string[]) => keys.filter((k, i) => keys.indexOf(k) !== i)
  for (const [part, keys] of [['dials', m.dials.map((d) => d.key)], ['moments', m.moments.map((x) => x.key)], ['packs', m.packs.map((p) => p.id)]] as const) {
    if (twice(keys).length) out.push(`${part} lists ${quoted(twice(keys))} twice.`)
  }
  for (const d of m.dials) {
    const start = m.params[d.key]
    if (typeof start !== 'number') out.push(`The dial "${d.key}" needs a number called "${d.key}" in params.`)
    else if (!(d.min < d.max) || start < d.min || start > d.max) out.push(`The dial "${d.key}" goes from ${d.min} to ${d.max}, and the number in params (${start}) must be inside that.`)
    if (!new RegExp(`${literal(d.key)}|\\bparams\\s*(?:\\?\\.|\\.)\\s*${escaped(d.key)}\\b|\\b${escaped(d.key)}\\b[^{}]*\\}\\s*=\\s*[\\w.]*\\bparams\\b`).test(code)) out.push(`The dial "${d.key}" turns nothing. Read it with ctx.num('${d.key}') where the number is used, or take the dial out.`)
  }
  const moments = idsIn(code, 'moment')
  const known = new Set(m.moments.map((x) => x.key))
  for (const { key } of m.moments) if (!calls(moments, key, code)) out.push(`The moment "${key}" never happens. Call ctx.moment('${key}') where it does, or take it out.`)
  const unknown = [...moments.only].filter((k) => !known.has(k))
  if (unknown.length) out.push(`The code calls ctx.moment with ${quoted(unknown)}, but moments does not list ${unknown.length === 1 ? 'it' : 'them'}. Add ${unknown.length === 1 ? 'it' : 'them'} with a short label.`)

  const offers = idsIn(code, 'offerPack'), stands = idsIn(code, 'spot')
  for (const p of m.packs) {
    const wrong = placeProblem(p)
    if (wrong) out.push(`packs: ${wrong}`)
    if (p.place === 'moment' && !calls(offers, p.id, code)) out.push(`The pack place "${p.id}" is for a moment, but the code never calls ctx.offerPack('${p.id}').`)
    if (p.place === 'world' && !calls(stands, p.id, code)) out.push(`The pack place "${p.id}" is in the world, but the code never puts it there with ctx.spot('${p.id}', { at }).`)
  }
  const lost = [...offers.only].filter((k) => !m.packs.some((p) => p.id === k))
  if (lost.length) out.push(`The code calls ctx.offerPack with ${quoted(lost)}, but packs does not list ${lost.length === 1 ? 'it' : 'them'}.`)
  return out
}

// ---- What the creator's rules count on --------------------------------------------

/** The rules in words that this code carries out. For a bundle, which has no comments any more. */
export const hooksOf = (code: string) => idsIn(code, 'onRule').any

export interface Lacks { /** Moments this rule waits for that the game does not have. */ moment: string | null; /** A "then" in words nobody has built. */ hook: boolean }
/** What a game still lacks for each rule. A rule that is not in the result works. */
export function lackingFor(rules: Economy['rules'], moments: readonly { key: string }[], hooks: ReadonlySet<string>): Map<string, Lacks> {
  const has = new Set(moments.map((m) => m.key))
  const out = new Map<string, Lacks>()
  for (const r of rules) {
    const key = r.when.on === 'moment' ? r.when.key : r.when.on === 'words' ? wordsMoment(r.id) : null
    const lacks: Lacks = { moment: key && !has.has(key) ? key : null, hook: r.then.some((t) => t.do === 'words') && !hooks.has(r.id) }
    if (lacks.moment || lacks.hook) out.set(r.id, lacks)
  }
  return out
}

const holder = globalThis as unknown as { __coinopHooks?: Map<string, ReadonlySet<string>> }
const hooks = (holder.__coinopHooks ??= new Map())
/** Rule ids a published version has code for. Published files never change, so one read is enough. */
export function publishedHooks(gameId: string, n: number): ReadonlySet<string> {
  const key = `${gameId}/${n}`
  let known = hooks.get(key)
  if (!known) {
    const file = dataPath('games', gameId, `v${n}`, 'main.js')
    known = existsSync(/* turbopackIgnore: true */ file) ? hooksOf(readFileSync(/* turbopackIgnore: true */ file, 'utf8')) : new Set<string>()
    if (hooks.size > 500) hooks.clear()
    hooks.set(key, known)
  }
  return known
}

/** Ids of the rules that wait for the AI, because the live version does not have what they need. */
export const waitingRules = (row: Pick<GameRow, 'id' | 'version_n'>, economy: Pick<Economy, 'rules'>, manifest: Pick<Manifest, 'moments'> | null): string[] =>
  [...lackingFor(economy.rules, manifest?.moments ?? [], row.version_n ? publishedHooks(row.id, row.version_n) : new Set()).keys()]

const readManifestOf = (gameId: string, n: number): Manifest | null => {
  try { return JSON.parse(readFileSync(path.join(dataPath('games', gameId, `v${n}`), 'manifest.json'), 'utf8')) as Manifest } catch { return null }
}

/** What the live version does for the creator's rules and settings and this build would not do any more, as sentences for the builder. */
export function droppedBy(gameId: string, m: Manifest, code: string): string[] {
  const row = get<Pick<GameRow, 'id' | 'version_n' | 'economy' | 'settings'>>('SELECT id, version_n, economy, settings FROM games WHERE id = ?', gameId)
  const live = row?.version_n ? readManifestOf(gameId, row.version_n) : null
  if (!row?.version_n || !live) return []
  const rules = readEconomy(row.economy).rules
  const now = lackingFor(rules, m.moments, hooksOf(code))
  const before = lackingFor(rules, live.moments ?? [], publishedHooks(gameId, row.version_n))
  const out: string[] = []
  for (const [id, lacks] of now) {
    if (lacks.moment && !before.get(id)?.moment) out.push(`A rule of the creator uses the moment "${lacks.moment}", and this build no longer has it. Keep it in moments and keep calling ctx.moment('${lacks.moment}').`)
    if (lacks.hook && !before.get(id)?.hook) out.push(`A rule of the creator is carried out by ctx.onRule('${id}'), and this build no longer has it. Put it back.`)
  }
  // Nothing a creator already uses may become "not in this game".
  const added = m.without.filter((w) => !live.without?.includes(w))
  for (const t of rules.filter((r) => r.on).flatMap((r) => r.then)) {
    const lack = notInGame(t, added)
    if (lack) out.push(`A rule of the creator does this: ${describeThen(t, { symbol: '', economy: readEconomy(row.economy), moments: [] }).text}. This build lists "${lack}" in without. Take it out and make it work.`)
  }
  const set = Object.keys(settingsSchema.parse(JSON.parse(row.settings)).dials)
  for (const key of set) {
    if (live.dials?.some((d) => d.key === key) && !m.dials.some((d) => d.key === key)) out.push(`The creator has set the dial "${key}", and this build no longer has it. Keep it in dials.`)
  }
  return out
}
