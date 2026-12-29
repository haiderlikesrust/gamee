import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { gameName, judgePart, partLine, wantedIn, type Part } from '../../parts'
import { dialSchema, LOOKS, momentSchema, TEMPLATE_IDS, type Manifest, type TemplateId } from '../../types'
import { settingsOf } from '../lookup'
import type { BuildContext } from './builder'
import type { ToolDef } from './openrouter'
import { LIMITS, listFiles, manifestText, readManifest, scanCode, SOURCE_EXT } from './policy'
import { isHidden, templateDir } from './templates'
import { checkManifest, safePath, ToolError } from './tools'

// The library of parts for the builder: the labels in games/parts, the file parts.json that says which parts a game has
// and which of its files are protected, and the tool that copies a part into a game. A game without parts.json is from
// before there were parts. It gets nothing from here, letter for letter as it was.

/** The switch of this server. Off: no parts.json for new coins, no tool, no list. Files that are protected already stay so. */
export const partsOn = () => ['', 'on'].includes((process.env.PARTS ?? '').trim())

// ---- The labels -----------------------------------------------------------------------------------

const ID = /^[a-z][a-z0-9-]{0,39}$/
/** Only a plain name, so a label can never point out of a folder. main.js belongs to the game. */
const fileName = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_-]{0,39}\.js$/).refine((f) => f.toLowerCase() !== 'main.js', 'main.js is no part')
/** The same for a file in a game, which can lie in a folder of it. */
const gameFile = z.string().max(120).regex(/^(?:[A-Za-z0-9_][A-Za-z0-9_-]*\/){0,4}[A-Za-z0-9_][A-Za-z0-9_.-]*\.js$/).refine((f) => !f.includes('..'))
const names = z.array(z.string().trim().min(1).max(60)).max(20).default([])
const works = (w: string) => { try { return new RegExp(w, 'g').exec('') === null } catch { return false } }
const partSchema: z.ZodType<Part> = z.object({
  id: z.string().regex(ID).refine((id) => !id.startsWith('own-'), 'own- is for parts that the AI made'),
  v: z.number().int().min(1), name: z.string().trim().min(3).max(60), what: z.string().trim().min(10).max(300),
  from: z.enum(['own', 'engine', ...TEMPLATE_IDS]), files: z.array(fileName).max(12), how: z.enum(['take', 'set', 'engine']),
  look: z.array(z.enum(LOOKS)).min(1), tried: z.array(z.enum(TEMPLATE_IDS)).min(1),
  needs: names, gives: names, holds: names,
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).default({}), dials: z.array(dialSchema).default([]), moments: z.array(momentSchema).default([]),
  prove: z.string().nullable().default(null), points: z.object({ second: z.number().min(0), run: z.number().min(0) }).default({ second: 0, run: 0 }),
  cost: z.union([z.literal(1), z.literal(2), z.literal(3)]), matches: z.boolean(), touch: z.boolean(),
  words: z.array(z.string().min(3).refine(works, 'no pattern, or one that finds nothing at all')).default([]),
  use: z.array(z.object({ file: z.string(), add: z.string(), where: z.string() })).default([]), close: names, mistakes: z.string().default(''),
}).refine((p) => (p.how === 'engine') === (p.from === 'engine') && (p.how === 'engine') === !p.files.length, 'from, how and files do not go together') as unknown as z.ZodType<Part>

const library = () => path.resolve(process.cwd(), 'games', 'parts')
function readLabels(): { parts: Part[]; faults: string[] } {
  const parts: Part[] = [], faults: string[] = [], dir = library()
  for (const e of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []) {
    if (!e.isDirectory()) continue
    try {
      const r = partSchema.safeParse(JSON.parse(readFileSync(path.join(dir, e.name, 'part.json'), 'utf8')))
      if (!r.success) faults.push(`${e.name}: ${r.error.issues.map((i) => `${i.path.join('.') || 'label'}: ${i.message}`).join('; ')}`)
      else if (r.data.id !== e.name) faults.push(`${e.name}: its id is "${r.data.id}"`)
      else parts.push(r.data)
    } catch (x) { faults.push(`${e.name}: ${(x as Error).message}`) }
  }
  return { parts: parts.sort((a, b) => a.id.localeCompare(b.id)), faults }
}
/** Every part of the library. One with a broken label is left out, see labelFaults(). */
export const labels = (): Part[] => readLabels().parts
/** What is wrong with labels, for the tests. */
export const labelFaults = (): string[] => readLabels().faults

/** Where the files of a part are. */
export const partDir = (p: Pick<Part, 'id' | 'from'>) => (p.from === 'own' || p.from === 'engine' ? path.join(library(), p.id) : templateDir(p.from))
/** The text of a file of a part, or null. Links are not followed. */
function fileOf(p: Part, file: string): string | null {
  const at = path.join(partDir(p), file)
  return lstatSync(at, { throwIfNoEntry: false })?.isFile() ? readFileSync(at, 'utf8') : null
}
/** The parts that a starting game is made of: "set", tried there, and all their files lie in its folder. So the parts of the race name the armed race in `tried` as well. */
export const partsOf = (template: TemplateId, all: readonly Part[] = labels()): Part[] =>
  all.filter((p) => p.how === 'set' && p.tried.includes(template) && p.files.every((f) => existsSync(path.join(templateDir(template), f))))

// ---- parts.json, the file in a game ----------------------------------------------------------------

export const PARTS_FILE = 'parts.json'
const partsFileSchema = z.object({
  v: z.literal(1),
  parts: z.array(z.object({ id: z.string().regex(ID), v: z.number().int().min(1), files: z.array(gameFile).max(12) })).max(40),
  fixed: z.array(gameFile).max(40),
})
export type PartsFile = z.infer<typeof partsFileSchema>
const written = (f: PartsFile) => JSON.stringify(f)

/** Tested against each other, or what a prize rests on. The AI may not change them. */
const RACE = ['craft.js', 'car.js', 'tune.js', 'contact.js', 'race.js', 'net.js', 'unseen.js']
const FIXED: Partial<Record<TemplateId, string[]>> = { motorsport: RACE, gunrace: [...RACE, 'cargun.js', 'hunt.js'] }

/** What parts.json of this game folder says, or null: a game from before, or something else that has this name. */
export function partsIn(dir: string): PartsFile | null {
  const at = path.join(dir, PARTS_FILE), is = lstatSync(at, { throwIfNoEntry: false })
  if (!is?.isFile() || is.size > 20_000) return null
  try { return partsFileSchema.safeParse(JSON.parse(readFileSync(at, 'utf8'))).data ?? null } catch { return null }
}

/** parts.json for a new coin that starts from this game. Null: it gets none, because nothing here has a label or the switch is off. */
export function partsFileFor(template: TemplateId): string | null {
  if (!partsOn()) return null
  const parts = partsOf(template).map(({ id, v, files }) => ({ id, v, files }))
  const fixed = (FIXED[template] ?? []).filter((f) => existsSync(path.join(templateDir(template), f)))
  return parts.length || fixed.length ? written({ v: 1, parts, fixed }) : null
}

/** Writes down a part that the AI made for this one game, after it has passed. `id` is made from its name. */
export function noteOwnPart(dir: string, name: string, files: string[]): void {
  const had = partsIn(dir)
  if (!had) return
  const slug = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '')
  // Names in other letters can come to the same id, and then both stand under it.
  const id = `own-${slug || 'part'}`, same = had.parts.find((p) => p.id === id)?.files.filter((f) => existsSync(path.join(dir, f))) ?? []
  const next = partsFileSchema.safeParse({ ...had, parts: [...had.parts.filter((p) => p.id !== id), { id, v: 1, files: [...new Set([...files, ...same])].slice(0, 12) }] })
  if (next.success) writeFileSync(path.join(dir, PARTS_FILE), written(next.data))
}

// ---- Protected files --------------------------------------------------------------------------------

const TOLD = 'Leave out what cannot be done without it, and say so in one plain sentence in the notes of finish.'
/** Why the AI may not write or delete this file, or null. `from` is the folder of the version that the job began with. For the hook of the tools. */
export function fixedFile(from: string, file: string): string | null {
  const known = partsIn(from), is = file.toLowerCase()
  if (!known) return null
  if (is === PARTS_FILE) return `${PARTS_FILE} is kept by the tool part. Nobody else writes it.`
  return known.fixed.some((f) => f.toLowerCase() === is) ? `${file} is a protected file: it is tested as it is, and what players earn rests on it. ${TOLD}` : null
}

/** The same for the tools of the builder in every game: this name is ours. A game from before that has a file of its own under it keeps it. */
export const heldFile = (from: string, file: string): string | null =>
  fixedFile(from, file) ?? (file.toLowerCase() === PARTS_FILE && !existsSync(path.join(from, PARTS_FILE)) ? `${PARTS_FILE} is a name that this site keeps for itself. Give your file another one.` : null)

/** Files that main.js brings into the game, over any number of steps. */
function usedIn(dir: string, read: (dir: string, f: string) => string | null): Set<string> {
  const seen = new Set<string>(), open = ['main.js']
  for (let f = open.pop(); f !== undefined; f = open.pop()) {
    const text = seen.has(f) ? null : read(dir, f)
    if (text === null) continue
    seen.add(f)
    // Only where a line begins, so one that was turned into a comment does not count.
    for (const m of text.matchAll(/(?:^|;)\s*(?:import\s*(?:[^"'`;]*?\bfrom\s*)?|export\b[^"'`;]*?\bfrom\s*)["'](\.{1,2}\/[^"']+)["']/gm)) open.push(path.posix.join(path.posix.dirname(f), m[1]!))
  }
  return seen
}
/** Lines long enough to say where they come from. */
const longLines = (text: string) => new Set(text.split('\n').map((l) => l.trim()).filter((l) => l.length > 24 && !/^(?:import\b|\/\/|\*)/.test(l)))
/** Of the lines of a protected file, the part that may stand in another file as well. */
const COPY = 0.5
/** A protected file that the game goes around: it does not use it any more, or most of it stands in another file too. */
function wentAround(fixed: readonly string[], from: string, now: string): string | null {
  const text = (dir: string, f: string) => { const at = path.join(dir, f); return lstatSync(at, { throwIfNoEntry: false })?.isFile() ? readFileSync(at, 'utf8') : null }
  const before = usedIn(from, text), after = usedIn(now, text), left = fixed.filter((f) => before.has(f) && !after.has(f))
  if (left.length) return `${left.join(', ')} ${left.length > 1 ? 'are protected files, and main.js does not use them' : 'is a protected file, and main.js does not use it'} any more. Connect it as it was. ${TOLD}`
  const own = fixed.map((f) => ({ f, lines: longLines(text(from, f) ?? '') })).filter((x) => x.lines.size >= 4)
  for (const { path: f } of listFiles(now)) {
    if (!f.endsWith('.js') || fixed.includes(f)) continue
    const code = text(now, f), was = text(from, f)
    if (code === null || code === was) continue
    // What stood in both of them before is nothing that this build has copied.
    const has = longLines(code), had = longLines(was ?? ''), copied = own.find((x) => [...x.lines].filter((l) => has.has(l) && !had.has(l)).length > x.lines.size * COPY)
    if (copied) return `${f} is a copy of ${copied.f}, and that is a protected file. Delete the copy and call the file as it is. ${TOLD}`
  }
  return null
}

/** What is different between two game folders although it is protected, as a sentence for the AI, or null. Nothing is protected in a game from before. */
export function fixedProblem(from: string, now: string): string | null {
  const was = partsIn(from)
  if (!was) return partsIn(now) ? `${PARTS_FILE} is a name that this site keeps for itself. Delete it.` : null
  const is = partsIn(now)
  // The tool only ever adds a part to it.
  if (!is || [...is.fixed].sort().join() !== [...was.fixed].sort().join() || was.parts.some((p) => !is.parts.some((x) => x.id === p.id))) return `${PARTS_FILE} is not as it was. Only the tool part may change it.`
  const read = (dir: string, f: string) => { const at = path.join(dir, f); return lstatSync(at, { throwIfNoEntry: false })?.isFile() ? readFileSync(at) : null }
  const bad = was.fixed.filter((f) => { const a = read(from, f), b = read(now, f); return a ? !b?.equals(a) : b !== null })
  return bad.length ? `${bad.join(', ')} ${bad.length > 1 ? 'are protected files and have' : 'is a protected file and has'} to be as before. ${TOLD}` : wentAround(was.fixed, from, now)
}

// ---- What the plan is told ----------------------------------------------------------------------------

/** Parts that this game has, and those it can take. Null: it gets no parts. */
function partsHere(c: BuildContext): { here: Part[]; free: Part[] } | null {
  const file = c.job.kind === 'autofix' || !partsOn() ? null : partsIn(c.ws.root)
  if (!file) return null
  const all = shown(c), here = hereIn(c.ws.root, file, all), m = manifestIn(c) ?? c.ws.original
  return { here, free: all.filter((p) => p.how !== 'set' && !here.includes(p) && judged(c, p, m, here) === null) }
}
/** For the plan of a new game: the names of the parts, so that it says the same as the library. Empty for a game from before. */
export function partsToPlan(c: BuildContext): string {
  const p = partsHere(c)
  if (!p || (!p.here.length && !p.free.length)) return ''
  const named = (list: Part[]) => list.map((x) => x.name).join(', ')
  return `# Parts\n${p.here.length ? `It is made of: ${named(p.here)}.\n` : ''}${p.free.length ? `Finished parts that can be added right away: ${named(p.free)}.\n` : ''}Use these exact names in "parts" where you mean them. What none of them does is missing.`
}
/** Finished parts that can be copied into this game as it is, for a creator. dir: its files. */
export function partsReady(game: BuildContext['game'], dir: string): Part[] {
  const m = readManifest(dir)
  return 'manifest' in m ? partsHere({ game, ws: { root: dir, original: m.manifest }, job: { kind: 'request' } } as BuildContext)?.free.filter((p) => p.how === 'take') ?? [] : []
}
/** The part to take for something that a plan calls missing, or null. */
export function partFor(c: BuildContext, name: string): string | null {
  const free = partsHere(c)?.free.filter((p) => p.how === 'take') ?? [], plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return (free.find((p) => plain(p.name) === plain(name) || p.id === plain(name)) ?? wantedIn(name, free)[0])?.id ?? null
}

// ---- What the builder is told -------------------------------------------------------------------------

const TASK = 1800
/** The parts of this game that are really there, by their labels. */
function hereIn(root: string, file: PartsFile, all: readonly Part[]): Part[] {
  const there = file.parts.filter((p) => p.files.every((f) => existsSync(path.join(root, f))))
  return all.filter((p) => there.some((x) => x.id === p.id))
}
/** Parts that belong to a game nobody may see yet are not shown in another one. */
const shown = (c: BuildContext) => labels().filter((p) => p.tried.some((t) => t === c.game.template || !isHidden(t)))
const together = (c: BuildContext, m: Manifest) => m.rooms.length > 0 && (settingsOf(c.game).together?.way ?? 'alone') !== 'alone'
const judged = (c: BuildContext, p: Part, m: Manifest, here: readonly Part[]) => {
  const j = judgePart(p, { template: c.game.template, look: c.ws.original.look, matches: together(c, m), has: here, open: TEMPLATE_IDS.filter((t) => !isHidden(t)) })
  return j.no ?? j.but
}
const manifestIn = (c: BuildContext) => { const m = readManifest(c.ws.root); return 'manifest' in m ? m.manifest : null }

/** For the task: which parts this game has, which it can take, and which files are protected. Nothing for a game from before. */
export function partsPart(c: BuildContext): string[] {
  const file = partsIn(c.ws.root)
  if (!file) return []
  const fixed = file.fixed.length ? `Protected files, nobody can change or delete them: ${file.fixed.join(', ')}. They are tested as they are, and what players earn rests on them. Read them and call them. ${TOLD}` : ''
  // A repair takes no parts, and without the switch there are none to take.
  if (c.job.kind === 'autofix' || !partsOn()) return fixed ? [`# Protected files\n${fixed}`] : []
  const all = shown(c), here = hereIn(c.ws.root, file, all), m = manifestIn(c) ?? c.ws.original
  const free = all.filter((p) => p.how !== 'set' && !here.includes(p) && judged(c, p, m, here) === null)
  const own = file.parts.filter((p) => p.id.startsWith('own-') && p.files.length).flatMap((p) => p.files)
  const head = '# Parts\nFinished parts that are tried and tested. Before you write something new, look whether one does it: part({ find }). Take one only when this game needs it.'
  const [ready, has] = [free.length ? 'Ready to take. part({ take }) copies the files and says how to connect them, so never write them again:' : '', here.length ? `In this game already. Change them in place with edit_file${fixed ? ', but not the protected files below' : ''}:` : '']
  const end = [own.length ? `Made for this game: ${own.slice(0, 8).join(', ')}.` : '', fixed].filter(Boolean)
  let room = TASK - [head, ready, has, ...end].join('\n').length - 80, cut = false
  const fitting = (list: Part[]) => list.flatMap((p) => { const l = `- ${partLine(p)}`; if (l.length + 1 > room) { cut = true; return [] } room -= l.length + 1; return [l] })
  const a = fitting(free), b = fitting(here)
  return [[head, ...(ready ? [ready, ...a] : []), ...(has ? [has, ...b] : []), ...(cut ? ['There are more, see part({ find }).'] : []), ...end].join('\n')]
}

// ---- The tool -------------------------------------------------------------------------------------------

/** Characters of one answer that shows a part, and of a list. */
const ONE_SHOW = 12_000, ONE_LIST = 1500
const usable = (c: BuildContext) => partsOn() && c.job.kind !== 'autofix' && partsIn(c.ws.root) !== null

/** Added behind the other tools, only for a game that has a parts.json, and never in a repair. */
export function partTools(c: BuildContext): ToolDef[] {
  if (!usable(c) || !shown(c).length) return []
  return [{ type: 'function', function: {
    name: 'part',
    description: 'The library of finished parts. Give exactly one of these. find: what you need in a few words, or empty for all parts. show: the id of a part, gives its label and its code. take: the id of a part, copies its files into this game, adds its numbers and moments to manifest.json and says which lines connect it. Taking costs far less than writing the same thing.',
    parameters: { type: 'object', properties: { find: { type: 'string', description: 'For example "carry something"' }, show: { type: 'string', description: 'Id of a part' }, take: { type: 'string', description: 'Id of a part' } }, required: [], additionalProperties: false },
  } }]
}

/** What the tool part returns. Throws a ToolError for what it cannot give or do. A take that fails has changed nothing. */
export async function partTool(c: BuildContext, args: Record<string, unknown>): Promise<string> {
  if (!usable(c)) throw new ToolError('There is no tool called "part".')
  const given = (['find', 'show', 'take'] as const).filter((k) => typeof args[k] === 'string' && (k === 'find' || (args[k] as string).trim()))
  // An empty find beside another one is only a field that was filled in for nothing.
  const [what, more] = given.length > 1 ? given.filter((k) => (args[k] as string).trim()) : given
  if (!what || more) throw new ToolError('part needs exactly one of find, show or take, as text.')
  const all = shown(c), text = (args[what] as string).trim()
  if (what === 'find') return find(c, all, text.slice(0, 200))
  // Only ids from the library. Nothing the AI writes here ever becomes a path.
  const p = all.find((x) => x.id === text)
  if (!p) throw new ToolError(`There is no part "${text.replace(/[^\w ./-]/g, '').slice(0, 40)}". There are: ${all.map((x) => x.id).join(', ')}.`)
  return what === 'show' ? show(c, all, p) : take(c, all, p)
}

const SMALL = new Set(['the', 'and', 'with', 'for', 'that', 'this', 'from', 'some', 'can', 'who', 'you', 'player', 'something'])
function find(c: BuildContext, all: Part[], text: string): string {
  // The beginnings of the words, so that carry finds carried.
  const words = [...new Set((text.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((w) => !SMALL.has(w)).map((w) => w.replace(/(?:ing|es|s)$/, '')).filter((w) => w.length > 2).map((w) => w.slice(0, Math.max(4, w.length - 2))))], said = new Set(wantedIn(text, all))
  const score = (p: Part) => (said.has(p) ? 5 : 0) + words.filter((w) => [p.id, p.name, p.what, ...p.gives, ...p.moments.map((x) => x.label), ...p.words].join(' ').toLowerCase().includes(w)).length
  const hits = all.map((p) => ({ p, n: score(p) })).filter((x) => !words.length || x.n > 0).sort((a, b) => b.n - a.n)
  if (!hits.length) return 'No part does this. Look for a call of the engine in your instructions, or build it in a new file.'
  const file = partsIn(c.ws.root)!, here = hereIn(c.ws.root, file, all), m = manifestIn(c) ?? c.ws.original
  let out = ''
  for (const { p } of hits) {
    const no = here.includes(p) ? 'It is in this game.' : p.how === 'engine' ? 'A call of the engine, see show.' : p.how === 'set' ? `Only a pattern to read, from ${gameName(p.from)}.` : judged(c, p, m, here) ?? 'Ready to take.'
    const line = `${out && '\n'}- ${partLine(p)} ${no}`
    if (out.length + line.length > ONE_LIST) break
    out += line
  }
  return out
}

function show(c: BuildContext, all: Part[], p: Part): string {
  const file = partsIn(c.ws.root)!, inside = hereIn(c.ws.root, file, all).includes(p), json = (x: unknown) => JSON.stringify(x)
  const label = [`${p.id}: ${p.name}. ${p.what}`,
    ...(p.needs.length ? [`Needs: ${p.needs.join(', ')}.`] : []), ...(p.gives.length ? [`Gives: ${p.gives.join(', ')}.`] : []),
    ...(Object.keys(p.params).length ? [`Params: ${json(p.params)}`] : []), ...(p.moments.length ? [`Moments: ${p.moments.map((x) => `${x.key} (${x.label})`).join(', ')}`] : []),
    ...connect(p), ...(p.how === 'set' && !inside ? ['It works only together with the rest of its game, so it cannot be copied with take. Use it as a pattern.'] : [])]
  const most = Math.min(ONE_SHOW, c.ws.readRoom ?? Infinity)
  let out = label.join('\n')
  if (inside) out += `\nIt is in this game: ${p.files.join(', ')}. Read it there with read_file.`
  else for (const f of p.files) {
    const text = fileOf(p, f)
    if (text === null) continue
    const head = `\n\n--- ${f} ---\n`, room = most - out.length - head.length - 80
    if (room < 200) { out += `\n\n[${f} did not fit, ${text.length} characters]`; continue }
    const end = text.length <= room ? text.length : Math.max(0, text.lastIndexOf('\n', room))
    out += `${head}${text.slice(0, end)}${end < text.length ? `\n[cut, ${text.length - end} more characters]` : ''}`
  }
  if (c.ws.readRoom !== undefined && out.length > c.ws.readRoom) throw new ToolError(`Not read. This part has ${out.length} characters, and this first build has the money to read ${c.ws.readRoom} more. A part can be taken without reading it.`)
  if (c.ws.readRoom !== undefined) c.ws.readRoom -= out.length
  return out
}

/** The lines that connect a part, and what usually goes wrong. */
const connect = (p: Part): string[] => [...(p.use.length ? ['Connect it with these lines:', ...p.use.map((u) => `- ${u.file}, ${u.where}:\n${u.add}`)] : []), ...(p.mistakes ? [`Careful: ${p.mistakes}`] : [])]

/** Copies a part into the game. Everything is looked at and made ready first, and only then written. */
async function take(c: BuildContext, all: Part[], p: Part): Promise<string> {
  const { ws } = c, no = (why: string) => new ToolError(`Not taken, and nothing has changed. ${why}`)
  const file = partsIn(ws.root)!, here = hereIn(ws.root, file, all)
  if (here.includes(p)) throw no(`“${p.name}” is in this game already: ${p.files.join(', ')}.`)
  if (p.how === 'engine') throw no('This is a call of the engine, so there is nothing to copy. show says how it is used.')
  if (p.how === 'set') throw no(`“${p.name}” works only together with the rest of ${gameName(p.from)}. Read it with show and use it as a pattern.`)
  const now = readManifest(ws.root)
  if ('error' in now) throw no(`Repair manifest.json first. ${now.error}`)
  const m = now.manifest, wrong = judged(c, p, m, here)
  if (wrong) throw no(wrong)

  // The files. Every check is about the name in the label, which is a plain file name.
  const files = listFiles(ws.root), had = new Set(files.map((f) => f.path.toLowerCase()))
  const code = p.files.map((name) => {
    const text = fileOf(p, name)
    if (text === null) throw no(`${name} of this part is missing on our side. Build it yourself.`)
    if (had.has(name.toLowerCase())) throw no(`This game has a file called ${name} already. Rename yours first, or keep it and leave the part.`)
    const locked = ws.guard?.({ file: name })
    if (locked) throw no(locked)
    return { name, text, full: safePath(ws.root, name).full }
  })
  for (const x of code) {
    const bad = await scanCode(x.text, x.name)
    if (bad.length) throw no(`${x.name} of this part breaks a rule for games: ${bad[0]!.message}`)
  }

  // What it brings into the manifest. A number the game has already stays as it is.
  const kept = Object.keys(p.params).filter((k) => k in m.params), clash = kept.find((k) => typeof m.params[k] !== typeof p.params[k])
  if (clash) throw no(`This game has something else called ${clash} in params. Rename yours first.`)
  const moments = p.moments.filter((x) => !m.moments.some((y) => y.key === x.key))
  if (m.moments.length + moments.length > MOST_MOMENTS) throw no(`This game has ${m.moments.length} moments, ${MOST_MOMENTS} are possible, and this part brings ${moments.length}. Take one out first that no rule uses.`)
  const dials = p.dials.filter((x) => !m.dials.some((y) => y.key === x.key)).slice(0, MOST_DIALS - m.dials.length)
  // Taking it a second time, after its files were deleted, does not raise the limits again.
  const more = file.parts.some((x) => x.id === p.id) ? { second: 0, run: 0 } : p.points
  const { scoring } = m, limits = more.second || more.run ? { ...scoring, maxPerSecond: scoring.maxPerSecond + more.second, maxPerRun: scoring.maxPerRun + more.run, ...(scoring.together !== undefined && { together: scoring.together + more.second }) } : scoring
  let manifest: string
  try {
    manifest = checkManifest(ws, manifestText({ ...m, scoring: limits, params: { ...p.params, ...m.params }, dials: [...m.dials, ...dials], moments: [...m.moments, ...moments] }))
  } catch (e) { throw e instanceof ToolError ? no(e.message.replace('manifest.json was not saved. ', '')) : e }
  const listed = written({ ...file, parts: [...file.parts.filter((x) => x.id !== p.id), { id: p.id, v: p.v, files: p.files }] })

  if (files.length + code.length > LIMITS.files) throw no(`A game may have at most ${LIMITS.files} files. This one has ${files.length}, and the part brings ${code.length}.`)
  const others = files.filter((f) => SOURCE_EXT.includes(path.posix.extname(f.path)) && f.path !== 'manifest.json' && f.path !== PARTS_FILE).reduce((s, f) => s + f.bytes, 0)
  const bytes = [manifest, listed, ...code.map((x) => x.text)].reduce((s, t) => s + Buffer.byteLength(t), others)
  if (bytes > LIMITS.sourceBytes) throw no(`All code together may be at most ${LIMITS.sourceBytes / 1024} KB, and this would make it ${Math.ceil(bytes / 1024)} KB.`)

  const old = ['manifest.json', PARTS_FILE].map((f) => ({ at: path.join(ws.root, f), was: readFileSync(path.join(ws.root, f)) })), made: string[] = []
  try {
    // wx: never over a file that is there.
    for (const x of code) { writeFileSync(x.full, x.text, { flag: 'wx' }); made.push(x.full) }
    writeFileSync(old[0]!.at, manifest)
    writeFileSync(old[1]!.at, listed)
  } catch (e) {
    for (const f of made) rmSync(f, { force: true })
    for (const o of old) writeFileSync(o.at, o.was)
    throw no(`The files could not be written: ${(e as NodeJS.ErrnoException).code ?? 'unknown'}.`)
  }

  const added = [...Object.keys(p.params).filter((k) => !kept.includes(k)).map((k) => `param ${k}`), ...dials.map((d) => `dial ${d.key}`), ...moments.map((x) => `moment ${x.key}`)]
  const out = [`Taken: ${p.id}. New in this game: ${p.files.join(', ')}.${added.length ? ` Added to manifest.json: ${added.join(', ')}.` : ''}${kept.length ? ` ${kept.join(', ')} was there and stays as it was.` : ''}`, ...connect(p)]
  if (!p.touch) out.push('It was only tried with keys and mouse.')
  if (p.prove) out.push(`It does nothing until it is connected. It works when the moment ${p.prove} rings in a playtest, so let bot(ctx) play its way there.`)
  return out.join('\n')
}
/** The same numbers as in manifestSchema. */
const MOST_MOMENTS = 24, MOST_DIALS = 16
