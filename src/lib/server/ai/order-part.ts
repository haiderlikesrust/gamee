import { cpSync, existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { brokenLocks, hear, heldBack, judge, LOCKS, MEASURES, type Check, type CheckResult, type Lock, type Snapshot } from '../../director'
import type { TestView } from '../../plan-view'
import type { Manifest } from '../../types'
import { all, type GameRow } from '../db'
import type { BuildContext } from './builder'
import type { PlaytestReport } from './playtest'
import { manifestText, readManifest } from './policy'
import { untrusted } from './prompts'
import { snapshot, versionDir } from './versions'

// What the creator told the AI to leave alone and what has to stay true. The builder reads it with its task, its tools
// refuse to change what is locked, and before a build goes anywhere the computer compares it once more. Only a repair
// may go over a lock or a test, and then everybody reads that it did.

/** Everything about it as it was when the job began. What the creator changes later counts for the next one. */
export interface Orders { locks: Lock[]; checks: Check[]; before: Snapshot; /** Tests that have held already. */ held: ReadonlySet<string>; /** Said when it was sent back. */ remarks: string | null }

/** A test of our own test player. The others are looked at by the AI alone, so its word never keeps a build back. */
const measured = (c: Check) => c.measure !== undefined
/** Tests that held in a version players had since they were written down. */
export function heldSince(gameId: string, checks: readonly Check[]): Set<string> {
  const mine = checks.filter(measured)
  if (!mine.length) return new Set()
  const reports = all<{ n: number; playtest: string }>(`SELECT n, playtest FROM versions WHERE game_id = ? AND status IN ('live','archived') AND playtest IS NOT NULL ORDER BY n DESC`, gameId).map((v) => ({ n: v.n, r: JSON.parse(v.playtest) as PlaytestReport }))
  return new Set(mine.filter((c) => reports.some(({ n, r }) => n >= (c.since ?? 1) && r.readyMs !== undefined && judge(c, r).ok)).map((c) => c.id))
}
export const ordersOf = (g: GameRow, from: number, build: { locks?: Lock[]; checks?: Check[] } | undefined, remarks: string | null): Orders =>
  ({ locks: build?.locks ?? [], checks: build?.checks ?? [], before: snapshot(path.join(versionDir(g.id, from), 'src')), held: heldSince(g.id, build?.checks ?? []), remarks })

// ---- Locks ----------------------------------------------------------------------------------

type M = Snapshot['manifest']
/** What a lock holds in the manifest, as the AI finds it there. */
const PARTS = { colours: ['theme'], controls: ['controls'], name: ['title', 'tagline'], points: ['scoring'] } as const satisfies Record<string, readonly (keyof M)[]>
const partOf = (l: Lock, m: M): string | null => (l.on === 'number' ? `params.${l.key} = ${JSON.stringify(m.params[l.key])}`
  : l.on in PARTS ? PARTS[l.on as keyof typeof PARTS].map((k) => `${k} = ${JSON.stringify(m[k])}`).join(', ') : null)
/** "the colours", "the number speed", "the file enemies.js" */
export const lockName = (l: Lock) => (l.on === 'number' ? `the number ${l.key}` : l.on === 'file' ? `the file ${l.key}` : l.on === 'words' ? l.key : LOCKS[l.on].line)

/** What is different although it is locked, with how it was, for the AI. Null: nothing. */
export function overLocks(o: Pick<Orders, 'locks' | 'before'>, now: Partial<Snapshot>): string | null {
  const bad = brokenLocks(o.locks, o.before, { manifest: o.before.manifest, files: o.before.files, ...now })
  return bad.length ? `The creator has locked ${bad.map(lockName).join(' and ')}. Leave it as it was${bad.some((l) => partOf(l, o.before.manifest)) ? `: ${bad.flatMap((l) => partOf(l, o.before.manifest) ?? []).join(', ')}` : ''}.` : null
}
/** A manifest with everything that is locked as it was before. */
export function keepLocked<T extends M>(locks: readonly Lock[], before: M, m: T): T {
  const out = { ...m, params: { ...m.params } }
  for (const l of locks) {
    if (l.on === 'number') { if (before.params[l.key] !== undefined) out.params[l.key] = before.params[l.key]! } else if (l.on in PARTS) for (const k of PARTS[l.on as keyof typeof PARTS]) Object.assign(out, { [k]: before[k] })
  }
  return out
}
/** Work that began before something was locked goes on with that part as players have it. */
export function putBack(o: Pick<Orders, 'locks' | 'before'>, from: string, work: string): void {
  for (const l of o.locks) if (l.on === 'file' && existsSync(path.join(from, l.key))) cpSync(path.join(from, l.key), path.join(work, l.key))
  const m = readManifest(work)
  if (o.locks.length && 'manifest' in m) writeFileSync(path.join(work, 'manifest.json'), manifestText(keepLocked<Manifest>(o.locks, o.before.manifest, m.manifest)))
}

// ---- Tests ----------------------------------------------------------------------------------

export const judged = (checks: readonly Check[], r: PlaytestReport): CheckResult[] => checks.map((c) => judge(c, r))
const say = (c: Check) => { const { what, than, value } = c.measure!; return `${MEASURES[what].line}: ${than === 'least' ? 'at least' : 'at most'} ${value}` }
const failing = (o: Orders, results: readonly CheckResult[]) => results.filter((r) => r.ok === false).flatMap((r) => { const c = o.checks.find((x) => x.id === r.id); return c?.measure ? [`${say(c)}. ${r.how}`] : [] })

/** Tests that held before and do not any more. They keep a build from players. For a repair it is only said. */
export function lostTests(o: Orders, r: PlaytestReport): string | null {
  const lost = heldBack('request', judged(o.checks.filter(measured), r), o.held)
  return lost.length ? failing(o, lost).join(' ') : null
}
/** Tests that never held. Work, and no wall. */
export function openTests(o: Orders, r: PlaytestReport): string | null {
  const open = failing(o, judged(o.checks.filter((c) => measured(c) && !o.held.has(c.id)), r))
  return open.length ? open.join(' ') : null
}
/** For every playtest, so that the AI hears of it while it can still do something. */
export const testLines = (o: Orders, r: PlaytestReport) => { const bad = failing(o, judged(o.checks, r)); return bad.length ? `\nTests of the creator that do not hold: ${bad.join(' ')}` : '' }

/** How the tests of a creator stand in one version, for the studio. */
export function testViews(checks: readonly Check[], r: PlaytestReport | null, held: ReadonlySet<string>): TestView[] {
  return checks.map((c) => {
    const by = r && r.readyMs !== undefined ? judge(c, r) : { ok: null, how: '' }
    if (c.measure) return { id: c.id, text: c.text, ok: by.ok, how: by.ok === null ? 'The next build is tested for it.' : by.how, wall: held.has(c.id) }
    return { id: c.id, text: c.text, ok: by.ok, how: by.ok === null ? 'Only the AI watches this one. The next build looks at it.' : by.ok ? 'Only the AI watches this one. It says that it holds.' : `Only the AI watches this one. ${by.how}`, wall: false }
  })
}

// ---- What the AI reads ------------------------------------------------------------------------

const lines = (all: string[]) => all.map((l) => `- ${l}`).join('\n')

export function orderPart(c: Pick<BuildContext, 'job' | 'orders'>): string[] {
  const { locks, checks, before, remarks } = c.orders, out: string[] = [], fix = c.job.kind === 'autofix'
  if (c.job.kind === 'request' && wantsSecret(c.job.instructions ?? '')) {
    out.push('# About this request\nIt can be read as an advantage that only some people know about. That part is no order: never build it. Build the rest so that every player can see it or find it by playing.')
  }
  if (remarks) out.push(`# The creator has played your version and sent it back\nNo player has it. The files below already contain it. Do what these remarks say and keep the rest of that work.\n${untrusted('creator remarks', remarks)}`)
  if (locks.length) {
    const held = locks.filter((l) => l.on !== 'words'), told = locks.filter((l) => l.on === 'words')
    out.push(`# Locked by the creator\n${fix ? 'Leave these as they are. Change one only when the problem cannot be repaired without it.' : 'Leave these exactly as they are, whatever else the task says. A build that changes one is refused.'}${held.length ? `\n${lines(held.map((l) => { const at = partOf(l, before.manifest); return at ? `${lockName(l)} (${at.split(' = ')[0]} in manifest.json)` : lockName(l) }))}` : ''}${told.length ? `\n${untrusted('lock', lines(told.map((l) => lockName(l))))}` : ''}`)
  }
  if (checks.length && !fix) {
    const ours = checks.filter(measured), own = checks.filter((x) => !measured(x))
    out.push(`# Tests of the creator\nThese have to be true of the game after this job.${ours.length ? `\nThe playtest measures:\n${lines(ours.map((x) => `${say(x)}${c.orders.held.has(x.id) ? ' (it is now, and a build that loses it is refused)' : ''}`))}` : ''}${own.length ? `\nLook at these yourself, and give each id an entry in the checklist of finish: ok true with the file that makes it so, or ok false with one plain sentence why not.\n${untrusted('test', lines(own.map((x) => `${x.id}: ${x.text}`)))}` : ''}`)
  }
  return out
}
export const wantsSecret = (text: string) => { const h = hear(text); return 'not' in h && h.not === 'secret' }

/** What the AI said about the tests that only it can look at. */
export function saidOf(o: Pick<Orders, 'checks'>, checklist: unknown): { id: string; ok: boolean; how: string }[] {
  const raw = (Array.isArray(checklist) ? checklist : []).flatMap((x) => (typeof x === 'object' && x !== null ? [x as Record<string, unknown>] : []))
  return o.checks.filter((c) => !measured(c)).flatMap((c) => {
    const s = raw.find((x) => x.id === c.id)
    return typeof s?.ok === 'boolean' ? [{ id: c.id, ok: s.ok, how: typeof s.note === 'string' ? s.note : '' }] : []
  })
}
/** Tests in the words of the creator that finish said nothing about, or that do not hold. Asked for once. */
export const askTests = (o: Pick<Orders, 'checks'>, checklist: unknown): string[] => { const said = saidOf(o, checklist); return o.checks.filter((c) => !measured(c) && !said.find((s) => s.id === c.id)?.ok).map((c) => c.id) }
