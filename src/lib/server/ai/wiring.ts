import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { transform } from 'esbuild'
import { wordsMoment } from '../../bridge'
import { settingsSchema, type Economy, type Manifest } from '../../types'
import { formatsOf, missing } from '../../match'
import { waysOf } from '../../rooms'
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
const firstArguments = (code: string, name: string) => callsOf(code, name).map((c) => c.arg)
/** The same with the place of each call. */
function callsOf(code: string, name: string): { at: number; arg: string }[] {
  return [...code.matchAll(new RegExp(`\\b${name}\\(`, 'g'))].map((m) => {
    const from = m.index + m[0].length, is = (to: number, trim = true) => ({ at: m.index, arg: trim ? code.slice(from, to).trim() : code.slice(from, to) })
    let depth = 0
    for (let i = from; i < Math.min(code.length, from + 400); i++) {
      const c = code[i]!
      if ('([{'.includes(c)) depth++
      else if (')]}'.includes(c)) { if (depth-- === 0) return is(i) } else if (c === ',' && depth === 0) return is(i)
    }
    return is(from + 400, false)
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

/** Whether code calls ctx.moment with this key. */
export const ringsIn = (code: string, key: string) => calls(idsIn(code, 'moment'), key, code)

/** Where code calls ctx.moment with this key, and where it calls it with one that is worked out. */
export const ringsAt = (code: string, key: string): { at: number; open: boolean }[] =>
  callsOf(code, 'moment').flatMap(({ at, arg }): { at: number; open: boolean }[] => (new RegExp(literal(key)).test(arg) ? [{ at, open: false }] : /["'`][\w-]+["'`]/.test(arg) ? [] : [{ at, open: true }]))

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
  out.push(...roomsUnwired(m, code), ...savesUnwired(code))
  const lost = [...offers.only].filter((k) => !m.packs.some((p) => p.id === k))
  if (lost.length) out.push(`The code calls ctx.offerPack with ${quoted(lost)}, but packs does not list ${lost.length === 1 ? 'it' : 'them'}.`)
  return out
}

/** What the engine cannot carry to other screens yet, see RoomApi in rooms.ts. */
const NOT_TOGETHER = { topDown: 'ctx.topDown', flyer: 'ctx.flyer', armor: 'ctx.armor', duel: 'ctx.duel', crowd: 'ctx.crowd', path: 'ctx.path', balls: 'ctx.balls' }
const FROM_CTX = /\{([^{}]*)\}\s*=\s*(?:\w+\.)?ctx\b/g

function roomsUnwired(m: Manifest, code: string): string[] {
  // Written as ctx.room, or taken out of ctx by name. A room of a dungeon that is called room is something else.
  const taken = new Set([...code.matchAll(FROM_CTX)].flatMap((x) => x[1]!.split(',').map((n) => n.split(':')[0]!.trim())))
  const has = (name: string) => taken.has(name) || new RegExp(`\\bctx\\.${name}\\b`).test(code)
  // The armed race is for one player, and keeps the files of the realistic race letter for letter, the one for matches too. Nobody may change that one, see fixed files in parts.ts.
  if (!m.rooms.length) return m.template !== 'gunrace' && has('room') && /\broom\.(?:shared|send|bind|fill|deal|body)\(/.test(code) ? ['The code shares things through ctx.room, but rooms in manifest.json is empty. List there how people play together, or take that code out.'] : []
  // In a parameter like ({ room }) it cannot be told whose it is, so that counts as well.
  if (!has('room') && !/\{[^{}]*\broom\b[^{}]*\}/.test(code)) return ['rooms in manifest.json says that people play together, but the code never uses ctx.room. Build it, or make rooms an empty list.']
  // Whoever plays in step needs nothing carried: every screen counts its walkers and crowds for itself.
  const inStep = /\.inStep\(/.test(code)
  const not = Object.entries(NOT_TOGETHER).filter(([k]) => has(k) && !(inStep && (k === 'path' || k === 'crowd'))).map(([, name]) => name)
  const out = not.length ? [`rooms in manifest.json says that people play together, but other screens cannot see ${not.join(', ')} yet. Use something else for it, or make rooms an empty list.`] : []
  // Whether goals or points win hangs on this one word, so the two have to go together.
  const scored = [...code.matchAll(/\broom\.ball\(/g)].some((x) => /\bgoals\s*:/.test(objectAt(code, x.index + x[0].length) ?? '')), says = !!m.match?.has.includes('goals')
  if (scored && !says) out.push('ctx.room.ball has goals, but match.has in manifest.json does not list "goals", so points would decide who wins. Add it, see the guide ball.')
  if (says && !scored) out.push('match.has in manifest.json lists "goals", but the code never makes a ball with ctx.room.ball({ goals }). Make one, see the guide ball, or take the word out.')
  return out
}

// ---- What a game keeps for its players ----------------------------------------------------

/** The text of the object that begins at `from`, or null when something else stands there. */
function objectAt(code: string, from: number): string | null {
  if (code[from] !== '{') return null
  for (let i = from, depth = 0; i < code.length; i++) {
    const c = code[i]!
    if (c === '"' || c === "'" || c === '`') { for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++ } else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c) && --depth === 0) return code.slice(from, i + 1)
  }
  return null
}
/** Names and values of an object that is written out. A shorthand, a spread or a worked out name has the value ''. */
function fieldsOf(object: string): [name: string, value: string][] {
  const out: [string, string][] = []
  let part = '', depth = 0
  const done = () => { const m = /^\s*(?:([\w$]+)|"([^"]*)"|'([^']*)')\s*(?::([\s\S]*))?$/.exec(part); if (part.trim()) out.push([m ? m[1] ?? m[2] ?? m[3]! : part.trim().slice(0, 40), m?.[4]?.trim() ?? '']); part = '' }
  for (let i = 1; i < object.length - 1; i++) {
    const c = object[i]!
    if (c === '"' || c === "'" || c === '`') { const from = i; for (i++; i < object.length && object[i] !== c; i++) if (object[i] === '\\') i++; part += object.slice(from, i + 1); continue }
    if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--
    if (c === ',' && depth === 0) done(); else part += c
  }
  done()
  return out
}
/** Words of a name like bestWave or max_level. */
const wordsIn = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/)
/** What usually makes the next run easier, and the words that turn it into a mere record of what was. */
const HELPS = /^(?:levels?|waves?|stages?|chapters?|floors?|unlock(?:s|ed)?|reached|progress|upgrades?|perks?|weapons?|damage|power|skills?|strength|lives|health|money|gold|cash|gems|xp|exp|experience)$/
const RECORD = /^(?:best|most|top|high|highest|longest|farthest|fastest|record|records|last|seen|known|knows|beaten|won|played|told|taught|total|ever|shown|look|skin|color|colour)$/
const OWNED = /^(?:coins?|tokens?|balance|tiers?|wallet)$/

/** The engine refuses what is wrong as soon as the game runs. This says it earlier, and looks for what only a reader can see. */
function savesUnwired(code: string): string[] {
  const taken = [...code.matchAll(FROM_CTX)].some((x) => x[1]!.split(',').some((n) => /^\s*save\s*$/.test(n)))
  // A canvas is often called ctx too, and its save() takes nothing.
  const calls = [...code.matchAll(taken ? /(?:\bctx\.|(?<![\w$.]))save\((?!\s*\))/g : /\bctx\.save\((?!\s*\))/g)].map((m) => m.index + m[0].length)
  if (!calls.length) return []
  if (calls.length > 1) return ['ctx.save is called in more than one place. There is one save in a game: call it once in setup, with everything in it.']
  const o = objectAt(code, calls[0]!), parts = o && fieldsOf(o)
  if (!parts || parts.some(([k, v]) => (k !== 'start' && k !== 'keep') || !v.startsWith('{'))) return ['Write the defaults right into the call: ctx.save({ start: { ... }, keep: { ... } }), with nothing else beside start and keep.']
  const out: string[] = [], inside = (v: string): [string, string][] => (v.startsWith('{') ? fieldsOf(v) : [])
  for (const [part, v] of parts) for (const [k] of inside(v)) if (wordsIn(k).some((w) => OWNED.test(w))) out.push(`ctx.save has "${k}" in ${part}. Coins, items and tiers of a player come from the page, see 15, and are never kept by a game. If it is something else, give it another name.`)
  const helps = inside(parts.find(([k]) => k === 'keep')?.[1] ?? '').flatMap(([k, v]) => [k, ...inside(v).map(([x]) => x)]).filter((k) => wordsIn(k).some((w) => HELPS.test(w)) && !wordsIn(k).some((w) => RECORD.test(w)))
  if (helps.length) out.push(`ctx.save has ${quoted(helps)} in keep. keep is there in ranked runs too, so whatever makes a run easier, longer or worth more belongs in start. If it is only shown, call it what it is, for example "bestLevel".`)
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

const holder = globalThis as unknown as { __plootHooks?: Map<string, ReadonlySet<string>> }
const hooks = (holder.__plootHooks ??= new Map())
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
  const settings = settingsSchema.parse(JSON.parse(row.settings)), set = Object.keys(settings.dials)
  const ways = (r: Manifest['rooms'] | undefined) => waysOf(settings.together, r ?? [], 'works').ways.map((w) => `${w.way}${w.as ? ` (${w.as})` : ''}`)
  if (settings.match) {
    const had = formatsOf(settings, live, 'works').formats.map((f) => f.format), lost = formatsOf(settings, m, 'works').waits.filter((f) => had.some((h) => h.id === f.id))
    if (lost.length) out.push(`People play this game like this: ${lost.map((f) => `“${f.name}”`).join(', ')}. This build cannot do it any more: match in manifest.json no longer lists ${m.match ? [...new Set(lost.flatMap((f) => missing(f, m.match!)))].join(', ') : 'anything'}. Put it back, and keep it working.`)
  }
  const kept = ways(m.rooms), gone = ways(live.rooms).filter((w) => !kept.includes(w))
  if (gone.length) out.push(`People play this game together: ${gone.join(' and ')}. This build no longer has it in rooms. Put it back, and keep it working.`)
  for (const key of set) {
    if (live.dials?.some((d) => d.key === key) && !m.dials.some((d) => d.key === key)) out.push(`The creator has set the dial "${key}", and this build no longer has it. Keep it in dials.`)
  }
  return out
}
