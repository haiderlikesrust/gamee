import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { manifestSchema, type Manifest } from '../../types'
import { placeProblem } from './flavor'
import { guidePage } from './guides'
import { coinProblem, pretence, textProblem } from '../wording'
import type { ToolDef } from './openrouter'
import { fixedInManifest, LIMITS, listFiles, manifestText, scanCode, SOURCE_EXT } from './policy'

// What the builder model can do: read and write files inside one folder, ask
// for a texture, play the game, and say it is done. No shell, no network, no
// access to the database, prices, tiers or rewards.

/** A mistake the model can fix. Its message is sent back as the tool result. */
export class ToolError extends Error { override name = 'ToolError' }

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i

/** Turns a path from the model into a safe path inside root, or throws. */
export function safePath(root: string, input: unknown): { rel: string; full: string } {
  if (typeof input !== 'string' || !input.trim()) throw new ToolError('path must be a file name such as "main.js" or "levels/one.js".')
  const rel = input.trim().replaceAll('\\', '/').replace(/^(\.\/)+/, '')
  const parts = rel.split('/')
  const fine = rel.length <= 120 && parts.length <= 5 && parts.every((p) => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(p) && !p.endsWith('.') && !p.includes('..') && !RESERVED.test(p))
  if (!fine) throw new ToolError(`"${String(input).slice(0, 80)}" is not allowed. Use a simple path inside the game folder.`)
  const base = path.resolve(root)
  const full = path.resolve(base, rel)
  if (!full.startsWith(base + path.sep)) throw new ToolError('That path is outside the game folder.')
  // A link inside the folder could still point out of it.
  let dir = base
  for (const p of parts) {
    dir = path.join(dir, p)
    if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new ToolError('Links are not allowed.')
  }
  return { rel, full }
}

const isSource = (p: string) => SOURCE_EXT.includes(path.posix.extname(p))
const str = (description: string) => ({ type: 'string', description })
const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolDef =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } } })

const PROGRESS = str('One short sentence for players about what this change adds, in the past tense and without technical words. Example: "Built the frozen harbour level".')

export const TOOLS: ToolDef[] = [
  tool('list_files', 'List every file of the game with its size.', {}, []),
  tool('read_file', 'Read a text file. Use from and to (line numbers, starting at 1) for part of a long file.', { path: str('File path'), from: { type: 'integer' }, to: { type: 'integer' } }, ['path']),
  tool('write_file', 'Create or replace a whole .js or .json file.', { path: str('File path'), content: str('The complete new content'), progress: PROGRESS }, ['path', 'content']),
  tool('edit_file', 'Replace one piece of a file. old must appear exactly once, character for character, so include enough of the lines around it.', { path: str('File path'), old: str('Exact text to replace'), new: str('Text to put in its place'), progress: PROGRESS }, ['path', 'old', 'new']),
  tool('delete_file', 'Delete a file that is no longer used.', { path: str('File path') }, ['path']),
  tool('search', 'Find text in all code files. Returns matching lines with file and line number.', { text: str('Plain text to look for, not a pattern') }, ['text']),
  tool('read_guide', 'Read a page about the engine that you were not given. The names are in your instructions.', { name: str('Name of the page, for example "physics"') }, ['name']),
  tool('generate_texture', 'Create an image with AI and save it as a 512x512 webp in assets/. Load it with ctx.texture("assets/<name>.webp"). Costs budget, at most 6 per job. The engine already draws concrete, grass, sand, rock, metal and wood, so ask only for what those cannot show.', { name: str('File name without extension, for example "rune-stone"'), prompt: str('What the image shows. Say "seamless tileable texture" for surfaces.') }, ['name', 'prompt']),
  tool('playtest', 'Bundle the game and play it in a real browser for about 20 seconds. Returns errors, frame rate and a screenshot. Look at the screenshot critically.', {}, []),
  tool('finish', 'Say the work is complete. Only accepted when the current files pass a playtest.', {
    notes: str('Patch notes for players: 1 to 4 short plain sentences on what is new. No code, file names or technical words.'),
    fixed_bugs: { type: 'array', items: { type: 'string' }, description: 'For bug fix jobs: ids of the reports you actually fixed.' },
    checklist: {
      type: 'array', description: 'When the task has a checklist.',
      items: { type: 'object', properties: { id: { type: 'string' }, ok: { type: 'boolean' }, note: { type: 'string' } }, required: ['id', 'ok', 'note'], additionalProperties: false },
    },
  }, ['notes']),
]

export interface Workspace {
  root: string
  /** The manifest the job started with. */
  original: Manifest
  /** Fix jobs may not make higher scores acceptable. */
  lockScoring: boolean
  /** The first build turns a working template into this game. Writing its files again would eat the whole starter budget. */
  editOnly: boolean
  /** Says what is locked by the creator and would be different, see order-part.ts. A repair has none. */
  guard?: (now: { manifest?: Manifest; file?: string }) => string | null
  /** Characters a first build may still read. A real one read 100,000 at once, and then there was no money left to change anything. */
  readRoom?: number
}

/** Everything in a manifest that stands on a page of this site, next to a wallet button. It keeps to the same words as what a creator writes there. What stood there before is not the fault of this build. */
function manifestWords(m: Manifest, before: Manifest): string | null {
  const lines = (x: Manifest) => [
    ['The tagline', x.tagline], ...x.controls.flatMap((c) => [['The keys of a control', c.keys], ['What a control does', c.action]]), ['The label of the score', x.scoring.label],
    ...x.dials.flatMap((d) => [['The label of a dial', d.label], ['The hint of a dial', d.hint]]), ...x.moments.map((e) => ['The label of a moment', e.label]),
  ] as [string, string][]
  const old = new Set([before.title, ...lines(before).map(([, text]) => text)])
  // The title is often the name of the coin, so it may say what such a name may.
  const wrong = old.has(m.title) ? null : coinProblem(m.title)
  if (wrong) return `The title “${m.title}” does not work. ${wrong}`
  for (const [what, text] of lines(m)) {
    const problem = text && !old.has(text) ? textProblem(text) : null
    if (problem) return `${what}, “${text}”, does not work. ${problem}`
  }
  return null
}

/** Checks a new manifest before it is saved. */
export function checkManifest(ws: Workspace, content: string): string {
  let raw: unknown
  try { raw = JSON.parse(content) } catch (e) { throw new ToolError(`manifest.json was not saved. It is not valid JSON: ${(e as Error).message}`) }
  // Left out, it would silently mean soft.
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && !('look' in raw)) raw = { ...raw, look: ws.original.look }
  const r = manifestSchema.safeParse(raw)
  if (!r.success) throw new ToolError(`manifest.json was not saved. ${r.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`).join('; ')}`)
  const m = r.data
  const fixed = fixedInManifest(ws.original, m)
  if (fixed) throw new ToolError(`manifest.json was not saved. ${fixed}`)
  if (ws.lockScoring && (m.scoring.maxPerSecond > ws.original.scoring.maxPerSecond || m.scoring.maxPerRun > ws.original.scoring.maxPerRun)) {
    throw new ToolError(`manifest.json was not saved. A bug fix may not raise the scoring limits (maxPerSecond ${ws.original.scoring.maxPerSecond}, maxPerRun ${ws.original.scoring.maxPerRun}).`)
  }
  const locked = ws.guard?.({ manifest: m })
  if (locked) throw new ToolError(`manifest.json was not saved. ${locked}`)
  const wrong = manifestWords(m, ws.original)
  if (wrong) throw new ToolError(`manifest.json was not saved. ${wrong}`)
  for (const p of m.packs) { const wrong = placeProblem(p); if (wrong) throw new ToolError(`manifest.json was not saved. packs, "${p.id}": ${wrong}`) }
  return manifestText(m)
}

function checkLimits(ws: Workspace, rel: string, bytes: number) {
  const others = listFiles(ws.root).filter((f) => f.path !== rel)
  if (others.length + 1 > LIMITS.files) throw new ToolError(`Not saved. A game may have at most ${LIMITS.files} files.`)
  const source = others.filter((f) => isSource(f.path)).reduce((s, f) => s + f.bytes, 0)
  if (source + bytes > LIMITS.sourceBytes) throw new ToolError(`Not saved. All code together may be at most ${LIMITS.sourceBytes / 1024} KB, and this would make it ${Math.round((source + bytes) / 1024)} KB.`)
}

async function save(ws: Workspace, file: { rel: string; full: string }, content: string): Promise<string> {
  if (!isSource(file.rel)) throw new ToolError(`Only ${SOURCE_EXT.join(' and ')} files can be written.`)
  const locked = ws.guard?.({ file: file.rel })
  if (locked) throw new ToolError(`Not saved. ${locked}`)
  const text = file.rel === 'manifest.json' ? checkManifest(ws, content) : content
  checkLimits(ws, file.rel, Buffer.byteLength(text))
  if (file.rel.endsWith('.json')) { try { JSON.parse(text) } catch (e) { throw new ToolError(`Not saved. ${file.rel} is not valid JSON: ${(e as Error).message}`) } }
  mkdirSync(path.dirname(file.full), { recursive: true })
  writeFileSync(file.full, text)
  if (!file.rel.endsWith('.js')) return `Saved ${file.rel}.`
  const problems = await scanCode(text, file.rel)
  return problems.length ? `Saved ${file.rel}, but it cannot be published until this is fixed:\n${problems.map((p) => `- ${p.line ? `line ${p.line}: ` : ''}${p.message}`).join('\n')}` : `Saved ${file.rel}.`
}

/** Runs one of the file tools. generate_texture, playtest and finish belong to the builder. */
export async function fileTool(ws: Workspace, name: string, args: Record<string, unknown>): Promise<string> {
  const text = (key: string) => {
    const v = args[key]
    if (typeof v !== 'string') throw new ToolError(`${name} needs "${key}" as text.`)
    return v
  }
  switch (name) {
    case 'list_files':
      return listFiles(ws.root).map((f) => `${f.path} (${f.bytes} bytes)`).join('\n')
    case 'read_file': {
      const f = safePath(ws.root, args.path)
      if (!existsSync(f.full)) throw new ToolError(`${f.rel} does not exist.`)
      if (!isSource(f.rel)) throw new ToolError(`${f.rel} is not a text file.`)
      const lines = readFileSync(f.full, 'utf8').split('\n')
      const from = typeof args.from === 'number' ? Math.max(1, Math.floor(args.from)) : 1
      const to = typeof args.to === 'number' ? Math.floor(args.to) : lines.length
      const part = lines.slice(from - 1, to).join('\n')
      if (ws.readRoom !== undefined && part.length > ws.readRoom) throw new ToolError(`Not read. These are ${part.length} characters, and this first build has the money to read ${ws.readRoom} more. Find the lines you need with search and read only those with from and to, or work with the files the task shows.`)
      if (ws.readRoom !== undefined) ws.readRoom -= part.length
      return part.length > 60_000 ? `${part.slice(0, 60_000)}\n[cut at 60000 characters. The file has ${lines.length} lines. Ask for the rest with from and to.]` : part || '[empty]'
    }
    case 'write_file': {
      const f = safePath(ws.root, args.path)
      if (ws.editOnly && f.rel.endsWith('.js') && existsSync(f.full)) throw new ToolError(`Not saved. This first build changes the template in place. Use edit_file for the parts of ${f.rel} that must be different, or put new things in a new file.`)
      return save(ws, f, text('content'))
    }
    case 'edit_file': {
      const f = safePath(ws.root, args.path)
      if (!existsSync(f.full)) throw new ToolError(`${f.rel} does not exist. Use write_file to create it.`)
      if (!isSource(f.rel)) throw new ToolError(`${f.rel} is not a text file.`)
      const before = readFileSync(f.full, 'utf8')
      const old = text('old')
      if (!old) throw new ToolError('old must not be empty.')
      const count = before.split(old).length - 1
      if (count !== 1) throw new ToolError(count === 0 ? `Not changed. That text is not in ${f.rel}. Read the file again and copy it exactly.` : `Not changed. That text appears ${count} times in ${f.rel}. Include more of the lines around it.`)
      const at = before.indexOf(old)
      return save(ws, f, before.slice(0, at) + text('new') + before.slice(at + old.length))
    }
    case 'delete_file': {
      const f = safePath(ws.root, args.path)
      if (f.rel === 'main.js' || f.rel === 'manifest.json') throw new ToolError(`${f.rel} is required.`)
      if (!existsSync(f.full)) throw new ToolError(`${f.rel} does not exist.`)
      const locked = ws.guard?.({ file: f.rel })
      if (locked) throw new ToolError(`Not deleted. ${locked}`)
      rmSync(f.full)
      return `Deleted ${f.rel}.`
    }
    case 'search': {
      const needle = text('text').toLowerCase()
      if (needle.length < 2) throw new ToolError('Search for at least 2 characters.')
      const hits: string[] = []
      for (const f of listFiles(ws.root)) {
        if (!isSource(f.path)) continue
        readFileSync(path.join(ws.root, f.path), 'utf8').split('\n').forEach((line, i) => {
          if (hits.length < 80 && line.toLowerCase().includes(needle)) hits.push(`${f.path}:${i + 1}: ${line.trim().slice(0, 200)}`)
        })
      }
      return hits.length ? hits.join('\n') : 'No matches.'
    }
    case 'read_guide': {
      const page = guidePage(args.name, ws.original.look)
      if ('names' in page) throw new ToolError(`There is no page with that name. There are: ${page.names.join(', ')}.`)
      // A page costs the same as lines of the game, so a first build pays for both out of one room.
      if (ws.readRoom !== undefined && page.text.length > ws.readRoom) throw new ToolError(`Not read. This page has ${page.text.length} characters, and this first build has the money to read ${ws.readRoom} more. Use only calls you know from your instructions and the files the task shows.`)
      if (ws.readRoom !== undefined) ws.readRoom -= page.text.length
      return page.text
    }
    default:
      throw new ToolError(`There is no tool called "${name}".`)
  }
}

/** Stores a generated image as a small square webp. Returns the path the game code uses. */
export async function saveTexture(ws: Workspace, name: unknown, data: Buffer): Promise<string> {
  const f = texturePath(ws, name)
  const webp = await sharp(data, { limitInputPixels: 64e6 }).resize(512, 512, { fit: 'cover' }).webp({ quality: 82 }).toBuffer()
  const others = listFiles(ws.root).filter((x) => x.path !== f.rel)
  if (others.length + 1 > LIMITS.files) throw new ToolError(`A game may have at most ${LIMITS.files} files.`)
  if (others.filter((x) => !isSource(x.path)).reduce((s, x) => s + x.bytes, 0) + webp.length > LIMITS.assetBytes) throw new ToolError('Images may add up to at most 6 MB. Delete one first.')
  mkdirSync(path.dirname(f.full), { recursive: true })
  writeFileSync(f.full, webp)
  return f.rel
}

export function texturePath(ws: Workspace, name: unknown) {
  const clean = typeof name === 'string' ? name.trim().toLowerCase().replace(/\.(webp|png|jpe?g)$/, '') : ''
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(clean)) throw new ToolError('name must be lowercase letters, numbers and dashes.')
  return safePath(ws.root, `assets/${clean}.webp`)
}

// ---- Text shown to people -----------------------------------------------------

/** Model text that ends up on the site: one line, plain words, no code, no links. */
export function publicText(input: unknown, max: number): string | null {
  if (typeof input !== 'string') return null
  const text = input.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/[*_`#>]+/g, '').replace(/\s*[\u2013\u2014]\s*/g, ', ').replace(/\s+/g, ' ').trim()
  if (text.length < 4) return null
  // Anything that looks like code, an address or a wallet is not a sentence for players.
  if (/https?:|www\.|\b[\w-]+\.(com|io|xyz|gg|fun|net|org|app|me|js|json)\b|[{};<>=\\|]|=>|\(\)|\b[1-9A-HJ-NP-Za-km-z]{32,}\b/i.test(text)) return null
  // A creator can ask the AI to say something in our name.
  if (pretence(text)) return null
  return text.length <= max ? text : `${text.slice(0, max - 3).replace(/\s+\S*$/, '')}...`
}

