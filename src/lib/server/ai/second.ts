import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { mixName } from '../../mix'
import type { Must } from '../../brief'
import { ENGINE_FILES, TEMPLATE_IDS, type GameLook, type Manifest, type Moment, type TemplateId } from '../../types'
import { addEvent, all, get, type GameRow, type JobRow } from '../db'
import { env } from '../env'
import { stepsInOrder } from '../brief'
import type { BuildContext } from './builder'
import { failedTries, isBuilt, MAX_ATTEMPTS, milestoneName } from './jobs'
import type { ToolDef } from './openrouter'
import type { PlaytestReport } from './playtest'
import { LIMITS, listFiles, mapStack, readManifest, SOURCE_EXT } from './policy'
import { templateDir, templateMoments } from './templates'
import { safePath, ToolError } from './tools'
import { ringsAt } from './wiring'

// The second half of a game that mixes two of ours, for the builder: what it has to bring, the tool that reads the second
// game's files with a limit, and the proof that our test player has seen it. Everything here gives back nothing for a
// game without a second one, so its prompt and its tools stay as they are, letter for letter.

/** What a game brings when it is the second half. prove: keys of its own moments, the ones a test player gets to first are first. Nothing that comes by itself is among them, but for the ring, which is what its game is about. files: where the code for it is. */
export interface Brings { what: string[]; prove: string[]; files: string[] }
/** In the words of the finished games. A test holds the keys and the files against games/templates. */
export const BRINGS: Partial<Record<TemplateId, Brings>> = {
  fps: { what: ['Guns the player aims and fires, with recoil, a sound and a hit that can be seen.', 'Enemies or rivals that can be shot, react to a hit and fall.', 'Ammunition or reloading, so that a shot counts.'], prove: ['enemy-beaten', 'gun-found', 'headshot', 'chain-four', 'grenade-hit', 'position-taken', 'house-cleared'], files: ['guns.js', 'player.js', 'enemies.js', 'supplies.js'] },
  slasher: { what: ['A weapon for close range with a chain of blows that feel heavy.', 'Rolling away from a blow or parrying it.', 'Enemies that show a blow before it lands, and one that is stronger than the others.'], prove: ['enemy-beaten', 'close-call', 'parry', 'axe-kill', 'shield-broken'], files: ['player.js', 'blows.js', 'foes.js', 'hero.js'] },
  racer: { what: ['Something to drive that speeds up, steers, drifts and boosts.', 'A road or course with a way it goes and points that have to be passed.', 'Rivals or a clock to beat.'], prove: ['drift', 'overtake', 'box-taken', 'flying-start', 'lap-finished', 'trick'], files: ['kart.js', 'racers.js', 'track.js', 'rivals.js', 'gadgets.js'] },
  motorsport: { what: ['A car with weight: it needs time to speed up, to brake and to turn.', 'One road with a way it goes, laps and a finish.', 'Other cars to pass, and a start that waits for a green light.'], prove: ['sharp-start', 'overtake', 'lead', 'lap-finished', 'race-finished'], files: ['car.js', 'race.js', 'drivers.js', 'tune.js', 'camera.js'] },
  boatrace: { what: ['A boat with weight that rides on real waves: it lifts, slams down and slides through bends.', 'One course between pairs of buoys, laps and a finish.', 'Other boats to pass, and a start that waits for a green light.'], prove: ['sharp-start', 'overtake', 'lead', 'lap-finished', 'race-finished'], files: ['boat.js', 'race.js', 'drivers.js', 'tune.js', 'sea.js'] },
  hunt: { what: ['Shy animals in small herds that smell, hear and see, and run when they notice somebody.', 'Stalking: crouching, the wind and quiet steps decide how close one gets.', 'A scope and one careful shot with a real flight.'], prove: ['stag-down', 'clean-shot', 'animal-taken'], files: ['herds.js', 'senses.js', 'shot.js', 'walk.js', 'tune.js'] },
  planerace: { what: ['A race plane with weight: it banks into bends, loses speed when it pulls and gains it in a dive.', 'One course between pairs of tall striped pylons, laps and a finish.', 'Other planes to pass, and a flying start that waits for a green light.'], prove: ['overtake', 'lead', 'lap-finished', 'race-finished'], files: ['plane.js', 'race.js', 'drivers.js', 'tune.js', 'pylons.js'] },
  bikerace: { what: ['A motorbike with weight that leans into bends, with a rider who moves on it.', 'One road with a way it goes, laps and a finish.', 'Other bikes to pass, and a start that waits for a green light.'], prove: ['sharp-start', 'overtake', 'lead', 'lap-finished', 'race-finished'], files: ['bike.js', 'race.js', 'drivers.js', 'tune.js', 'camera.js'] },
  gunrace: { what: ['Guns on a car that fire where it points, so driving is aiming.', 'Armour that hits take away, and a car that is out for a moment only.', 'Ammunition that runs out and is full again later.'], prove: ['enemy-beaten', 'chain-four', 'overtake', 'lap-finished', 'race-finished'], files: ['cargun.js', 'hunt.js', 'car.js', 'race.js'] },
  runner: { what: ['Jumps from place to place over a drop, with a double jump or a kick off a wall.', 'Platforms that move, bounce or break.', 'Things to pick up along the way, and a fall that costs something.'], prove: ['coin-taken', 'ten-metres', 'flower-bounce', 'wall-kick', 'camp-reached', 'gem-found'], files: ['player.js', 'moves.js', 'pieces.js', 'course.js'] },
  royale: { what: ['Rivals run by the computer who all fight each other, and a count of who is left.', 'A ring that closes in steps and drives everybody together.', 'Things to find on the ground that make a player stronger in this run.'], prove: ['rare-found', 'gun-found', 'vest-on', 'crate-opened', 'enemy-beaten', 'ring-closes'], files: ['match.js', 'loot.js', 'crate.js', 'things.js'] },
  dash: { what: ['A run that never stops and gets faster.', 'Lanes to change, and things to jump over or slide under.', 'Something behind the player that catches up after a mistake, or power-ups that change the run for some seconds.'], prove: ['close-dodge', 'power-up', 'high-road', 'half-kilometre', 'wall-run', 'jet-flight'], files: ['dasher.js', 'rows.js', 'course.js', 'powers.js', 'chaser.js'] },
  towers: { what: ['Places where the player builds towers that fight by themselves, paid with supplies of this run.', 'Enemies that come in waves along a way to something that must be held.', 'Towers that can be improved.'], prove: ['tower-built', 'foe-beaten', 'wave-beaten', 'tower-upgraded'], files: ['towers.js', 'waves.js', 'foes.js', 'spots.js', 'fight.js'] },
  blocks: { what: ['Pieces of the world that can be dug out and picked up.', 'Pieces that can be placed, as a wall, a step or a bridge.', 'Something that is made from what was dug.'], prove: ['build', 'wood', 'ore', 'made', 'chest'], files: ['make.js', 'hero.js', 'land.js', 'quest.js'] },
  puzzle: { what: ['A small puzzle with clear rules that is solved with the hands, like stones that match in a line.', 'A reason to solve it: it opens, charges or heals something in the main game.', 'A chain that pays more when one move sets off the next.'], prove: ['line-made', 'tray-done', 'four-alike', 'chain-reaction'], files: ['grid.js', 'game.js', 'round.js', 'board.js'] },
  carball: { what: ['One big ball that cars or bodies push.', 'Goals, a score for each side and a short match.', 'Rivals who play the ball too.'], prove: ['goal', 'shot', 'tank-filled', 'save', 'wreck'], files: ['match.js', 'car.js', 'pilots.js', 'arena.js'] },
  football: { what: ['A ball that is dribbled, passed and shot.', 'Goals with a keeper, a score for each side and a short match.', 'Players on both sides who go for the ball.'], prove: ['goal', 'shot', 'tackle', 'passes', 'save'], files: ['touch.js', 'match.js', 'brains.js', 'keeper.js'] },
  cards: { what: ['A hand of cards that are drawn and paid for with something that grows.', 'Playing a card does something in the world of the main game: a creature, a troop or a spell appears there.', 'New cards to choose from after a success.'], prove: ['creature-played', 'spell', 'card-taken', 'creature-beaten', 'full-table'], files: ['cards.js', 'hand.js', 'play.js', 'rules.js', 'decks.js'] },
}

export interface Second extends Brings { template: TemplateId; /** "the shooter" */ name: string; /** Its own moments, with their words. */ moments: Moment[] }
/** The second game of this one, or null. An id that an older or a newer site does not know is none. */
export function secondOf(g: Pick<GameRow, 'template' | 'second'>): Second | null {
  const template = g.second ? TEMPLATE_IDS.find((t) => t === g.second) : undefined
  if (!template || template === g.template) return null
  const moments = templateMoments(template), had = new Set(templateMoments(g.template).map((m) => m.key))
  const b = BRINGS[template] ?? { what: [], prove: moments.map((m) => m.key), files: [] }
  // What the main game does already proves nothing about the second one.
  return { template, name: mixName(template).part, moments, what: b.what, prove: b.prove.filter((k) => !had.has(k) && (!moments.length || moments.some((m) => m.key === k))), files: b.files }
}
/** "The shooter part" */
const partOf = (s: Second) => `The ${s.name.replace(/^the /, '')} part`

// ---- When it is due -----------------------------------------------------------------------------

/** The line about it in the checklist of finish. No line of a brief can have this id by chance: those are m1, m2 or eight letters. */
export const SECOND_ID = 'second-game'

/** Whether our test player saw it in this version. */
const seenIn = (playtest: string | null | undefined) => ((JSON.parse(playtest ?? '{}') as Partial<PlaytestReport> | null)?.second?.length ?? 0) > 0
const isInVersion = (gameId: string, v: number | null) => seenIn(get<{ playtest: string | null }>('SELECT playtest FROM versions WHERE game_id = ? AND n = ?', gameId, v)?.playtest)
/** For the pages: the second game of a mix, and whether it is in what players have now. A version without the proof is not said to have it. */
export function secondShown(g: Pick<GameRow, 'id' | 'template' | 'second' | 'version_n'>): { template: TemplateId; in: boolean } | null {
  const s = secondOf(g)
  return s && { template: s.template, in: isInVersion(g.id, g.version_n) }
}

/** Whether players had it already, in a version up to this one that was not taken down. */
export function hadSecond(g: Pick<GameRow, 'id' | 'template' | 'second'>, upTo: number): boolean {
  return secondOf(g) !== null && all<{ playtest: string }>(`SELECT playtest FROM versions WHERE game_id = ? AND status IN ('live','archived') AND n <= ? AND playtest IS NOT NULL ORDER BY n DESC`, g.id, upTo)
    .some((v) => seenIn(v.playtest))
}
/** Steps after the first version that came to nothing. After three, building moves on without it, like for everything else. */
const lostTries = (gameId: string) => ['core', 'world', 'economy', 'depth', 'polish'].reduce((n, id) => n + failedTries(gameId, id), 0)

/**
 * first: a small piece of it comes with the first version. due: this step builds it. had: the version it starts from has it, so it stays.
 * lost: an earlier version had it and this one has not, after a repair. A step brings it back, and nobody's wish waits for that.
 * late: three steps have failed, so it is asked for and holds nothing up. other: a wish or a new part, which has its own job. fix: a repair.
 */
type Due = 'first' | 'due' | 'lost' | 'had' | 'late' | 'other' | 'fix'
function dueIn(c: Pick<BuildContext, 'game' | 'from'> & { job: Pick<JobRow, 'kind' | 'milestone'> }): Due {
  if (c.job.kind === 'autofix') return 'fix'
  if (isInVersion(c.game.id, c.from)) return 'had'
  if (c.job.kind !== 'milestone') return 'other'
  return c.job.milestone === 'playable' ? 'first' : lostTries(c.game.id) >= MAX_ATTEMPTS ? 'late' : hadSecond(c.game, c.from) ? 'lost' : 'due'
}

/** Its line for the checklist, in a job that has to bring it. */
export function secondLine(c: Pick<BuildContext, 'game' | 'from' | 'job'>): Must | null {
  const s = secondOf(c.game), due = s && dueIn(c)
  if (!s || !['first', 'due', 'lost', 'late'].includes(due!)) return null
  return { id: SECOND_ID, step: due === 'first' ? 'playable' : 'core', text: due === 'first' ? `One small thing out of ${s.name} that a player meets in the first minute.` : `The second half out of ${s.name}, as described above, and one of its moments happens to a player.` }
}

// ---- What the builder is told ---------------------------------------------------------------------

const mtimes = new Map<string, { at: number; names: Set<string> }>()
/** Everything a game may import from the engine of this look, read from the file that players load. Null when it is not there. */
function engineNames(look: GameLook): Set<string> | null {
  const file = path.resolve(process.cwd(), 'public/engine/v1', ENGINE_FILES[look]), at = statSync(file, { throwIfNoEntry: false })?.mtimeMs
  if (at === undefined) return null
  const known = mtimes.get(file)
  if (known?.at === at) return known.names
  const text = readFileSync(file, 'utf8'), names = new Set([...text.matchAll(/\bexport (?:const|let|function|class|async function) ([\w$]+)/g)].map((m) => m[1]!))
  for (const [, list] of text.matchAll(/\bexport\s*\{([^{}]*)\}/g)) for (const x of list!.split(',')) { const name = x.trim().split(/\s+as\s+/).at(-1); if (name) names.add(name) }
  mtimes.set(file, { at, names })
  return names
}
const IMPORTED = /\bimport\s*\{([^{}]*)\}\s*from\s*['"]@ploot\/engine['"]/g
/** Calls that the files of a game take from the engine and that the engine of another look does not have. */
export function lacking(template: TemplateId, look: GameLook): string[] {
  const names = engineNames(look)
  if (!names) return []
  return [...new Set(filesOf(template).filter((f) => f.path.endsWith('.js')).flatMap((f) => [...readFileSync(path.join(templateDir(template), f.path), 'utf8').matchAll(IMPORTED)].flatMap((m) => m[1]!.split(',').map((x) => x.trim().split(/\s+as\s+/)[0]!).filter(Boolean))))].filter((n) => !names.has(n)).sort()
}

/** The files of the second game that can be read. Its guide is one of them. */
const filesOf = (template: TemplateId) => (existsSync(templateDir(template)) ? listFiles(templateDir(template)) : []).filter((f) => /\.(?:js|json|md)$/.test(f.path))
const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`
const n = (x: number) => x.toLocaleString('en-US')

/** Characters of the second game that a job may still read. */
export interface SecondRoom { left: number }
/** Characters in one answer of the tool. */
const ONE_READ = 12_000
/** The small one is a quarter of what a first build can pay for, and comes out of the same room. The large one is for the step that builds the whole second half. */
const ROOM = { small: 12_000, large: 60_000 } as const
export function secondRoom(c: BuildContext, small: boolean): SecondRoom {
  if (!secondOf(c.game) || c.job.kind === 'autofix') return { left: 0 }
  return { left: !small && ['due', 'lost', 'late'].includes(dueIn(c)) ? ROOM.large : Math.min(ROOM.small, c.ws.readRoom ?? ROOM.small) }
}

const LOOK_NAMES: Record<GameLook, string> = { soft: 'soft', real: 'realistic', blocky: 'blocky' }
/** The part of the task about it. All of it is ours: the words of the creator stand in their own part, fenced. */
export function secondPart(c: BuildContext, small: boolean): string[] {
  const s = secondOf(c.game)
  if (!s) return []
  const main = mixName(c.game.template as TemplateId).part, due = dueIn(c), title = '# The second game in this one'
  const made = readManifest(c.ws.root), m = 'manifest' in made ? made.manifest : c.ws.original
  const label = (k: string) => { const x = s.moments.find((y) => y.key === k); return `- ${k}${x ? `: ${x.label}` : ''}` }
  const mine = s.prove.filter((k) => m.moments.some((x) => x.key === k))
  if (due === 'fix') return [`${title}\nThis game mixes ${main} with parts of ${s.name}. Both halves belong to it: do not take one out to repair the other.${mine.length ? ` Keep these moments and where they happen: ${mine.join(', ')}.` : ''}`]
  const files = filesOf(s.template), room = secondRoom(c, small)
  const tool = files.length ? `read_second shows you the finished files of ${s.name}, ${n(room.left)} characters in this job${c.ws.readRoom !== undefined ? `, out of the ${n(c.ws.readRoom)} you can read in all` : ''}, at most ${n(ONE_READ)} at once.` : `The files of ${s.name} are not here right now, so build its part from this description.`
  if (due === 'had' || due === 'other') {
    return [`${title}\nThis game mixes ${main} with parts of ${s.name}. ${due === 'had' ? `Both halves are in it and both stay: a build in which our test player does not see the second one any more is refused.${mine.length ? ` It is seen by these moments, so keep them and where they happen: ${mine.join(', ')}.` : ''}` : 'A build step brings the second half, so do not build it in this job unless the job asks for it.'}${m.rooms.length ? TOGETHER : ''}\n${tool} Read there only when this job needs it.`]
  }
  const out = [`${title}
This game is a mix. It started from ${main}, and that stays: its look, its rules, its controls and how people play it together. The second half comes from our finished ${s.name.replace(/^the /, '')}, and it brings:
${s.what.map((w) => `- ${w}`).join('\n')}
How the two meet is for the idea of the creator to say. Where it says nothing, choose the simplest way in which a player uses both within one run. What the creator does not want stays out, also when it stands in this list.
${due === 'first' ? 'In this first build bring ONE small thing of it, in a new file, that a player meets in the first minute. The step "Core gameplay" builds the rest.' : `Build the whole second half in this job, in files of its own, so that it matters for the goal of a run and is no decoration.${due === 'lost' ? ' An earlier version had it and a repair lost it. Look first for what is still there in the files of this game, and bring it back.' : ''}`}`]
  const own = m.moments.map((x) => x.key), size = listFiles(c.ws.root).filter((f) => SOURCE_EXT.includes(path.posix.extname(f.path)))
  /** A main game may count the words of a new moment among those of its own, as the jumping game does with a beaten enemy. */
  const words = s.prove.flatMap((k) => s.moments.filter((x) => x.key === k)).flatMap((x) => m.moments.filter((y) => y.also?.includes(x.label)).map((y) => [x.label, y.key] as const))
  out.push(`## How it is proven
Our test player has to see the second half with its own eyes${due === 'due' || due === 'lost' ? '. Without that this build does not reach players' : ''}. Add at least one of these moments to manifest.moments, with exactly this key and a label of yours, and call ctx.moment with that key in the new file that does it, where it really happens to a player:
${s.prove.map(label).join('\n')}
Teach bot(ctx) to make it happen within 15 seconds of a run, by playing: it steers, aims and presses like a player. A call from bot(ctx) itself, at the start of a run or from a clock alone proves nothing, and neither does one for something that this game could do before. The same build is also played by somebody who presses nothing, and what rings there as well does not count.${mine.length ? ` The game has ${mine.join(', ')} in its manifest already.` : ''}${words.map(([say, key]) => ` The words "${say}" stand in "also" of ${key}. If you add the moment for them, take them out there and give them to yours, so that a rule of the creator finds the right one.`).join('')}
In the checklist of finish, ${SECOND_ID} names the file that does it.`)
  if (files.length) {
    const first = s.files.flatMap((f) => files.find((x) => x.path === f) ?? []), rest = files.filter((f) => !first.includes(f) && !/^(?:posters|title|manifest)\.js/.test(f.path))
    const theirs = readManifest(templateDir(s.template)), look = 'manifest' in theirs ? theirs.manifest.look : m.look, no = lacking(s.template, m.look)
    out.push(`## Its files
${tool} Look with find first, then read only those lines. Copy what you need into files of this game and fit it in: names, sizes, the way it is started and cleared for a new run.
Most useful: ${first.map((f) => `${f.path} (${kb(f.bytes)})`).join(', ')}. Also there: ${rest.map((f) => `${f.path} (${kb(f.bytes)})`).join(', ')}. TEMPLATE.md says how they work together.${look !== m.look ? `
It has the ${LOOK_NAMES[look]} look and this game keeps the ${LOOK_NAMES[m.look]} one. So its code is a pattern and no file to copy: take the rules, numbers and timing, and draw with what this game has.` : ''}${no.length ? ` These calls do not exist in the engine of this game, so never import them: ${no.join(', ')}.` : ''}`)
  }
  out.push(`## Room for it
This game has ${size.length} files and ${kb(size.reduce((a, f) => a + f.bytes, 0))} of code. The limits are ${LIMITS.files} files, pictures included, and ${LIMITS.sourceBytes / 1024} KB.${m.rooms.length ? TOGETHER : ''}${own.length >= 20 ? ` It has ${own.length} moments, so add only what you need.` : ''}`)
  return [out.join('\n\n')]
}
const TOGETHER = ' People can play this game together, and that must go on working: what you add uses none of ctx.topDown, ctx.flyer, ctx.armor, ctx.duel, ctx.crowd, ctx.path and ctx.balls, and takes chance only from ctx.rng.'

// ---- The tool -----------------------------------------------------------------------------------

/** Added behind the other tools, and only for a mix. */
export function secondTools(c: BuildContext): ToolDef[] {
  const s = secondOf(c.game)
  if (!s || c.job.kind === 'autofix' || !filesOf(s.template).length) return []
  return [{ type: 'function', function: {
    name: 'read_second',
    description: `Look into the finished ${s.name.replace(/^the /, '')} that this game takes its second half from. find: lines with this text in all its files, or in one with file. file: read it, with from and to (line numbers) for a part. Without anything: the list of its files. Limited for each job, see the task.`,
    parameters: { type: 'object', properties: { file: { type: 'string', description: 'File name, for example "TEMPLATE.md"' }, from: { type: 'integer' }, to: { type: 'integer' }, find: { type: 'string', description: 'Plain text to look for, not a pattern' } }, required: [], additionalProperties: false },
  } }]
}

/** What read_second returns. Throws a ToolError for what it cannot give. Only files of the second game, and no more than the job may read. */
export function readSecond(c: BuildContext, room: SecondRoom, args: Record<string, unknown>): string {
  const s = secondOf(c.game)
  if (!s || c.job.kind === 'autofix') throw new ToolError('There is no tool called "read_second".')
  const files = filesOf(s.template), root = templateDir(s.template)
  if (!files.length) throw new ToolError(`The files of ${s.name} are not here right now. Build its part from the description in the task.`)
  const may = () => Math.min(room.left, c.ws.readRoom ?? Infinity)
  if (may() < 200) throw new ToolError(`Not read. This job has read all it can pay for of ${s.name}. Build with what you know now.`)
  /** Whole lines, as many as fit, and what was left out. */
  const give = (lines: string[], cut: (shown: number) => string) => {
    const most = Math.min(ONE_READ, may())
    let shown = 0, size = 0
    while (shown < lines.length && size + lines[shown]!.length + 1 <= most) size += lines[shown++]!.length + 1
    room.left -= size
    if (c.ws.readRoom !== undefined) c.ws.readRoom -= size
    return `${lines.slice(0, shown).join('\n') || '[empty]'}${shown < lines.length ? `\n[${cut(shown)}]` : ''}\n[${n(Math.max(0, may()))} characters of ${s.name} left for this job]`
  }
  const file = args.file === undefined || args.file === '' ? null : (() => {
    const { rel } = safePath(root, args.file)
    const f = files.find((x) => x.path === rel)
    if (!f) throw new ToolError(`${rel} is not a file of ${s.name}. There are: ${files.map((x) => x.path).join(', ')}.`)
    return f.path
  })()
  const linesOf = (f: string) => readFileSync(path.join(root, f), 'utf8').replaceAll('\r\n', '\n').split('\n')
  if (args.find !== undefined && args.find !== '') {
    const needle = typeof args.find === 'string' ? args.find.toLowerCase() : ''
    if (needle.trim().length < 2) throw new ToolError('find needs at least 2 characters.')
    const hits = (file ? [file] : files.map((f) => f.path)).flatMap((f) => linesOf(f).flatMap((l, i) => (l.toLowerCase().includes(needle) ? [`${f}:${i + 1}: ${l.trim().slice(0, 160)}`] : [])))
    if (!hits.length) return 'No matches.'
    return give(hits.slice(0, 40), (k) => `cut after ${k} lines`) + (hits.length > 40 ? `\n[40 of ${hits.length} lines. Look for something longer, or in one file.]` : '')
  }
  if (!file) return give(files.map((f) => `${f.path} (${f.bytes} bytes)`), (k) => `cut after ${k} files`)
  const lines = linesOf(file)
  const from = typeof args.from === 'number' && args.from > 1 ? Math.floor(args.from) : 1, to = Math.min(lines.length, typeof args.to === 'number' ? Math.floor(args.to) : lines.length)
  if (from > to) throw new ToolError(`${file} has ${lines.length} lines.`)
  return give(lines.slice(from - 1, to), (k) => `cut after line ${from - 1 + k} of ${lines.length}. Ask for the rest with from and to.`)
}

// ---- The proof ----------------------------------------------------------------------------------

/** What happens sooner after the start of a run comes from the start and from no player. */
const PROOF_FROM = 1500
/** How long the test player gets once more when it has not seen it. Cards and puzzles take their time. */
export const LONGER_SECONDS = 45

/** Comes by itself also in its own game, so somebody who does nothing hears it too. */
const BY_ITSELF = ['ring-closes']

const setIn = (code: string, name: string) => new RegExp(`(?<!(?:let|var|const) )(?<![\\w$])${name.replace('$', '\\$')} ?(?:=(?![=>])|\\+=|-=|\\|\\|=|\\?\\?=|&&=|\\+\\+|--)|(?:\\+\\+|--)(?:[\\w$]+\\.)*${name.replace('$', '\\$')}(?![\\w$])`).test(code)
/** Every value that a name begins with is nothing, so somebody has to set it. */
const startsEmpty = (code: string, name: string) => {
  const n = name.replace('$', '\\$'), starts = [...code.matchAll(new RegExp(`(?:(?:let|var) ${n}(?![\\w$]) ?(=(?!=) ?[^,;\\n}]*)?|(?<![\\w$?.])${n}: ?([^,;\\n}]*))`, 'g'))].map((m) => (m[1] ?? m[2] ?? '').replace(/^= ?/, '').trim())
  return starts.length > 0 && starts.every((v) => ['', '0', 'false', 'null', 'undefined', '!1', 'void 0', "''", '""'].includes(v))
}
/**
 * A value that the call at this place waits for and that only the test player ever sets: in the file for players nobody does,
 * so for them it never rings. Read from the lines before the call, and only what is certain.
 */
function waitsForTester(code: string, test: string, at: number): boolean {
  const before = code.slice(Math.max(0, at - 300), at)
  const asked = [...before.matchAll(/\bif ?\(([^;{}]*)\)|([\w$.!]+) ?(?:&&|\?(?![.?]))/g)].flatMap((m) => [...(m[1] ?? m[2] ?? '').matchAll(/[A-Za-z_$][\w$]*/g)].map((x) => x[0]))
  return [...new Set(asked)].some((name) => setIn(test, name) && !setIn(code, name) && startsEmpty(code, name))
}

/**
 * Keys that prove the second half in this build: our test player has seen the moment in a run, the main game does not have it,
 * the manifest lists it, and players' own file rings it. That file has no test player, so a call inside bot() is no proof, and
 * neither is one behind a value that only bot() sets. And the call stands in a file that the main game does not come with: with
 * one more call in an old file nothing new is there. idle: what rang in the same build for somebody who pressed nothing. What
 * comes at about the same time without a player comes from a clock.
 */
export function provenIn(main: TemplateId, s: Second, dir: string, m: Manifest, seen: readonly { key: string; ms: number }[], idle: readonly { key: string; ms: number }[] = []): string[] {
  const alone = (key: string, ms: number) => !BY_ITSELF.includes(key) && idle.some((x) => x.key === key && x.ms <= latest(ms))
  const keys = seen.filter((x) => x.ms >= PROOF_FROM && s.prove.includes(x.key) && m.moments.some((y) => y.key === x.key) && !alone(x.key, x.ms)).map((x) => x.key)
  if (!keys.length) return []
  const code = readFileSync(path.join(dir, 'main.js'), 'utf8'), other = path.join(dir, 'test.js'), test = existsSync(other) ? readFileSync(other, 'utf8') : code
  const old = new Set(filesOf(main).map((f) => f.path))
  /** The file of the game that a place in the build comes from. */
  const fileAt = (at: number) => { const before = code.slice(0, at).split('\n'); return mapStack(`main.js:${before.length}:${before.at(-1)!.length + 1}`, dir).replace(/:\d+(?::\d+)?$/, '') }
  /** Files that write this key down. A call with a key that is worked out counts only in one of them. */
  const names = (key: string) => new Set([...code.matchAll(new RegExp(`["'\`]${key}["'\`]`, 'g'))].map((x) => fileAt(x.index)))
  return keys.filter((k) => ringsAt(code, k).some(({ at, open }) => { const f = fileAt(at); return !old.has(f) && (!open || names(k).has(f)) && !waitsForTester(code, test, at) }))
}
/** Until when it still counts as the same clock, in milliseconds after the start of a run. */
export const latest = (ms: number) => ms * 1.25 + 3000

/** For every playtest, so that the AI knows how it stands while it can still do something. */
export function secondSeen(c: BuildContext, r: PlaytestReport): string {
  const no = secondMissing(c, r, false)
  return no ? `\nThe second game: ${no.why}` : r.second?.length && c.job.kind !== 'autofix' ? `\nThe second game: our test player has seen ${r.second.join(', ')}. That is proof enough.` : ''
}
/** What is wrong with the second half in this build. wall: it may not go out like this. Otherwise the builder is asked once. Null: nothing. */
export function secondMissing(c: BuildContext, r: PlaytestReport, longer = true): { wall: boolean; why: string } | null {
  const s = secondOf(c.game)
  if (!s || r.second?.length) return null
  const due = dueIn(c)
  if (due === 'fix' || due === 'other') return null
  const made = readManifest(c.ws.root), listed = 'manifest' in made ? s.prove.filter((k) => made.manifest.moments.some((x) => x.key === k)) : []
  const how = !listed.length ? `manifest.moments has none of ${s.prove.join(', ')}. Build it, add one of them, and call ctx.moment with it where it happens to a player.`
    : r.moments.some((k) => listed.includes(k)) ? `${listed.filter((k) => r.moments.includes(k)).join(', ')} rang, but it does not count: only when a player makes it happen, later than ${PROOF_FROM / 1000} seconds into a run, with the call of ctx.moment in a new file that does it and outside of bot(ctx). It must not ring for somebody who presses nothing, nor wait for a value that only bot(ctx) sets.`
      : `${listed.join(', ')} did not happen${longer ? ', also not in a longer test' : ''}. Teach bot(ctx) the way to it from the start of a run, so that it gets there within 15 seconds, or bring it nearer.`
  return { wall: due === 'due' || due === 'lost' || due === 'had', why: `Our test player has not seen the part out of ${s.name}. ${how}` }
}
/** The same for everybody on the page of the game, when a build failed over it. */
export const secondReason = (g: GameRow) => { const s = secondOf(g); return s ? `Our test player has not seen ${partOf(s).replace(/^T/, 't')} work.` : '' }

/** The step after the first version that brings it, unless the creator has left them all out. */
const comesWith = (g: GameRow) => stepsInOrder(g).find((x) => x.id !== 'playable' && !x.skip && !isBuilt(g.id, x.id))?.id

/** What players read about it once a version is live. Inside the transaction that makes it live. */
export function secondNews(job: Pick<JobRow, 'id' | 'game_id' | 'kind' | 'milestone'>, version: number): void {
  const g = get<GameRow>('SELECT * FROM games WHERE id = ?', job.game_id), s = g && secondOf(g)
  if (!g || !s) return
  const say = (level: 'good' | 'info' | 'warn', text: string) => addEvent(g.id, level, 'progress', text, job.id), the = partOf(s).replace(/^T/, 't')
  // The demo builder only changes colours and numbers, so it promises nothing.
  if (env().AI_MODE !== 'openrouter') return void (job.milestone === 'playable' && say('info', `The demo builder cannot build ${the}.`))
  const now = isInVersion(g.id, version), before = hadSecond(g, version - 1)
  if (now && !before) return say('good', `${partOf(s)} is in. Our test player has seen it work.`)
  if (now) return void (!lastHad(g.id, version) && say('good', `${partOf(s)} is back. Our test player has seen it work.`))
  if (job.milestone === 'playable') { const step = comesWith(g); return say('info', `${partOf(s)} is not in this version yet.${step ? ` It comes with the step ${milestoneName(step)}.` : ''}`) }
  if (before && job.kind === 'autofix') return void (lastHad(g.id, version) && say('warn', `After this repair our test player did not see ${the}. The next build step has to bring it back.`))
  // Three steps have failed, so building moves on. Said once, and not with every step.
  const still = `${partOf(s)} is still not in this game. Building goes on without it.`
  if (job.kind === 'milestone' && !get('SELECT 1 FROM events WHERE game_id = ? AND message = ?', g.id, still)) say('info', still)
}
/** Whether the version that players had before this one has it. */
const lastHad = (gameId: string, version: number) => seenIn(get<{ playtest: string | null }>(`SELECT playtest FROM versions WHERE game_id = ? AND n < ? AND status IN ('live','archived') ORDER BY n DESC LIMIT 1`, gameId, version)?.playtest)
