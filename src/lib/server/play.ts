import { createHash, createHmac, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { nanoid } from 'nanoid'
import { MAX_SCORE, widestScore, type Played, type Seal } from '../bridge'
import { NOBODY_LINE, somebodyPlayed } from '../fair'
import type { FairAnswer, SealAnswer, StartFair } from '../fair-wire'
import { ENGINE_FILES, type GameLook, type Manifest, type PlayerState, type PlaySettings, type PlaySession, type RoundNews, type RuleHit } from '../types'
import { engineHash } from './ai/base-state'
import { CONNECTIONS, gameCsp } from './ai/shell'
import { CLIP_SCRIPT } from './clip-frame'
import { renew, renewedAt, versionDir, versionFile } from './ai/versions'
import { all, get, kvGet, kvSet, run, tx, type GameRow, type RoundRow } from './db'
import { dataPath } from './env'
import { fairEnd, fairSession, fairStart, isStale, noteHeld } from './fair/runs'
import { takeSeal } from './fair/proofs'
import { giveSeed } from './fair/seeds'
import { leaderboard } from './boards'
import { playerState } from './games'
import { fail, HttpError, logError, redact } from './http'
import { cannotWin, COIN_UNIT, economyOf, publishedManifest, settingsOf, utcDay } from './lookup'
import { fairBoost, inventoryOf, ownedBy, standingOf, streakOf, type Standing } from './players'
import { DAY, limit, MINUTE, SECOND } from './rate'
import { activeEvent, COUNTED_AFTER, openRounds, rulesOf, titleOf, type EventRules } from './rounds'
import { dropHits, noticed, reportRule, scoringRules, settleHits, type Known, type RunRule } from './rulebook'
import { savedFor, writeSave } from './saves'
import { sessionSecret } from './secret'
import { imageFile } from './uploads'
import { checkWords, reportProblem } from './wording'

// ---- Game files -----------------------------------------------------------

// Nothing else is ever served, whatever a build folder contains.
export const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
}

/**
 * Generated code is hostile until proven otherwise. The policy gives it an
 * opaque origin even when somebody opens a file directly, and leaves it nothing
 * to talk to except its own files, the engine and shared art. It goes on every
 * response, not only on the page.
 */
export const gameHeaders = (origin: string, nonce = newNonce()): Record<string, string> => ({
  'Content-Security-Policy': gameCsp(origin, nonce),
  'Connection-Allowlist': CONNECTIONS,
  // The page has an opaque origin, so even its own files are cross-origin to it.
  'Access-Control-Allow-Origin': '*',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
})
export const newNonce = () => randomBytes(16).toString('base64')

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * What holds in every game, whatever its code does. It runs before the engine, so it hears of everything first.
 * - The keyboard gets out again. Menus keep Tab to themselves, so on the first and the last button the browser
 *   decides, and it goes on to the page around the game. During a run nothing can be focused and Tab stays with
 *   the game: Escape opens the pause menu, and Tab leads out from there.
 */
const pageRules = `
addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return
  const stops = [...document.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')].filter((el) => el.tabIndex >= 0 && !el.disabled && el.checkVisibility({ visibilityProperty: true }))
  if (stops.length && document.activeElement === stops.at(e.shiftKey ? 0 : -1)) e.stopImmediatePropagation()
}, true)`

/** Whether this site has the engine of a look. Built with: npm run engine. */
export const hasEngine = (look: GameLook) => existsSync(/* turbopackIgnore: true */ path.join(process.cwd(), 'public', 'engine', 'v1', ENGINE_FILES[look]))

/** engine: the folder with the engines. main: the file of the game. */
export interface PageFiles { engine?: string; main?: string }
/**
 * The page a game runs in. main.js default-exports what defineGame() returned.
 * Every game imports '@ploot/engine'. The look in its manifest decides here which engine file that is.
 * boot() reports problems in the game by itself, so only a missing engine is handled here: `has` tells
 * apart a file that this site never had from one that got lost on the way.
 * The playtest uses the same page. made: when this version was published. Browsers keep main.js for a year, and after a
 * restore from a copy the same number can stand for another version.
 * home: where somebody goes who opens this page by itself. The code of a game must only run inside our page: with the
 * address of this site above it, it could pass for the site and ask for things.
 * The last one is only for our own tests, which open the game with the test player in it: see ai/stage.ts.
 */
export function gameHtml(origin: string, title: string, background: string, nonce: string, look: GameLook = 'soft', has = true, made?: number, home?: string, { engine = 'engine', main = 'main.js' }: PageFiles = {}): string {
  const file = ENGINE_FILES[look]
  // Its name says what is in it, so a browser keeps it for a year and still gets the next one at once.
  const imports = JSON.stringify({ imports: { '@ploot/engine': `${origin}/${engine}/v1/${file}?v=${engineHash(look).slice(0, 12)}` } }).replace(/</g, '\\u003c')
  // game-host.tsx knows these two by their words.
  const [report, note] = has
    ? ['The game engine did not load.', 'The game could not be loaded. Check your connection and reload the page.']
    : [`The engine file ${file} is missing on this site.`, `This game needs a part of the site that is not there yet (${file}). Your connection is fine. Please come back later.`]
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)}</title>
<style>
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; overscroll-behavior: none; background: ${background}; color: #fff; color-scheme: dark; font-family: ui-rounded, system-ui, sans-serif; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
canvas { display: block; }
#stopped { position: fixed; inset: 0; margin: 0; display: grid; place-items: center; padding: 24px; text-align: center; font-size: 17px; background: #121419; }
</style>
<script type="importmap" nonce="${nonce}">${imports}</script>
<script nonce="${nonce}">${pageRules}
</script>
<script nonce="${nonce}">${CLIP_SCRIPT}
</script>
</head>
<body>
<script type="module" nonce="${nonce}">
${home ? `if (window.top === window) location.replace('${home}')\nelse ` : ''}try {
  const { boot } = await import('@ploot/engine')
  boot(() => import('./${main}${made ? `?${made}` : ''}')).catch(() => {})
} catch (e) {
  parent.postMessage({ t: 'error', phase: 'load', message: '${report} ' + (e?.message ?? e), stack: String(e?.stack ?? '') }, '*')
  const note = document.createElement('p')
  note.id = 'stopped'
  note.textContent = '${note}'
  document.body.append(note)
}
</script>
</body>
</html>
`
}

// One path segment. No dots in front, no separators, no drive letters or alternate streams.
export const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/
const missing = () => new HttpError(404, 'not_found', 'There is no such file in this game.')

/** Absolute path of a public file of one version, or null. versionFile() decides which files are public. */
export async function resolveGameFile(gameId: string, n: number, parts: string[]): Promise<string | null> {
  if (parts.length < 1 || parts.length > 6 || !parts.every((p) => SEGMENT.test(p) && !p.includes('..') && !p.endsWith('.'))) return null
  const file = versionFile(gameId, n, parts.join('/'))
  if (!file || !TYPES[path.extname(file).toLowerCase()]) return null
  try {
    // realpath resolves links, so a link planted in a build cannot point outside the version folder.
    const [root, real] = await Promise.all([realpath(/* turbopackIgnore: true */ versionDir(gameId, n)), realpath(/* turbopackIgnore: true */ file)])
    return real.startsWith(root + path.sep) && (await stat(/* turbopackIgnore: true */ real)).isFile() ? real : null
  } catch {
    return null
  }
}

/** dest: what the browser wants it for, from Sec-Fetch-Dest. Older ones do not say. */
export async function servePlay(origin: string, gameId: string, version: string, parts: string[], dest?: string | null): Promise<Response> {
  const n = Number(/^v?(\d{1,6})$/.exec(version)?.[1] ?? 0)
  const v = get<{ name: string; made: number; mint: string | null }>(`SELECT g.name, g.mint, v.created_at made FROM versions v JOIN games g ON g.id = v.game_id WHERE v.game_id = ? AND v.n = ? AND v.status != 'rejected' AND g.off_at IS NULL`, gameId, n)
  if (!v) throw missing()
  if (parts[0] === 'index.html' || parts[0] === 'main.js') await renew(gameId, n).catch((e: unknown) => logError(`renew ${gameId} v${n}`, e))
  if (parts.length === 1 && parts[0] === 'index.html') {
    const home = `${origin}/${v.mint ? `play/${v.mint}` : ''}`
    if (dest === 'document') return new Response(null, { status: 302, headers: { Location: home, 'Cache-Control': 'no-store', Vary: 'Sec-Fetch-Dest' } })
    const nonce = newNonce()
    // With a damaged manifest the engine still opens and says in the game's own window what is wrong.
    let m: Manifest | null = null
    try { m = publishedManifest(gameId, n) } catch (e) { logError(`manifest ${gameId} v${n}`, e) }
    const look = m?.look ?? 'soft', has = hasEngine(look)
    if (!has) logError(`play ${gameId} v${n}`, `public/engine/v1/${ENGINE_FILES[look]} is missing. Run "npm run engine".`)
    // Renewed files have to replace those that browsers keep.
    const html = gameHtml(origin, v.name, m?.theme.fog ?? '#121419', nonce, look, has, renewedAt(gameId, n) ?? v.made, home)
    return new Response(html, { headers: { ...gameHeaders(origin, nonce), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Sec-Fetch-Dest' } })
  }
  const file = await resolveGameFile(gameId, n, parts)
  if (!file) throw missing()
  return new Response(new Uint8Array(await readFile(/* turbopackIgnore: true */ file)), {
    headers: { ...gameHeaders(origin), 'Content-Type': TYPES[path.extname(file).toLowerCase()]!, 'Cache-Control': 'public, max-age=31536000, immutable' },
  })
}

// ---- Installable app ------------------------------------------------------

export function webAppManifest(row: GameRow, origin: string) {
  const theme = row.version_n ? publishedManifest(row.id, row.version_n).theme : null
  const icon = (size: number) => ({ src: `${origin}/api/pwa/${row.mint}/icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any' })
  return {
    id: `/play/${row.mint}`,
    name: row.name,
    short_name: row.name.slice(0, 12).trim(),
    description: row.description,
    start_url: `/play/${row.mint}`,
    scope: `/play/${row.mint}`,
    display: 'fullscreen',
    display_override: ['fullscreen', 'standalone'],
    orientation: 'any',
    background_color: theme?.fog ?? '#121419',
    theme_color: theme?.fog ?? '#121419',
    categories: ['games'],
    icons: [icon(192), icon(512)],
  }
}

/** The coin's logo as a PNG, kept on disk after the first request. */
export async function appIcon(row: GameRow, size: 192 | 512): Promise<Uint8Array<ArrayBuffer>> {
  const source = imageFile(row.logo)
  if (!source) fail(404, 'no_logo', 'The logo for this coin is missing.')
  const dir = dataPath('cache', 'icons')
  // A logo's file name is a hash of its pixels, so an icon made from it never goes stale.
  const file = path.join(dir, `${path.basename(source, '.webp')}-${size}.png`)
  try {
    return new Uint8Array(await readFile(/* turbopackIgnore: true */ file))
  } catch {
    const { default: sharp } = await import('sharp')
    const png = await sharp(await readFile(/* turbopackIgnore: true */ source)).resize(size, size, { fit: 'cover' }).png({ compressionLevel: 9 }).toBuffer()
    await mkdir(/* turbopackIgnore: true */ dir, { recursive: true })
    await writeFile(/* turbopackIgnore: true */ file, png)
    return new Uint8Array(png)
  }
}

// ---- Sessions and runs ----------------------------------------------------

/**
 * Tells two visitors apart without keeping their address: "<day>.<keyed hash of the address>".
 * The key is replaced every UTC day and the old one is not kept, so a value from
 * an earlier day can be neither traced back to an address nor matched to a later visit.
 */
export function visitorOf(address: string): string {
  const day = utcDay(Date.now()) / DAY
  let today = kvGet<{ day: number; key: string }>('visitor.key')
  if (today?.day !== day) {
    today = { day, key: randomBytes(32).toString('base64url') }
    kvSet('visitor.key', today)
  }
  return `${day}.${createHmac('sha256', `${sessionSecret()}.${today.key}`).update(address).digest('base64url').slice(0, 22)}`
}

/**
 * `address` is where the request came from. Without it a signed-out visitor counts as nobody when they report a bug.
 * room: 0 for runs alone, 1 for matches in a public lobby, 2 for a private one, where nothing counts. It never changes.
 */
export async function startSession(row: GameRow, wallet: string | null, address: string | null = null, room: 0 | 1 | 2 = 0): Promise<PlaySession> {
  const version = row.version_n
  if (!version) fail(409, 'no_version', 'The starting game is still being published. Try again in a minute.')
  const player = await playerState(row, wallet)
  const fair = fairBoost(await standingOf(row, wallet), economyOf(row))
  const id = nanoid(24)
  const now = Date.now()
  const event = activeEvent(row.id, now)
  const told = toldOf(row, event)
  const isFair = tx(() => {
    run('INSERT INTO sessions(id, game_id, version_n, wallet, visitor, tier, boost, fair, round_id, minutes, told, started_at, last_seen, room) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, row.id, version, wallet, address === null ? null : visitorOf(address), player.tier.id, player.tier.perks.scoreMultiplier, fair, event?.id ?? null, told.minutes, JSON.stringify(told), now, now, room)
    // Crashes in a room are not counted either, so the rate that takes a version down is about runs alone.
    if (!room) run('UPDATE versions SET sessions = sessions + 1 WHERE game_id = ? AND n = ?', row.id, version)
    // A match is judged by the rooms program. Only runs alone get a seed and are played again.
    return !room && fairSession(row, id, version, playOf(told))
  })
  // A match keeps nothing and starts everybody from the same place, so it never gets a save.
  const save = room ? undefined : wallet ? savedFor(row.id, wallet) : null
  return { sessionId: id, version, player, settings: playOf(told), ...(isFair && { fair: true as const }), ...(save !== undefined && { save }) }
}

/** What a game wants to keep for its player, see saves.ts. The session says which game and which version it was. */
export function keepSave(row: GameRow, wallet: string, address: string, o: { sessionId: string; rev: number; text: string }): number {
  const session = sessionOf(row, o.sessionId)
  if (session.wallet !== wallet) fail(401, 'other_wallet', 'Another wallet is signed in now. Reload the game to go on with it.')
  if (session.room) fail(409, 'in_a_match', 'A match with others keeps nothing.')
  return writeSave({ gameId: row.id, wallet, address, text: o.text, rev: o.rev, version: session.version_n })
}

/** How a game is opened right now. A tab can stay open for a day, and an old one must not play by easier rules than the others. */
interface Told extends PlaySettings { items: Record<string, string> }
/** What the page builds the game with. The same words stand on a tape, so a run can be played again with them. */
const playOf = ({ dials, look, minutes }: Told): PlaySettings => ({ dials, look, minutes })
function toldOf(row: GameRow, event: RoundRow | undefined): Told {
  const { dials, look, minutes } = settingsOf(row)
  const twist = event && twistOf(event)
  return {
    dials: { ...dials, ...twist?.dials }, look: { ...look, ...twist?.look }, minutes,
    items: Object.fromEntries(economyOf(row).items.map((i) => [i.id, `${i.effect.key} ${i.effect.value}`])),
  }
}
const sorted = (o: object) => JSON.stringify(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)))
/** Whether a game that was opened like this has to be opened again. An item that is new or gone is no reason. */
const isOutdated = (was: Told, is: Told) => was.minutes !== is.minutes || sorted(was.dials) !== sorted(is.dials) || sorted(was.look) !== sorted(is.look)
  || Object.entries(is.items).some(([id, does]) => was.items[id] !== undefined && was.items[id] !== does)

/** The room session from before, for the next match in the same room. Null when anything has changed that a run is measured by: then it takes a new one. */
export async function sameSession(row: GameRow, sessionId: string, wallet: string | null, address: string | null, room: 1 | 2): Promise<PlaySession | null> {
  const now = Date.now(), s = get<SessionRow>('SELECT * FROM sessions WHERE id = ? AND game_id = ?', sessionId, row.id), event = activeEvent(row.id, now), told = toldOf(row, event)
  // On another day somebody is another visitor.
  if (!s || utcDay(s.started_at) !== utcDay(now) || s.room !== room || s.wallet !== wallet || s.version_n !== row.version_n || s.told === null || isOutdated(JSON.parse(s.told) as Told, told) || s.round_id !== (event?.id ?? null) || s.visitor !== (address === null ? null : visitorOf(address))) return null
  return { sessionId, version: s.version_n, player: await playerState(row, wallet), settings: playOf(told) }
}

const twistOf = (event: RoundRow) => rulesOf<EventRules>(event).twist
const changesGame = (event: RoundRow | undefined) => event !== undefined && Object.keys({ ...twistOf(event).dials, ...twistOf(event).look }).length > 0

interface SessionRow { id: string; game_id: string; version_n: number; wallet: string | null; visitor: string | null; tier: string | null; boost: number; fair: number | null; round_id: string | null; minutes: number; told: string | null; started_at: number; last_seen: number; crashed: number; room: number }

function sessionOf(row: GameRow, sessionId: string): SessionRow {
  const s = get<SessionRow>('SELECT * FROM sessions WHERE id = ? AND game_id = ?', sessionId, row.id)
  if (!s || s.started_at < Date.now() - DAY) fail(404, 'no_session', 'This play session has ended. Reload the game to start a new one.')
  return s
}

/** Who somebody is right now, or without coins and groups when Solana does not answer. A run must not get lost over that. */
async function standing(row: GameRow, wallet: string | null): Promise<Known & { sure: boolean }> {
  try {
    return { ...await standingOf(row, wallet), sure: true }
  } catch (e) {
    logError(`player of ${row.slug}`, e)
    return { ...nobody(row), sure: false }
  }
}

/** reload: an event has started or ended since the game was opened, or its creator changed it, and it plays differently now. Then this run does not count. */
export interface RunStarted { runId: string; reload: boolean }

const IN_A_MATCH = 'This is a match with others. It counts when it is over, and nothing has to be sent for that.'

/** Somebody has pressed Play: the seed of this one run. Nothing here waits for Solana, because a player does. */
export function seedFor(row: GameRow, sessionId: string, signedIn: string | null, place: Pick<StartFair, 'visit' | 'nth'>): { seed?: number } {
  const session = sessionOf(row, sessionId)
  // Whoever has signed out or changed the wallet cannot win with this session any more.
  if (session.room || !session.wallet || session.wallet !== signedIn) return {}
  const wallet = session.wallet, seed = tx(() => giveSeed(sessionId, wallet, place))
  return seed === undefined ? {} : { seed }
}
/** What was played so far cannot be changed any more. The answer has a fresh number for the luck of the rest. */
export const sealRun = (row: GameRow, sessionId: string, { seed, ...seal }: Seal & { seed: number }): SealAnswer => takeSeal(row.id, sessionId, seed, seal)

/**
 * said: what the page says about the visit and the seed, see fair-wire.ts. room: only enterMatch() in matches.ts opens the
 * runs of a match. Nobody is boosted there, and only rules for everybody give points. said.carried: the player goes on from
 * his saved progress. Such a run can win nothing, and it says so from its first second.
 */
export async function startRun(row: GameRow, sessionId: string, signedIn: string | null, said: Partial<StartFair> & { carried?: boolean } = {}, room = false): Promise<RunStarted> {
  const now = Date.now()
  const session = sessionOf(row, sessionId)
  if ((session.room !== 0) !== room) fail(409, 'in_a_match', IN_A_MATCH)
  const wallet = session.wallet === signedIn ? signedIn : null
  const who = await standing(row, wallet)
  const id = nanoid(24)
  // The contests of today must be open before somebody plays for them, also when the worker is away.
  openRounds(row.id, now)
  return tx(() => {
    const event = activeEvent(row.id, now)
    const before = session.round_id === (event?.id ?? null) ? undefined : session.round_id ? get<RoundRow>('SELECT * FROM rounds WHERE id = ?', session.round_id) : undefined
    const told = toldOf(row, event)
    const reload = (session.round_id !== (event?.id ?? null) && (changesGame(event) || changesGame(before))) || (session.told !== null && isOutdated(JSON.parse(session.told) as Told, told)) || isStale(row, session, playOf(told), now)
    // One run at a time, over all windows of this player. Otherwise spare ones could be left open to collect playing time.
    // A ticket ends only runs alone: whoever loses his connection in a match gets one to come back into the same match. How
    // long the run of a match was, says the receipt, and parked() in matches.ts sees to it that they come one after the other.
    if (!room) run('UPDATE runs SET ended_at = ?, reason = ? WHERE session_id = ? AND ended_at IS NULL', now, REPLACED, sessionId)
    if (wallet) {
      run(`UPDATE runs SET ended_at = ?, reason = ? WHERE game_id = ? AND wallet = ? AND ended_at IS NULL${room ? ' AND session_id IN (SELECT id FROM sessions WHERE room = 0)' : ''}`, now, REPLACED, row.id, wallet)
      // What he did in a match waits for the receipt, also when he plays on before it is over.
      dropHits(`game_id = ? AND wallet = ? AND ref NOT IN (SELECT r.id FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.game_id = rule_hits.game_id AND r.wallet = rule_hits.wallet AND s.room <> 0)`, row.id, wallet)
    }
    // The game may have heard of a higher tier since it was opened, or not yet of a lower one.
    const [held, fair] = wallet && who.sure ? [who.tier.perks.scoreMultiplier, fairBoost(who, economyOf(row))] : [session.boost, session.fair ?? session.boost]
    const late = session.last_seen < now - TOLD_WITHIN
    run('INSERT INTO runs(id, session_id, game_id, wallet, boost, fair_boost, minutes, round_id, rules, started_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      id, sessionId, row.id, wallet, room ? 1 : late ? held : Math.max(held, session.boost), room ? 1 : late ? fair : Math.max(fair, session.fair ?? session.boost), told.minutes, reload ? null : event?.id ?? null, JSON.stringify(room ? scoringRules(row, null, nobody(row), 'room') : scoringRules(row, wallet, who)), now)
    run('UPDATE sessions SET runs = runs + 1, last_seen = ?, boost = ?, fair = ? WHERE id = ?', now, held, fair, sessionId)
    if (room) {
      // What somebody holds is written down for a match too, because a prize can be limited by it. Nothing of a match is played again.
      if (wallet && who.sure && session.room === 1) noteHeld(row.id, wallet, BigInt(Math.floor(who.balance)) * COIN_UNIT, now)
      return { runId: id, reload }
    }
    if (said.carried) run('UPDATE runs SET reason = ? WHERE id = ?', CARRIED, id)
    // It is on the tape of this visit all the same: a ranked run that comes after it is played again with it.
    fairStart(row, session, id, wallet, who.sure ? who.balance : null, said, now)
    // The page opens the game again and never ends this run. A page that was changed could win with an easier game.
    if (reload) run('UPDATE runs SET ended_at = ?, reason = ? WHERE id = ?', now, CHANGED, id)
    return { runId: id, reload }
  })
}

/** By then a game knows about a lower tier. Without an end, coins that only passed through a wallet would boost it for a whole day. */
const TOLD_WITHIN = 5 * MINUTE
/** Somebody without coins and groups. */
const nobody = (row: GameRow): Standing => ({ balance: 0, tier: economyOf(row).tiers[0]!, groups: [] })
export const REPLACED = 'You started another run after this one, so this one does not count.'
const CHANGED = 'This game has changed since you opened it. Load it again to play for prizes.'
export const CARRIED = 'You went on from your saved progress, so this run is not ranked.'

interface RunRow { id: string; wallet: string | null; boost: number; fair_boost: number | null; minutes: number | null; rules: string; started_at: number; ended_at: number | null; reason: string | null; accepted: number; score: number | null }
const rulesIn = (r: Pick<RunRow, 'rules'>) => JSON.parse(r.rules) as RunRule[]

function openRun(sessionId: string, runId: string): RunRow {
  const r = get<RunRow>('SELECT * FROM runs WHERE id = ? AND session_id = ?', runId, sessionId)
  if (!r) fail(404, 'no_run', 'This run was never started. Start a new one.')
  if (r.ended_at !== null) fail(409, 'run_over', 'This run has already ended.')
  return r
}
/** The highest score a run can have reached by now. The game ends it by itself when the creator has set a length. */
const reachOf = (row: GameRow, session: SessionRow, r: RunRow, now: number, rules = rulesIn(r)) =>
  widestScore(publishedManifest(row.id, session.version_n).scoring, rules, (Math.min(now - r.started_at, (r.minutes ?? session.minutes) * MINUTE || Infinity) + NETWORK_SLACK) / 1000)

/** The game says that a rule came true in this run. See rulebook.ts for what that is worth. */
export async function ruleInRun(row: GameRow, sessionId: string, runId: string, ruleId: string, nr?: number): Promise<{ hits: RuleHit[] }> {
  const session = sessionOf(row, sessionId)
  const now = Date.now()
  const who = await standing(row, session.wallet)
  return tx(() => {
    const r = openRun(sessionId, runId)
    // Nothing in a private lobby counts, so nothing is written down either. A match from before that was so goes on as it was told.
    if (session.room === 2 && !get('SELECT 1 FROM seats x JOIN matches m ON m.id = x.match_id WHERE x.run_id = ? AND m.began_at < ?', runId, kvGet<number>('private.since') ?? 0)) return { hits: [] }
    if (!r.wallet) fail(401, 'signed_out', 'Sign in before the run starts to keep what rules give you.')
    if (nr && get<{ n: number }>('SELECT COUNT(*) n FROM rule_hits WHERE ref = ? AND rule_id = ?', runId, ruleId)!.n >= nr) return { hits: [] }
    // Our engine does not even report it.
    if (r.reason === CARRIED) return { hits: [] }
    return { hits: reportRule(row, { id: r.id, wallet: r.wallet, room: session.room !== 0, startedAt: r.started_at, reach: reachOf(row, session, r, now), open: reachOf(row, session, r, now, rulesIn(r).filter((x) => x.open)) }, ruleId, who) }
  })
}

/** Enough for any honest run, too few to empty a wallet's shelf by accident or by script. */
const MAX_USES = 10

/**
 * Takes one consumable out of a player's inventory for the run they are in. nr: how many of this item, or how often this
 * rule, it is in this run. A page that never heard our answer asks again, and then nothing is counted twice.
 */
export async function consumeItem(row: GameRow, sessionId: string, runId: string, itemId: string, nr?: number): Promise<{ player: PlayerState }> {
  const session = sessionOf(row, sessionId)
  if (session.room) fail(409, 'in_a_match', 'Items that are used up stay with you in a match with others.')
  // Asked first, so nothing is used up when the balance cannot be read.
  const player = await playerState(row, session.wallet)
  return tx(() => {
    const r = openRun(sessionId, runId)
    if (!r.wallet) fail(401, 'signed_out', 'Sign in before the run starts to use your items.')
    if (nr && get<{ n: number }>('SELECT COUNT(*) n FROM item_uses WHERE run_id = ? AND item_id = ?', runId, itemId)!.n >= nr) return { player: { ...player, inventory: inventoryOf(row, r.wallet, player.tier.perks) } }
    const item = economyOf(row).items.find((i) => i.id === itemId)
    if (!item) fail(404, 'no_item', 'This item is no longer in the shop.')
    if (item.kind !== 'consumable') fail(409, 'not_consumable', `${item.name} is yours for good and is never used up.`)
    if (!ownedBy(row, r.wallet)[item.id]) fail(409, 'none_left', `You have no ${item.name} left.`)
    if (get<{ n: number }>('SELECT COUNT(*) n FROM item_uses WHERE run_id = ?', runId)!.n >= MAX_USES) fail(429, 'too_many_uses', `You can use up to ${MAX_USES} items in one run.`)
    // As strong as it is in the game that used it. That one was told when it was opened.
    const told = session.told === null ? undefined : (JSON.parse(session.told) as Told).items[item.id]?.split(' ')
    run('INSERT INTO item_uses(run_id, game_id, wallet, item_id, value, created_at) VALUES(?,?,?,?,?,?)', runId, row.id, r.wallet, item.id, told?.[0] === item.effect.key ? Number(told[1]) : item.effect.value, Date.now())
    return { player: { ...player, inventory: inventoryOf(row, r.wallet, player.tier.perks) } }
  })
}

/** hits: what rules gave for this run. */
export interface RunResult extends FairAnswer { accepted: boolean; reason?: string; rank?: number; hits?: RuleHit[]; /** Rounds that ended while this run was going on. */ news?: RoundNews[] }

/** A run counts by the time it ended. So what was on when it began can be over by then, and the player has to know. */
export function endedMeanwhile(row: GameRow, wallet: string, from: number, to: number): RoundNews[] {
  // This wallet never wins, so there is nothing to lose.
  if (cannotWin(row).has(wallet)) return []
  return all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind NOT IN ('rules','match') AND starts_at <= ? AND ends_at > ? AND ends_at <= ? ORDER BY kind = 'event' DESC, ends_at DESC LIMIT 4`, row.id, from, from, to)
    .map((r) => ({ name: titleOf(r), next: r.kind === 'contest' && get(`SELECT 1 FROM rounds WHERE game_id = ? AND contest_id = ? AND starts_at <= ? AND ends_at > ?`, row.id, r.contest_id, to, to) !== undefined }))
}
/** What the game says about its score: see "runEnd" in bridge.ts. Games built before there were rules only send the score. */
export interface RunReport { score: number; plain?: number; rules?: Record<string, number>; /** What a person did in it. Pages from before there were tapes say nothing. */ played?: Played; /** See EndFair in fair-wire.ts. */ lost?: number }

export const MIN_RUN = 5 * SECOND
/** The start of a run reaches us a moment late on a slow connection, so honest top scores need a little room. */
export const NETWORK_SLACK = 2 * SECOND

/** A game rounds after every gain, so with many small gains a boost does less than it says. This is the least it does. */
const leastBoost = (boost: number) => Math.min(...Array.from({ length: 40 }, (_, i) => Math.round((i + 1) * boost) / (i + 1)))

/**
 * The score without the boosts of tiers, groups and items, and without what rules added that are not open to everybody.
 * The server knows the boost and which rules those are. What the game says about it can only make it lower.
 */
export function plainScore({ score, plain, rules = {} }: RunReport, boost: number, runRules: RunRule[]): number {
  if (plain === undefined) return Math.floor(score / boost)
  const added = (open: boolean, most = (_: RunRule) => Infinity) => runRules.filter((r) => r.open === open).reduce((n, r) => n + Math.min(Math.max(rules[r.id] ?? 0, 0), most(r)), 0)
  const open = Math.min(added(true), score)
  const own = Math.max(score - open - added(false), 0)
  // Only the points that rules give are never boosted, and there are only so many of them.
  const given = Math.min(added(true, (r) => r.then.reduce((n, t) => n + (t.do === 'points' ? t.points * r.times : 0), 0)), score)
  return Math.min(Math.min(plain, Math.floor(own / leastBoost(boost))) + open, given + Math.floor((score - given) / leastBoost(boost)))
}

/**
 * The score without what only wallets got that the creator picked by hand: their boost, and the points of rules for them.
 * Contests rank by it, also where boosts count. most: what this run could have reached without those rules.
 */
export function fairScore({ score, rules = {} }: RunReport, boost: number, fair: number, items: number, runRules: RunRule[], most: number): number {
  if (fair >= boost && !runRules.some((r) => r.picked)) return score
  const said = (r: RunRule) => Math.max(rules[r.id] ?? 0, 0)
  // Points that a rule gives are never boosted. What it added by making the score count more is.
  const points = (r: RunRule) => Math.min(said(r), r.then.reduce((n, t) => n + (t.do === 'points' ? t.points * r.times : 0), 0))
  const sum = (list: RunRule[], of: (r: RunRule) => number) => list.reduce((n, r) => n + of(r), 0)
  const picked = runRules.filter((r) => r.picked)
  const own = Math.max(score - sum(runRules, points) - sum(picked, (r) => said(r) - points(r)) * boost * items, 0)
  return Math.min(Math.floor(own * Math.min(fair / boost, 1)) + sum(runRules.filter((r) => !r.picked), points), most, score)
}

/** What score items did to this run. */
function itemBoost(row: GameRow, runId: string): number {
  const items = economyOf(row).items
  return all<{ item_id: string; value: number | null }>('SELECT item_id, value FROM item_uses WHERE run_id = ?', runId).reduce((n, u) => {
    const item = items.find((i) => i.id === u.item_id)
    return item?.effect.key === 'score' ? n * Math.min(Math.max(u.value ?? item.effect.value, 1), 3) : n
  }, 1)
}

/**
 * The browser reports the score, so anybody can claim any value inside the limits below, and it stands on the
 * boards. Coins only follow after the run was played again on our side, see fair/prizes.ts.
 */
export async function endRun(row: GameRow, sessionId: string, runId: string, said: RunReport): Promise<RunResult> {
  const session = sessionOf(row, sessionId)
  if (session.room) fail(409, 'in_a_match', IN_A_MATCH)
  const arrived = Date.now()
  const { score } = said
  const who = await standing(row, session.wallet)
  // A run can end in another round than the one it started in, and that one must be there, also when the worker is away.
  openRounds(row.id)
  return tx(() => {
    // Solana can take its time. A round waits this long for runs that ended in it, and after that this one belongs to the next.
    // One second less, because the worker reads the scores before it writes down who has won.
    const now = Math.max(arrived, Date.now() - COUNTED_AFTER + SECOND)
    const r = get<RunRow>('SELECT * FROM runs WHERE id = ? AND session_id = ?', runId, sessionId)
    if (!r) fail(404, 'no_run', 'This run was never started. Start a new one.')
    // The page never heard our answer and sends it once more.
    if (r.ended_at !== null && r.accepted && r.score === score) return { accepted: true, ...fairEnd(row, session, runId, r.wallet, true, now) }
    if (r.ended_at !== null) return { accepted: false, reason: r.reason === REPLACED || r.reason === CHANGED || r.reason === CARRIED ? r.reason : 'This run has already ended.' }
    const ms = now - r.started_at
    const reason = r.reason === CARRIED ? CARRIED
      : ms < MIN_RUN ? 'That run was too short to count.'
      : score > MAX_SCORE || score > reachOf(row, session, r, now) ? 'That score is higher than this game allows.'
        : r.wallet === null ? 'Sign in to get on the leaderboard.'
          : said.played && !somebodyPlayed(said.played) ? NOBODY_LINE
            : null
    const [items, rules] = [itemBoost(row, runId), rulesIn(r)], counts = reason !== CARRIED
    // One that went on from saved progress has no score here. On our side it never comes out the same, and with a score it would
    // look as if the game was at fault, see fair/check.ts.
    run('UPDATE runs SET ended_at = ?, score = ?, plain = ?, fair = ?, accepted = ?, reason = ? WHERE id = ?', now, counts ? score : null, counts ? plainScore(said, r.boost * items, rules) : null,
      counts ? fairScore(said, r.boost, r.fair_boost ?? r.boost, items, rules, reachOf(row, session, r, now, rules.filter((x) => !x.picked))) : null, reason ? 0 : 1, reason, runId)
    run('UPDATE sessions SET last_seen = ? WHERE id = ?', now, sessionId)
    const given = settleHits(row, runId, !reason, ms)
    if (reason || !r.wallet) return { accepted: false, reason: reason!, ...fairEnd(row, session, runId, r.wallet, false, now) }
    const hits = [...given, ...noticed(row, r.wallet, who, { on: 'end', run: runId, lasted: ms }), ...noticed(row, r.wallet, who, { on: 'streak', days: streakOf(row.id, r.wallet, now), lasted: ms })]
    const place = leaderboard(row, utcDay(now), -1).findIndex((s) => s.wallet === r.wallet)
    const news = endedMeanwhile(row, r.wallet, r.started_at, now)
    return { accepted: true, ...(place < 0 ? {} : { rank: place + 1 }), ...(hits.length ? { hits } : {}), ...(news.length ? { news } : {}), ...fairEnd(row, session, runId, r.wallet, true, now, said.lost) }
  })
}

// ---- Bug reports ----------------------------------------------------------

/** Removes what differs between two sightings of the same bug: numbers, addresses, quoted values. */
const normalise = (text: string) => text.toLowerCase()
  .replace(/https?:\/\/\S+/g, '<url>')
  .replace(/(["'`])(?:(?!\1).){0,200}\1/g, '<value>')
  .replace(/0x[0-9a-f]+|\d+(\.\d+)?/g, '#')
  .replace(/\s+/g, ' ')
  .trim()

/** "at update (http://.../main.js:10:5)" becomes "update main.js". Line numbers move with every version. */
function topFrame(stack: string): string {
  const line = stack.split('\n').map((l) => l.trim()).find((l) => /^at |@/.test(l))
  if (!line) return ''
  const name = /^at (?:async )?([^\s(]+) \(/.exec(line)?.[1] ?? /^([^@\s]+)@/.exec(line)?.[1] ?? 'anonymous'
  const file = /([\w.-]+\.js)/.exec(line.slice(line.lastIndexOf('/') + 1))?.[1] ?? ''
  return `${name} ${file}`
}

export const bugSignature = (source: string, message: string, detail = '') =>
  createHash('sha256').update(`${source}\n${normalise(message)}\n${source === 'auto' ? topFrame(detail) : ''}`).digest('hex').slice(0, 32)

/** Text typed by strangers. Control characters go, line breaks stay. */
const clean = (text: string, max: number) => text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, max)

const MAX_OPEN_BUGS = 200

/** Keeps the wallet and the visitor behind a report. Two people are enough, so a crash that everybody has does not fill the table. */
function noteReporter(bugId: string, session: SessionRow) {
  if (bugIsCredible(bugId)) return
  for (const who of [session.wallet, session.visitor]) {
    if (who) run('INSERT OR IGNORE INTO bug_reports(bug_id, reporter, ts) VALUES(?,?,?)', bugId, who, Date.now())
  }
}

/**
 * Fixes are paid from the game's own money, so one person must not be able to order them.
 * A bug counts once two people reported it: two wallets that have played this game, or two
 * visitors on the same day. The two are never added up, because somebody who signs in is a
 * wallet and a visitor. Neither are two days, because the same person is a new visitor every day.
 * Two visitors are one person when the same wallet signed in as both, for example at home and on mobile data.
 */
export function bugIsCredible(bugId: string): boolean {
  // A visitor starts with its day and a dot. A wallet has no dot.
  const wallets = get<{ n: number }>(
    `SELECT COUNT(*) n FROM bug_reports r JOIN bugs b ON b.id = r.bug_id
     WHERE r.bug_id = ? AND instr(r.reporter, '.') = 0 AND EXISTS (SELECT 1 FROM runs WHERE game_id = b.game_id AND wallet = r.reporter)`, bugId)!.n
  return wallets >= 2 || get(
    `WITH visitors AS (SELECT reporter id, substr(reporter, 1, instr(reporter, '.')) day FROM bug_reports WHERE bug_id = ? AND instr(reporter, '.') > 0)
     SELECT 1 FROM visitors a JOIN visitors b ON b.day = a.day AND b.id > a.id
     WHERE NOT EXISTS (SELECT 1 FROM sessions x JOIN sessions y ON y.wallet = x.wallet WHERE x.visitor = a.id AND x.wallet IS NOT NULL AND y.visitor = b.id) LIMIT 1`, bugId) !== undefined
}

export function reportBug(row: GameRow, sessionId: string, source: 'auto' | 'player', rawMessage: string, rawDetail = ''): void {
  const session = sessionOf(row, sessionId)
  limit(`bugs:session:${sessionId}`, 12, DAY, 'Thanks, we have enough reports from this session.')
  const message = clean(rawMessage, 300)
  const detail = clean(rawDetail, 2000) || null
  if (message.length < 3) fail(400, 'invalid', 'Say what went wrong in a few words.')
  // It stands on the game page, next to a wallet button.
  if (source === 'player') checkWords([['This report', message]], reportProblem)
  // One broken game in one room is a crash on eight screens, and two of them would order a repair from the game's own money.
  if (session.room) return void console.error(`[room of ${row.slug} v${session.version_n}] ${redact(`${source}: ${message}\n${detail ?? ''}`).slice(0, 2000)}`)
  const signature = bugSignature(source, message, detail ?? '')
  const now = Date.now()
  tx(() => {
    if (source === 'auto' && !session.crashed) {
      run('UPDATE sessions SET crashed = 1 WHERE id = ?', sessionId)
      run('UPDATE versions SET crashed_sessions = crashed_sessions + 1 WHERE game_id = ? AND n = ?', row.id, session.version_n)
    }
    const known = get<{ id: string; status: string; fixed_in: number | null }>('SELECT id, status, fixed_in FROM bugs WHERE game_id = ? AND signature = ?', row.id, signature)
    if (known) {
      // Seen in the version that was meant to fix it, or later. Reports from people still on an old version do not count.
      const back = known.status === 'fixed' && session.version_n >= (known.fixed_in ?? 0)
      // Whoever saw it before the fix is no proof that it came back.
      if (back) run('DELETE FROM bug_reports WHERE bug_id = ?', known.id)
      if (back || known.status !== 'fixed') noteReporter(known.id, session)
      if (back) run(`UPDATE bugs SET count = count + 1, last_seen = ?, status = 'open', fixed_in = NULL, version_n = ?, message = ?, detail = ? WHERE id = ?`, now, session.version_n, message, detail, known.id)
      else run('UPDATE bugs SET count = count + 1, last_seen = ? WHERE id = ?', now, known.id)
      return
    }
    // A list this long already keeps the builder busy for days. More would only be somebody flooding it.
    if ((get<{ n: number }>(`SELECT COUNT(*) n FROM bugs WHERE game_id = ? AND status = 'open'`, row.id)?.n ?? 0) >= MAX_OPEN_BUGS) return
    const id = nanoid()
    run('INSERT INTO bugs(id, game_id, version_n, source, signature, message, detail, first_seen, last_seen) VALUES(?,?,?,?,?,?,?,?,?)',
      id, row.id, session.version_n, source, signature, message, detail, now, now)
    noteReporter(id, session)
  })
}
