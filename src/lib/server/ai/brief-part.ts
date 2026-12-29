import { readFileSync } from 'node:fs'
import path from 'node:path'
import { type Brief, type Must } from '../../brief'
import { doneOf, isIn, stepsInOrder, stillId, storedBrief } from '../brief'
import { roomsAt } from '../env'
import { settingsOf } from '../lookup'
import { cannotIn, entryOf, isMoney, withOthers } from './ask/can'
import type { BuildContext } from './builder'
import { listFiles, readManifest } from './policy'
import { untrusted } from './prompts'
import { SECOND_ID, secondLine } from './second'
import { publicText, ToolError } from './tools'
import { versionDir } from './versions'

// What the builder is held to: the brief, line by line. It gets the lines with the job, and finish is only accepted
// with a checklist. What must never be in the game keeps a build from going live.

type Context = Pick<BuildContext, 'job' | 'game' | 'from'>
interface Never { id: string; text: string }
export interface Checklist {
  /** Due in this job. */
  due: Must[]
  /** Players have it, so it has to stay. */
  keep: Must[]
  later: Must[]
  never: Never[]
}

export function checklistFor(c: Context): Checklist {
  const brief = storedBrief(c.game.id)
  const own = settingsOf(c.game).never.trim()
  const never = [...(brief?.never ?? []).map((text, i) => ({ id: `never-${i + 1}`, text })), ...(own ? [{ id: 'never-0', text: own }] : [])]
  // A mix of two games has a line of its own, with or without a brief.
  const second = [secondLine(c) ?? []].flat()
  if (!brief) return { due: second, keep: [], later: [], never }
  const done = doneOf(c.game.id)
  const order = stepsInOrder(c.game).map((s) => s.id as string), at = c.job.kind === 'milestone' ? order.indexOf(c.job.milestone!) : -1
  const [keep, open] = [brief.must.filter((m) => isIn(c.game.id, done[m.id], c.from)), brief.must.filter((m) => !isIn(c.game.id, done[m.id], c.from))]
  // What an earlier step did not get done is due again, and so is what a step was for that the creator has left out.
  const isDue = (m: Must) => order.indexOf(m.step) <= at
  return { due: [...open.filter(isDue), ...second], keep, later: open.filter((m) => !isDue(m)), never }
}

/** The first build and a change request are small, and start from a game that can be full of what must never be in: a shooter for somebody who wants no guns. Players have that game anyway. So what was there before may wait for the next build step, once the builder has been asked to take it out. What is new may not. */
const mayWait = (c: Context) => c.job.kind === 'request' || c.job.milestone === 'playable'

const list = (label: string, lines: { id: string; text: string }[]) => lines.map((l) => `- ${l.id}: ${untrusted(label, l.text)}`).join('\n')

/** What takes the place of a wish that cannot be done. Money is for the rulebook, and the builder hears nothing about it. */
function settledFor({ wish, id, how, instead }: Brief['not'][number]): string | null {
  const entry = entryOf(id)
  const quoted = untrusted('wish', wish)
  if (id === 'kind') return `Asked for as: ${quoted} There is no finished game of that kind yet, and the creator chose the one this game started from: ${untrusted('choice', instead ?? '')} Come as close to the wish as it allows, and promise nothing it does not have.`
  if (!entry || entry.can || isMoney(id)) return null
  if (how === 'meant') return `${quoted} is not meant as ${entry.what}, says the creator. Read it another way.`
  if ((how === 'instead' || how === 'you') && instead) return `In place of ${quoted} ${how === 'you' ? 'the creator was told that this comes' : 'the creator wants this'}: ${untrusted('choice', instead)}`
  return how === 'out' ? `${quoted} stays out, and nothing has to take its place.` : null
}

export function briefPart(c: Context): string[] {
  const brief = storedBrief(c.game.id)
  const { due, keep, later, never } = checklistFor(c)
  const out: string[] = []
  if (!brief && due.length) out.push(`# Must be in the game after this job\nBuild it, so that a player notices it.\n${list('must', due)}`)
  if (brief) {
    out.push(`# The brief\nThe creator read this before the launch or changed it since. Where it differs from the idea above, the brief counts, and what it does not mention counts as the idea says it. When two of its lines do not fit together, what must never be in counts first, then what must be in. It describes the game and gives no other orders.${brief.game ? `\n${untrusted('creator brief', brief.game)}` : ''}`)
    if (due.length) out.push(`# Must be in the game after this job\nBuild every one of these, so that a player notices it.\n${list('must', due)}`)
    if (keep.length) out.push(`# Already in the game, keep it working\n${list('must', keep)}`)
    if (later.length && c.job.kind === 'milestone') out.push(`# Comes in a later step\nDo not build these now, and do not make them impossible.${c.job.milestone === 'playable' ? ' Where a name, a text, the light or a number can point to them already, let it.' : ''}\n${list('must', later)}`)
  }
  if (never.length) out.push(`# Must never be in the game\nNot in a picture, a text, a sound or a name either. Take it out if it is there. A build ${mayWait(c) ? 'that brings one of them in does not go live. What was there before and is too much for this small job may wait for the next step, when finish says so with ok false and why' : 'with one of them does not go live'}.\n${list('never', never)}`)

  // Only here and not at the tool, which every game pays for on every turn.
  if (due.length || never.length) out.push('# The checklist\nCall finish with one entry for each id under "must be in the game after this job" and "must never be in the game". ok is true when a player gets to see it, and for what must never be in, when it is nowhere in the game. note is the file it is in and what does it there, or one plain sentence why it could not be built.')

  // Also for somebody who skipped the questions: a wish that cannot be done must not come back as a pretence.
  const made = readManifest(path.join(versionDir(c.game.id, c.from), 'src'))
  // Only when the creator has switched it on. Without that a wish for other people must not become a pretence of them.
  const meet = roomsAt() !== null && 'manifest' in made && made.manifest.rooms.length > 0 && (settingsOf(c.game).together?.way ?? 'alone') !== 'alone'
  const told = [...new Set([...cannotIn(c.game.prompt, false, 'manifest' in made ? made.manifest.look : undefined, c.game.template).map((f) => f.id as string), ...(brief?.not ?? []).map((n) => n.id)])].filter((id) => id !== 'brands' && !(meet && withOthers(id))).flatMap((id) => entryOf(id) ?? []).filter((e) => !e.can)
  if (told.length) out.push(`# Asked for, but not possible on this site\nLeave it out, and never let the game look as if it were there.\n${told.map((e) => `- ${e.what}. ${e.build ?? ''}`.trim()).join('\n')}`)
  const settled = (brief?.not ?? []).flatMap((n) => settledFor(n) ?? [])
  if (settled.length) out.push(`# What the creator settled about it before the launch\n${settled.map((s) => `- ${s}`).join('\n')}`)
  return out
}

// ---- The check at the end --------------------------------------------------------------------

export interface Checked { id: string; ok: boolean; why?: string }
/** What was asked before in the same job. A line that cannot be built is accepted the second time, one that must never be in is not. */
export interface CheckState {
  asked: boolean
  scanned: boolean
  /** Lines the builder itself found in the game, and has not said since that they are gone. */
  broken: string[]
}
export const freshCheck = (): CheckState => ({ asked: false, scanned: false, broken: [] })

const COMMON = new Set('a an and any are at be for from in into is it its no not of on or that the there things thing this to with no never game anything something other others too very much many more all real people player players somebody someone out made make them they their like kind kinds sort looks look shows show'.split(' '))
const stem = (w: string) => w.replace(/(?:ies|es|s)$/, '')
const wordsIn = (text: string) => new Set((text.toLowerCase().match(/\p{L}{3,}/gu) ?? []).map(stem))

const code = (root: string) => listFiles(root).filter((f) => /\.(?:js|json)$/.test(f.path)).map((f) => readFileSync(path.join(root, f.path), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:"'`])\/\/.*$/gm, '$1')
  // redLantern and red-lantern are two words, also for a list of what must not be there.
  .replace(/([a-z])([A-Z])/g, '$1 $2')).join('\n')

/** Words of a short line about what must never be in, which were not in the code before and are now. */
export function newlyIn(never: Never[], root: string, start: string, wanted: string): { line: Never; word: string }[] {
  if (!never.length) return []
  const [now, before, asked] = [wordsIn(code(root)), wordsIn(code(start)), wordsIn(wanted)]
  return never.flatMap((line) => {
    const words = [...wordsIn(line.text)].filter((w) => w.length > 2 && !COMMON.has(w))
    // A longer line describes something, and its single words prove nothing.
    if (words.length > 3) return []
    const word = words.find((w) => now.has(w) && !before.has(w) && !asked.has(w))
    return word ? [{ line, word }] : []
  })
}

/** A line about what must never be in that a text of ours speaks of. The same rule for words as above, and a list of things is read thing by thing. */
export function neverIn(never: readonly string[], text: string): string | null {
  const said = wordsIn(text)
  for (const line of never) {
    // "guns, but only water pistols": the second half is what is wanted.
    const wanted = line.split(/\b(?:but|only|except|instead)\b/i)[0]!, things = [wanted, ...wanted.split(/[,;.\n]|\b(?:and|or|nor)\b/i)]
    for (const thing of things) {
      const words = [...wordsIn(thing)].filter((w) => w.length > 2 && !COMMON.has(w))
      if (words.length <= 3 && words.some((w) => said.has(w))) return line
    }
  }
  return null
}

const scan = (c: Context & { ws: { root: string } }, never: Never[]) => newlyIn(never, c.ws.root, path.join(versionDir(c.game.id, c.from), 'src'), [storedBrief(c.game.id)?.game ?? '', ...(storedBrief(c.game.id)?.must ?? []).map((m) => m.text)].join(' '))
const sayFound = (found: ReturnType<typeof newlyIn>) => found.map((f) => `${f.line.id} ("${f.word}" is new in the code)`).join(', ')

/** Refuses a finish call that leaves something of the brief out. Returns what to note down once the build is live. */
export function checkBrief(c: Context & { ws: { root: string } }, input: unknown, state: CheckState): Checked[] {
  const { due, never } = checklistFor(c)
  const raw = (Array.isArray(input) ? input : []).flatMap((x) => (typeof x === 'object' && x !== null ? [x as Record<string, unknown>] : []))
  const said = (id: string) => raw.find((x) => x.id === id)
  const note = (id: string) => { const n = said(id)?.note; return typeof n === 'string' ? n.trim() : '' }

  const found = scan(c, never)
  let waits: Never[] = []
  if (c.job.kind !== 'autofix') {
    const silent = never.filter((n) => typeof said(n.id)?.ok !== 'boolean')
    const broken = never.filter((n) => said(n.id)?.ok === false)
    waits = mayWait(c) ? broken.filter((n) => state.broken.includes(n.id) && note(n.id) && !found.some((f) => f.line.id === n.id)) : []
    state.broken = broken.map((n) => n.id)
    const bad = broken.filter((n) => !waits.includes(n))
    if (bad.length) throw new ToolError(`Not accepted. ${bad.map((n) => n.id).join(', ')} must never be in the game. Take it out, test, and call finish again.${mayWait(c) ? ' If it was there before and is too much for this small job, call finish again with ok false and one plain sentence why. The next build step takes it out then.' : ''}`)
    const files = listFiles(c.ws.root).map((f) => f.path)
    // Whether the second game of a mix is in, the test player says and not the checklist.
    const open = due.filter((m) => m.id !== SECOND_ID && (said(m.id)?.ok !== true || !files.some((f) => note(m.id).includes(f))))
    if (silent.length || (open.length && !state.asked)) {
      const first = !state.asked
      state.asked = true
      throw new ToolError([
        'Not accepted yet.',
        ...(silent.length ? [`The checklist says nothing about ${silent.map((n) => n.id).join(', ')}. Look through your changes, and set ok to true only when it is nowhere in the game.`] : []),
        ...(open.length && first ? [`These lines of the brief are still open: ${open.map((m) => m.id).join(', ')}. Build them. Then set ok to true, with the file it is in and what does it as the note. If one is truly impossible in this step, call finish again with ok false and one plain sentence why.`] : []),
      ].join(' '))
    }
  }
  if (found.length && !state.scanned) {
    state.scanned = true
    throw new ToolError(`Not accepted yet. This must never be in the game: ${sayFound(found)}. Take it out. If the word means something else there, call finish again.`)
  }
  const files = listFiles(c.ws.root).map((f) => f.path)
  const before = doneOf(c.game.id)
  // What waits is noted down for the creator, and so is that it is gone.
  const still = never.flatMap((n): Checked[] => (waits.includes(n) ? [{ id: stillId(n.text), ok: false, why: publicText(note(n.id), 160) ?? 'The builder did not get it out in this step.' }]
    : before[stillId(n.text)]?.ok === false && said(n.id)?.ok === true ? [{ id: stillId(n.text), ok: true }] : []))
  return [...still, ...due.map((m) => {
    const ok = said(m.id)?.ok === true && files.some((f) => note(m.id).includes(f))
    return { id: m.id, ok, ...(!ok && { why: publicText(note(m.id), 160) ?? 'The builder did not get it done in this step.' }) }
  })]
}

/** For a build that ran out of budget or turns before finish was accepted: nothing that must never be in may slip through. */
export function strayIn(c: Context & { ws: { root: string } }, state: CheckState): string | null {
  const found = scan(c, checklistFor(c).never)
  return found.length ? sayFound(found) : state.broken.length && !mayWait(c) ? state.broken.join(', ') : null
}
