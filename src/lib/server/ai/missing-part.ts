import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DIRECT, isOwn, type Action } from '../../director'
import { wantedIn, type Part } from '../../parts'
import { USD, type TemplateId } from '../../types'
import { addEvent, get, kvGet, kvSet, run, type GameRow, type JobRow } from '../db'
import { withPlan } from '../direct'
import { env } from '../env'
import { storedBrief } from '../brief'
import { budget } from '../ledger'
import { gameById, liveManifest, settingsOf } from '../lookup'
import { textProblem } from '../wording'
import { cannotIn } from './ask/can'
import { NO_BLOCK } from './ask/parts'
import { neverIn } from './brief-part'
import type { BuildContext } from './builder'
import { heldOf, MOVE_KEY, moveHolds, neversOf, planOfGame } from './design'
import type { Guard } from './grow-guard'
import { failJob, isBuilt, MOVED, planOf, spentOn } from './jobs'
import { labels, partsIn, partsOn, partsReady } from './parts'
import { listFiles, mapStack, readManifest } from './policy'
import { untrusted } from './prompts'
import { withoutBuybacks } from './read/buyback'
import { provenIn, type Second } from './second'
import { jobDir, removeDir, versionDir } from './versions'
import { ringsAt } from './wiring'

// Something a creator asked for that no finished part does. Right after the first version it becomes a card of its own on
// the plan, before the large steps, and starts by itself. People wait for it, so everything here has an end: so much money,
// so many minutes, two tries. Whatever comes of it, the version that players have stays live, and the plan goes on.

/** Dollars in millionths, times in milliseconds. */
export const PART = {
  /** For one try, and what has to be there before one starts. */
  most: 1.5 * USD, least: DIRECT.least,
  /** What all of them may cost in one game without a word of its creator. */
  all: 3 * USD,
  /** What the model may take for one try. Tests do not count. */
  model: 8 * 60_000,
  /** Both tries with every test and every wait for a place, but not the wait for money. */
  end: 20 * 60_000,
  /** With less than this left there is no second try. */
  again: 2 * 60_000,
}
/** So many of them say how long one usually takes. */
const ENOUGH = 3, TIMES = 'parts.times'

interface Wanted { /** "a grappling hook" */ name: string; /** Its id in our own list. Without one its name was written by a model. */ ours?: string; /** What the plan says about it. */ say?: string; /** It is the special move of the plan, which the first version did not bring. */ move?: true }
interface Entry extends Wanted {
  /** The moment that shows that it works. */
  key: string
  text: string
  /** Every try has a card of its own, the newest last. */
  cards: string[]
  /** Cards from before its creator asked for another try. Their money still counts. */
  past?: string[]
  /** Tries that come by themselves after this one. */
  left: number
  /** Why the last try failed, for the next one. */
  why?: string
  /** The job whose files the next try goes on with. */
  files?: string
  /** What the model has taken of this job. */
  clock?: { job: string; ms: number }
  /** waits: only its creator can start it, because he has left it out or the money for all of them is used. */
  end?: 'in' | 'failed' | 'gone' | 'waits'
}
/** wait: they become cards one after the other. */
interface State { all: Entry[]; wait: Wanted[] }

const keyOf = (gameId: string) => `game.missing.${gameId}`
const read = (gameId: string) => kvGet<State>(keyOf(gameId))
/** Changes one of them, as it is saved now. */
function change(gameId: string, card: string, to: (e: Entry) => void) {
  const s = read(gameId), e = s?.all.find((x) => x.cards.includes(card))
  if (s && e) { to(e); kvSet(keyOf(gameId), s) }
}
/** The missing part that a card is about, or null. */
export const partOf = (gameId: string, card: string | null): Entry | null => (card && isOwn(card) ? read(gameId)?.all.find((e) => e.cards.includes(card)) ?? null : null)

const bare = (w: Wanted) => w.name.replace(/^(?:an?|the) /, '')
/** "the grappling hook", within a sentence. */
export const saidPart = (w: Wanted) => (w.ours ? w.name.replace(/^an? /, 'the ') : `“${w.name}”`)
const upper = (s: string) => s.replace(/^./, (c) => c.toUpperCase())
/** No number that nobody has measured. */
function howLong(): string {
  const took = (kvGet<number[]>(TIMES) ?? []).toSorted((a, b) => a - b)
  return took.length < ENOUGH ? 'this takes a few minutes' : `usually about ${Math.max(1, Math.round(took[Math.floor(took.length / 2)]! / 60_000))} minutes`
}
export const buildingLine = (e: Wanted) => `Building ${saidPart(e)}, ${howLong()}.`
/** For pages that show no word of anybody else. */
export const partInPublic = (e: Wanted) => (e.ours ? saidPart(e) : 'a part that was missing')

// ---- What is missing ------------------------------------------------------------------------------

const srcOf = (g: Pick<GameRow, 'id' | 'version_n'>) => path.join(versionDir(g.id, g.version_n!), 'src')
const stems = (text: string) => [...new Set((text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((w) => w.replace(/(?:ing|es|s)$/, '')))]
const saysAll = (text: string, words: string[]) => words.length > 0 && words.every((w) => new RegExp(`(?<!\\p{L})${w}`, 'iu').test(text))
/** More would keep the large steps away for too long. */
const MOST = 4

/**
 * What the creator asks for in his own words and no part does. An idea that only the plan had is not in it.
 * first: for the first version, which builds the special move of the plan itself. Only when it did not bring it, that becomes a part as well.
 */
function wanted(g: GameRow, first = false): Wanted[] {
  const brief = storedBrief(g.id), never = neversOf(g), ours = NO_BLOCK as readonly Part[], library = labels()
  const said = [withoutBuybacks(g.prompt), brief?.game, ...(brief?.must ?? []).map((m) => m.text), ...Object.values(settingsOf(g).wishes)].filter(Boolean).join('\n')
  // What this site cannot do is no part. The creator was told so before the launch.
  const text = cannotIn(said, false, undefined, g.template).reduceRight((s, f) => `${s.slice(0, f.at)} ${s.slice(f.end)}`, said)
  const plan = planOfGame(g.id), d = plan && heldOf(g, plan.design), lacks = (d?.parts ?? []).filter((p) => p.is === 'missing')
  const m = liveManifest(g), inMoments = (m?.moments ?? []).map((x) => x.label).join('. '), holds = d !== null && moveHolds(g, plan!), inIt = m?.moments.some((x) => x.key === MOVE_KEY) ?? false
  const does = d ? `${d.move.name}. ${d.move.what}` : '', move = d && (inIt || (first && holds)) ? does : '', open = holds && !inIt ? does : ''
  const out: Wanted[] = wantedIn(text, ours).filter((w) => !neverIn(never, w.name) && !wantedIn(`${inMoments}. ${move}`, [w]).length)
    .map((w) => { const p = lacks.find((x) => wantedIn(x.name, [w]).length), say = p?.note || p?.name; return { name: w.name, ours: w.id, ...(say && { say }), ...(wantedIn(open, [w]).length && { move: true as const }) } })
  if (lacks.length && existsSync(srcOf(g))) {
    const now = [m?.tagline ?? '', inMoments, move, ...listFiles(srcOf(g)).filter((f) => f.path.endsWith('.js')).map((f) => `${f.path} ${readFileSync(path.join(srcOf(g), f.path), 'utf8')}`)].join('\n')
    for (const p of lacks) {
      const words = stems(p.name), plain = p.name.toLowerCase()
      // Somewhere to be and how it looks belongs to the step about the world, and what the first version has built is not missing any more.
      if (wantedIn(p.name, ours).length || wantedIn(p.name, library).length || library.some((l) => l.name.toLowerCase() === plain) || !saysAll(text, words) || saysAll(now, words) || saysAll(`${d!.world} ${d!.art}`, words) || textProblem(p.name)) continue
      out.push({ name: p.name, ...(p.note && { say: p.note }), ...(saysAll(open, words) && { move: true as const }) })
    }
  }
  // One moment stands for the move, so one part does as well.
  return out.slice(0, MOST).map((w, i, all) => (w.move && all.findIndex((x) => x.move) !== i ? { ...w, move: undefined } : w))
}
/** The special move has a job of its own, or had one. Then the other steps do not order it as well. */
export const moveApart = (gameId: string): boolean => { const s = read(gameId); return s ? [...s.all, ...s.wait].some((w) => w.move) : false }

const slug = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30).replace(/^-+|-+$/g, '') || 'new'
const cardText = (w: Wanted) => `Build a missing part: ${bare(w)}`

/** How long its tries have taken by now, from the moment each was in the line. */
const taken = (gameId: string, e: Entry, only = '') =>
  e.cards.reduce((sum, card) => sum + get<{ ms: number }>(`SELECT COALESCE(SUM(COALESCE(finished_at, ?) - created_at), 0) ms FROM jobs WHERE game_id = ? AND card = ? ${only}`, Date.now(), gameId, card)!.ms, 0)
/** What came to a version that its creator has played and sent back is done. His remarks are new work and get minutes of their own. */
const SINCE = 'AND rowid > COALESCE((SELECT MAX(x.rowid) FROM jobs x JOIN tryouts t ON t.job_id = x.id WHERE x.game_id = jobs.game_id AND x.card = jobs.card), 0)'
export const timeLeft = (gameId: string, e: Entry) => PART.end - taken(gameId, e, SINCE)
/** What may still go into all of them without a word of the creator. */
const freeOf = (gameId: string, s: State) => PART.all - s.all.flatMap((e) => [...(e.past ?? []), ...e.cards]).reduce((n, c) => n + spentOn(gameId, c), 0)
const usd = (n: number) => `$${(Math.ceil(n / 10_000) / 100).toFixed(2)}`
/** What it still waits for, or null. */
const lacks = (gameId: string) => { const n = PART.least - budget(gameId).available; return n > 0 ? `as soon as ${usd(n)} more in trading fees has come in` : null }

/** Players have it, and not only its creator who looks at it first. */
const isLive = (gameId: string, card: string) => get(`SELECT 1 FROM versions v JOIN jobs j ON j.id = v.job_id WHERE j.game_id = ? AND j.card = ? AND v.status IN ('live','archived')`, gameId, card) !== undefined

// ---- On the plan ------------------------------------------------------------------------------------

/**
 * Looks after the missing parts of one game: makes the next card, sees what became of the last one, and ends what takes too
 * long. The scheduler calls it every few seconds, before it asks what comes next. Never in the way of anything else.
 */
export function tendMissing(g: GameRow): void {
  try {
    let s = read(g.id)
    if (!s) {
      // A coin from before there were parts has no parts.json and gets nothing of this.
      // The builder of the demo writes no code.
      if (!partsOn() || env().AI_MODE === 'demo' || !g.version_n || !isBuilt(g.id, 'playable') || !partsIn(srcOf(g))) return
      s = { all: [], wait: wanted(g) }
      kvSet(keyOf(g.id), s)
    }
    if (!s.all.length && !s.wait.length) return
    const before = JSON.stringify(s), plan = planOf(g)
    for (const e of s.all) {
      const id = e.cards.at(-1)!, card = plan.find((c) => c.id === id)
      // Left out or stopped by its creator, or thrown away after he has played it. The next one does not wait for it.
      if (card?.skip) e.end ??= 'waits'
      else if (card && e.end === 'waits') delete e.end
      // It was live, crashed for players and is back on the plan. Another try is up to its creator.
      if (card && e.end === 'in') Object.assign(e, { end: 'failed', left: 0, why: 'Players had it, and the version with it crashed for them and was taken down.' })
      if (card) { if (card.text !== e.text) renamed(g.id, e, card.text!) }
      else if (e.end !== 'in' && !isLive(g.id, id)) {
        // Its creator has asked for another try, and then it stands there under a new name.
        const next = plan.find((c) => c.part && !s!.all.some((x) => x.cards.includes(c.id) || (x !== e && x.text === c.text)) && (c.text === e.text || !plan.some((x) => x.text === e.text)))
        if (next) { Object.assign(e, { cards: [next.id], past: [...(e.past ?? []), ...e.cards], left: 0 }); delete e.end; if (next.text !== e.text) renamed(g.id, e, next.text!) } else { e.end = 'gone'; dropFiles(g.id, e) }
      }
    }
    if (JSON.stringify(s) !== before) kvSet(keyOf(g.id), s)
    if (s.all.filter((e) => !e.end && !hasEnded(g, e)).length) return
    s = read(g.id)!
    if (s.wait.length && partsOn()) nextPart(g, s)
  } catch (e) { console.error(`[missing] ${g.slug}: ${(e as Error).message}`) }
}

const dropFiles = (gameId: string, e: Entry) => { if (e.files) removeDir(jobDir(gameId, e.files)); delete e.files }
/** The creator has written the card anew, so what was built for the old words is of no use. */
function renamed(gameId: string, e: Entry, text: string) {
  const name = text.replace(/^build a missing part:\s*/i, '').split('\n')[0]!.trim()
  e.text = text
  e.name = name.length > 48 || textProblem(name) ? 'the part in your words' : name
  delete e.ours; delete e.say; delete e.why
  dropFiles(gameId, e)
}

/** Whether the one that was being built has come to its end by now. */
function hasEnded(g: GameRow, e: Entry): boolean {
  const card = e.cards.at(-1)!
  // With "show me first" it goes live when its creator has looked at it.
  if (isLive(g.id, card)) { partLive(g.id, card); return true }
  // One that runs has a clock of its own. This is for the line, and for a place to test that never comes.
  const job = get<JobRow>('SELECT * FROM jobs WHERE game_id = ? AND card = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', g.id, card)
  // partFailed() has not heard of it, so a worker from before there were parts has built it.
  if (job?.status === 'failed' && job.error !== MOVED) { change(g.id, card, (x) => { x.end = 'failed'; x.why = job.error ?? '' }); return true }
  if (job?.status !== 'queued' || timeLeft(g.id, e) > 0) return false
  failJob(job, LATE, job.started_at === null && e.cards.length === 1 ? 'Our builders were busy with other games, so its turn did not come in time.' : LATE)
  return true
}
export const LATE = 'It used all its time.'

function nextPart(g: GameRow, s: State): void {
  const w = s.wait.shift()!, text = cardText(w), had = new Set(planOf(g).map((c) => c.id))
  const free = freeOf(g.id, s), goes = free >= PART.least, keys = new Set([...s.all.map((e) => e.key), ...(liveManifest(g)?.moments ?? []).map((m) => m.key)])
  let key = w.move && !keys.has(MOVE_KEY) ? MOVE_KEY : `part-${w.ours ?? slug(w.name)}`
  // Names in letters we cannot use here all look the same, and a moment that is there already would prove nothing.
  for (let n = 2; keys.has(key); n++) key = `part-${w.ours ?? slug(w.name)}-${n}`
  const e: Entry = { ...w, key, text, cards: [], left: 1, ...(!goes && { end: 'waits' as const }) }
  // Whatever happens now, it is not thought of a second time.
  kvSet(keyOf(g.id), s)
  try {
    withPlan(g.id, `New on the plan, because no finished part does it: ${bare(w)}`, () => [{ do: 'add', text, most: goes ? Math.min(PART.most, free) : PART.most, care: 'normal', next: true, part: true }], 'site')
  } catch {
    addEvent(g.id, 'info', 'part', `No finished part does this: ${bare(w)}. The plan is full, so there is no room for it. The creator can take something off the plan and ask for it again.`)
    return
  }
  const id = planOf(gameById(g.id)!).find((c) => !had.has(c.id))!.id
  e.cards.push(id); s.all.push(e)
  if (!goes) withPlan(g.id, `Waits for your word: ${bare(w)}`, () => [{ do: 'skip', id }], 'site')
  kvSet(keyOf(g.id), s)
  const later = lacks(g.id)
  addEvent(g.id, 'info', 'part', !goes ? `No finished part does this: ${bare(w)}. The AI has spent ${usd(PART.all)} on missing parts, so this one waits on the plan until the creator puts it back.`
    : `${upper(saidPart(w))} comes next, because no finished part does it. ${later ? `It starts by itself ${later}.` : 'It starts right away.'} The version that is live can be played meanwhile.`)
}

/** After a version with it is live. */
export function partLive(gameId: string, card: string): void {
  const e = partOf(gameId, card)
  if (!e || e.end === 'in') return
  change(gameId, card, (x) => { x.end = 'in'; delete x.files; delete x.why })
  kvSet(TIMES, [...(kvGet<number[]>(TIMES) ?? []), taken(gameId, e)].slice(-20))
  addEvent(gameId, 'good', 'part', `It is in the game: ${saidPart(e)}.`)
}

/** Files of a try that did not work out, but bundle and are worth going on with. */
export const keepFiles = (job: JobRow, good: boolean) => change(job.game_id, job.card!, (e) => { if (good) e.files = job.id; else delete e.files })

/**
 * A try has failed. The second one follows directly and knows why. After that its creator gets a clear answer, and the plan
 * goes on. Called where the job ends, so it holds whatever ended it. Null: this job was not about a missing part.
 */
export function partFailed(job: JobRow, error: string, reason: string, live: number | null): string | null {
  const e = partOf(job.game_id, job.card)
  if (!e) return null
  const stays = live ? ` Version ${live} stays live and unchanged.` : ''
  const id = e.left > 0 && timeLeft(job.game_id, e) > PART.again ? onceMore(job, e) : null
  if (id) {
    change(job.game_id, job.card!, (x) => { x.left--; x.why = error.slice(0, 1500); x.cards.push(id) })
    return `The first try at ${saidPart(e)} did not work out. ${reason}${stays} The AI tries it once more ${lacks(job.game_id) ?? 'right away'}, and it knows what went wrong.`
  }
  change(job.game_id, job.card!, (x) => { x.end = 'failed'; x.why = error.slice(0, 1500); delete x.files })
  const close = live ? partsReady(gameById(job.game_id)!, path.join(versionDir(job.game_id, live), 'src')).slice(0, 3).map((p) => p.name[0]!.toLowerCase() + p.name.slice(1)) : []
  return `We could not build “${bare(e)}”. ${reason}${stays}${close.length ? ` Close to it and ready: ${close.join(', ')}. Change the text of the card, take one of these, or leave it out.` : ' Change the text of the card, or leave it out.'}`
}

/** The card for the second try, in the same place. Null when it is not on the plan any more, or when the money for all of them is used. */
function onceMore(job: JobRow, e: Entry): string | null {
  const plan = planOf(gameById(job.game_id)!), had = new Set(plan.map((c) => c.id)), free = freeOf(job.game_id, read(job.game_id)!), most = Math.min(plan.find((c) => c.id === job.card)?.most ?? PART.most, free)
  if (most < PART.least) return null
  const again: Action[] = [...(most === free ? [{ do: 'change' as const, id: job.card!, most, care: 'normal' as const }] : []), { do: 'again', id: job.card! }]
  // Nothing in here may keep a job from ending.
  try { withPlan(job.game_id, `The second try follows: ${bare(e)}`, () => again, 'site') } catch { return null }
  const id = planOf(gameById(job.game_id)!).find((c) => !had.has(c.id))?.id ?? null
  // What its creator has said about a version that he sent back still counts.
  if (id) run('UPDATE tryouts SET card = ? WHERE game_id = ? AND card = ?', id, job.game_id, job.card)
  return id
}

// ---- While it is built ---------------------------------------------------------------------------------

/** What the model still has of its time in this job, and where the time of one more request goes. It outlives a restart of the worker. */
export function clockOf(job: JobRow) {
  const used = () => { const c = partOf(job.game_id, job.card)?.clock; return c?.job === job.id ? c.ms : 0 }
  return { left: () => PART.model - used(), add: (ms: number) => { const now = used() + ms; change(job.game_id, job.card!, (e) => { e.clock = { job: job.id, ms: now } }) } }
}

/** Files with code that the version it began from does not have. */
export const newFiles = (g: Guard, dir: string) => listFiles(dir).map((f) => f.path).filter((f) => f.endsWith('.js') && !g.before.files.includes(f))
/** The name it gets in parts.json. */
export const ownName = bare

/** Whether players themselves can make it happen: their own file rings the moment, in a file that is new, and not only for the test player. dir: a build of it. */
export function notByPlayers(c: BuildContext, dir: string): string | null {
  const { key, before } = c.guard!, code = readFileSync(path.join(dir, 'main.js'), 'utf8'), m = readManifest(dir)
  const fileAt = (at: number) => { const l = code.slice(0, at).split('\n'); return mapStack(`main.js:${l.length}:${l.at(-1)!.length + 1}`, dir).replace(/:\d+(?::\d+)?$/, '') }
  const fresh = ringsAt(code, key).some(({ at, open }) => !open && !before.files.includes(fileAt(at)))
  const real = fresh && 'manifest' in m && provenIn(c.game.template as TemplateId, { prove: [key] } as Second, dir, m.manifest, [{ key, ms: Number.MAX_SAFE_INTEGER }]).length > 0
  return real ? null : `The moment "${key}" has to ring where a player does it: ctx.moment('${key}') stands in the new file of this part, outside of bot(ctx), and does not wait for a value that only bot(ctx) sets.`
}

// ---- What the builder reads -------------------------------------------------------------------------------

/** For the first version and the steps after it: what they leave alone, because it has a job of its own. */
export function laterPart(c: BuildContext): string[] {
  if (c.job.kind !== 'milestone' || !partsIn(c.ws.root)) return []
  const s = read(c.game.id), rows = (list: Wanted[]) => list.map((w) => `- ${bare(w)}`).join('\n')
  // With the switch off nothing becomes a card any more, so then this step has to build it, as in every game without parts.
  const next = s ? [...(partsOn() ? s.wait : []), ...s.all.filter((e) => !e.end || e.end === 'waits')] : partsOn() ? wanted(c.game, true).filter((w) => w.ours) : [], lost = s?.all.filter((e) => e.end === 'failed') ?? []
  return [
    ...(next.length ? [`# Built and tested in a step of its own\nDo not build these now, also when something above asks for them, and do not write in the game that they are there. In the checklist such a line gets ok false and "It has a step of its own".\n${untrusted('parts that follow', rows(next))}`] : []),
    ...(lost.length ? [`# Tried twice, and it did not hold\nLeave it out, unless this job asks for it:\n${untrusted('parts that failed', rows(lost))}`] : []),
  ]
}

/** The files that a new part is connected to, besides main.js. */
const JOINTS = ['player.js', 'controls.js', 'craft.js'], ROOM = 30_000
const guide = () => { const f = path.join(process.cwd(), 'games/docs/new-part.md'); return existsSync(f) ? readFileSync(f, 'utf8').replaceAll('\r\n', '\n') : '' }

/** The job in short words: a part has minutes, not hours, so this holds only what it needs. */
export function partTask(c: BuildContext): string {
  const e = partOf(c.game.id, c.job.card)!, { root } = c.ws, files = listFiles(root), text = (f: string) => readFileSync(path.join(root, f), 'utf8'), all = labels()
  const line = (f: string) => {
    if (!f.endsWith('.js')) return ''
    const own = /^\s*(?:\/\/|\/\*\*?)\s*(.+)/.exec(text(f))?.[1]?.replace(/\*\/\s*$/, '').trim() ?? all.find((p) => p.files.includes(f))?.what ?? ''
    return own && `: ${own.length > 110 ? `${own.slice(0, 107)}...` : own}`
  }
  const joints = ['manifest.json', 'main.js', ...JOINTS.filter((f) => files.some((x) => x.path === f)).slice(0, 2)], ours = files.map((f) => f.path).filter((f) => f.endsWith('.js') && !existsSync(path.join(versionDir(c.game.id, c.from), 'src', f)))
  let room = ROOM
  const shown = [...joints, ...ours].flatMap((f, i) => { const t = text(f); if (i > 1 && t.length > room) return []; room -= t.length; return [`--- ${f} ---\n${t}`] })
  return [
    `# Job: a part that is missing\nPeople play this game right now, and its creator waits for this one thing. No finished part does it, so build it, small and whole:\n${untrusted('missing part', [c.job.instructions ?? e.text, e.say].filter(Boolean).join('\n'))}\nThe game is ${untrusted('name', c.game.name)} and this is what its creator asked for in all:\n${untrusted('creator idea', withoutBuybacks(c.game.prompt).slice(0, 1200))}`,
    `# You have ${Math.round(PART.model / 60_000)} minutes\nWrite the new file, the lines that connect it, the manifest and the way of bot(ctx) in your first two turns, then call playtest. Read another file only when you have to change it. Something small that works is worth more than something large that does not.`,
    `# This job only adds
All of this is measured, and a build that fails one of them does not go live:
- The part is in one to three new files. Old files are touched only where it is connected, a few lines in all. Nothing is deleted, moved, renamed or rewritten.
- In manifest.json only add: params, dials, a line in controls when it has a button, and the moment { "key": "${e.key}", "label": "..." } with a label that ends the sentence "When ...". Scoring, theme, rooms and match stay.
- ctx.moment('${e.key}') stands in the new file, where a player has done it and it worked. Not in bot(ctx), and not at the start of a run.
- bot(ctx) uses the part by playing within 15 seconds of a run and again after that. The picture of a test is taken there.
- It is as light as before: things are made in setup, shared and hidden when nobody needs them. No new lights with shadows.
- Chance only from ctx.rng, time only from ctx.time and dt. The same run comes out the same twice, and matches between people still work.
- It works with thumbs as well, or the texts of the game say that it does not. No points of its own beyond the limits that are there.`,
    ...(e.why ? [`# The first try did not go live\n${e.files === undefined && !ours.length ? 'Its files are gone. Begin again, and simpler.' : 'Its files are in the game below. Repair them, or make them simpler.'} This was wrong:\n${untrusted('last test', e.why)}`] : []),
    ...(c.left?.length ? [`# Not in the files\nThese were changed in the live version since then, so your earlier changes to them have to be made again: ${c.left.join(', ')}.`] : []),
    ...(c.resumed ? ['# Note\nThis job was interrupted. The files hold what was done by then. Run a playtest first.'] : []),
    ...(guide() ? [`# Guide: new-part\n${guide()}`] : []),
    `# Files\nEvery file of the game with what it does. read_file shows one:\n${files.filter((f) => f.path !== 'parts.json').map((f) => `${f.path}${line(f.path)}`).join('\n')}\n\n${shown.join('\n\n')}`,
  ].join('\n\n')
}
