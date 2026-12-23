import { createHash, createHmac, randomBytes } from 'node:crypto'
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { nanoid } from 'nanoid'
import { MAX_SCORE, widestScore } from '../bridge'
import type { PlayerState, PlaySession, RuleHit } from '../types'
import { CONNECTIONS, gameCsp } from './ai/shell'
import { versionDir, versionFile } from './ai/versions'
import { all, get, kvGet, kvSet, run, tx, type GameRow, type RoundRow } from './db'
import { dataPath, sessionSecret } from './env'
import { leaderboard } from './boards'
import { playerState } from './games'
import { fail, HttpError, logError } from './http'
import { economyOf, publishedManifest, settingsOf, utcDay } from './lookup'
import { inventoryOf, ownedBy, standingOf, streakOf, type Standing } from './players'
import { DAY, limit, SECOND } from './rate'
import { activeEvent, rulesOf, type EventRules } from './rounds'
import { dropHits, noticed, reportRule, scoringRules, settleHits, type RunRule } from './rulebook'
import { imageFile } from './uploads'

// ---- Game files -----------------------------------------------------------

// Nothing else is ever served, whatever a build folder contains.
const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
}

/**
 * Generated code is hostile until proven otherwise. The policy gives it an
 * opaque origin even when somebody opens a file directly, and leaves it nothing
 * to talk to except its own files, the engine and shared art. It goes on every
 * response, not only on the page.
 */
const gameHeaders = (origin: string, nonce = newNonce()): Record<string, string> => ({
  'Content-Security-Policy': gameCsp(origin, nonce),
  'Connection-Allowlist': CONNECTIONS,
  // The page has an opaque origin, so even its own files are cross-origin to it.
  'Access-Control-Allow-Origin': '*',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
})
const newNonce = () => randomBytes(16).toString('base64')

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

/**
 * The page a game runs in. main.js default-exports what defineGame() returned.
 * boot() reports problems in the game by itself, so only a missing engine is handled here.
 * The playtest uses the same page.
 */
export function gameHtml(origin: string, title: string, background: string, nonce: string): string {
  const imports = JSON.stringify({ imports: { '@coinop/engine': `${origin}/engine/v1/engine.js` } }).replace(/</g, '\\u003c')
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
</head>
<body>
<script type="module" nonce="${nonce}">
try {
  const { boot } = await import('@coinop/engine')
  boot(() => import('./main.js')).catch(() => {})
} catch (e) {
  parent.postMessage({ t: 'error', phase: 'load', message: 'The game engine did not load. ' + (e?.message ?? e), stack: String(e?.stack ?? '') }, '*')
  const note = document.createElement('p')
  note.id = 'stopped'
  note.textContent = 'The game could not be loaded. Check your connection and reload the page.'
  document.body.append(note)
}
</script>
</body>
</html>
`
}

// One path segment. No dots in front, no separators, no drive letters or alternate streams.
const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/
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

export async function servePlay(origin: string, gameId: string, version: string, parts: string[]): Promise<Response> {
  const n = Number(/^v?(\d{1,6})$/.exec(version)?.[1] ?? 0)
  const v = get<{ name: string }>(`SELECT g.name FROM versions v JOIN games g ON g.id = v.game_id WHERE v.game_id = ? AND v.n = ? AND v.status != 'rejected'`, gameId, n)
  if (!v) throw missing()
  if (parts.length === 1 && parts[0] === 'index.html') {
    const nonce = newNonce()
    const html = gameHtml(origin, v.name, publishedManifest(gameId, n).theme.fog, nonce)
    return new Response(html, { headers: { ...gameHeaders(origin, nonce), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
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
  const icon = (size: number) => ({ src: `${origin}/api/pwa/${row.slug}/icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any' })
  return {
    id: `/play/${row.slug}`,
    name: row.name,
    short_name: row.name.slice(0, 12).trim(),
    description: row.description,
    start_url: `/play/${row.slug}`,
    scope: `/play/${row.slug}`,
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
function visitorOf(address: string): string {
  const day = utcDay(Date.now()) / DAY
  let today = kvGet<{ day: number; key: string }>('visitor.key')
  if (today?.day !== day) {
    today = { day, key: randomBytes(32).toString('base64url') }
    kvSet('visitor.key', today)
  }
  return `${day}.${createHmac('sha256', `${sessionSecret()}.${today.key}`).update(address).digest('base64url').slice(0, 22)}`
}

/** `address` is where the request came from. Without it a signed-out visitor counts as nobody when they report a bug. */
export async function startSession(row: GameRow, wallet: string | null, address: string | null = null): Promise<PlaySession> {
  const version = row.version_n
  if (!version) fail(409, 'no_version', 'The first version of this game is still being published. Try again in a minute.')
  const player = await playerState(row, wallet)
  const id = nanoid(24)
  const now = Date.now()
  const event = activeEvent(row.id, now)
  tx(() => {
    run('INSERT INTO sessions(id, game_id, version_n, wallet, visitor, tier, boost, round_id, started_at, last_seen) VALUES(?,?,?,?,?,?,?,?,?,?)',
      id, row.id, version, wallet, address === null ? null : visitorOf(address), player.tier.id, player.tier.perks.scoreMultiplier, event?.id ?? null, now, now)
    run('UPDATE versions SET sessions = sessions + 1 WHERE game_id = ? AND n = ?', row.id, version)
  })
  const { dials, look, minutes } = settingsOf(row)
  const twist = event && twistOf(event)
  return { sessionId: id, version, player, settings: { dials: { ...dials, ...twist?.dials }, look: { ...look, ...twist?.look }, minutes } }
}

const twistOf = (event: RoundRow) => rulesOf<EventRules>(event).twist
const changesGame = (event: RoundRow | undefined) => event !== undefined && Object.keys({ ...twistOf(event).dials, ...twistOf(event).look }).length > 0

interface SessionRow { id: string; game_id: string; version_n: number; wallet: string | null; visitor: string | null; tier: string | null; boost: number; round_id: string | null; started_at: number; crashed: number }

function sessionOf(row: GameRow, sessionId: string): SessionRow {
  const s = get<SessionRow>('SELECT * FROM sessions WHERE id = ? AND game_id = ?', sessionId, row.id)
  if (!s || s.started_at < Date.now() - DAY) fail(404, 'no_session', 'This play session has ended. Reload the game to start a new one.')
  return s
}

/** Who somebody is right now, or without coins and groups when Solana does not answer. A run must not get lost over that. */
async function standing(row: GameRow, wallet: string | null): Promise<Standing> {
  return standingOf(row, wallet).catch((e: unknown) => {
    logError(`player of ${row.slug}`, e)
    return { balance: 0, tier: economyOf(row).tiers[0]!, groups: [] }
  })
}

/** reload: an event has started or ended since the game was opened, and the game plays differently now. */
export interface RunStarted { runId: string; reload: boolean }

export async function startRun(row: GameRow, sessionId: string, signedIn: string | null): Promise<RunStarted> {
  const now = Date.now()
  const session = sessionOf(row, sessionId)
  const wallet = session.wallet === signedIn ? signedIn : null
  const who = await standing(row, wallet)
  const id = nanoid(24)
  return tx(() => {
    const event = activeEvent(row.id, now)
    const before = session.round_id === (event?.id ?? null) ? undefined : session.round_id ? get<RoundRow>('SELECT * FROM rounds WHERE id = ?', session.round_id) : undefined
    const reload = session.round_id !== (event?.id ?? null) && (changesGame(event) || changesGame(before))
    // One run at a time, otherwise a spare one could be left open to collect playing time.
    run(`UPDATE runs SET ended_at = ?, reason = 'Replaced by a newer run.' WHERE session_id = ? AND ended_at IS NULL`, now, sessionId)
    // The same for what rules promised, over all windows of this player.
    if (wallet) dropHits('game_id = ? AND wallet = ?', row.id, wallet)
    // The game may have heard of a higher tier since it was opened, or not yet of a lower one.
    const boost = wallet ? Math.max(session.boost, who.tier.perks.scoreMultiplier) : session.boost
    run('INSERT INTO runs(id, session_id, game_id, wallet, boost, round_id, rules, started_at) VALUES(?,?,?,?,?,?,?,?)',
      id, sessionId, row.id, wallet, boost, reload ? null : event?.id ?? null, JSON.stringify(scoringRules(row, wallet, who)), now)
    run('UPDATE sessions SET runs = runs + 1, last_seen = ? WHERE id = ?', now, sessionId)
    return { runId: id, reload }
  })
}

interface RunRow { id: string; wallet: string | null; boost: number; rules: string; started_at: number; ended_at: number | null }

function openRun(sessionId: string, runId: string): RunRow {
  const r = get<RunRow>('SELECT * FROM runs WHERE id = ? AND session_id = ?', runId, sessionId)
  if (!r) fail(404, 'no_run', 'This run was never started. Start a new one.')
  if (r.ended_at !== null) fail(409, 'run_over', 'This run has already ended.')
  return r
}
/** The highest score a run can have reached by now. */
const reachOf = (row: GameRow, session: SessionRow, r: RunRow, now: number) =>
  widestScore(publishedManifest(row.id, session.version_n).scoring, JSON.parse(r.rules) as RunRule[], (now - r.started_at + NETWORK_SLACK) / 1000)

/** The game says that a rule came true in this run. See rulebook.ts for what that is worth. */
export async function ruleInRun(row: GameRow, sessionId: string, runId: string, ruleId: string): Promise<{ hits: RuleHit[] }> {
  const session = sessionOf(row, sessionId)
  const now = Date.now()
  const who = await standingOf(row, session.wallet)
  return tx(() => {
    const r = openRun(sessionId, runId)
    if (!r.wallet) fail(401, 'signed_out', 'Sign in before the run starts to keep what rules give you.')
    return { hits: reportRule(row, { id: r.id, wallet: r.wallet, startedAt: r.started_at, reach: reachOf(row, session, r, now) }, ruleId, who) }
  })
}

/** Enough for any honest run, too few to empty a wallet's shelf by accident or by script. */
const MAX_USES = 10

/** Takes one consumable out of a player's inventory for the run they are in. */
export async function consumeItem(row: GameRow, sessionId: string, runId: string, itemId: string): Promise<{ player: PlayerState }> {
  const session = sessionOf(row, sessionId)
  // Asked first, so nothing is used up when the balance cannot be read.
  const player = await playerState(row, session.wallet)
  return tx(() => {
    const r = openRun(sessionId, runId)
    if (!r.wallet) fail(401, 'signed_out', 'Sign in before the run starts to use your items.')
    const item = economyOf(row).items.find((i) => i.id === itemId)
    if (!item) fail(404, 'no_item', 'This item is no longer in the shop.')
    if (item.kind !== 'consumable') fail(409, 'not_consumable', `${item.name} is yours for good and is never used up.`)
    if (!ownedBy(row, r.wallet)[item.id]) fail(409, 'none_left', `You have no ${item.name} left.`)
    if (get<{ n: number }>('SELECT COUNT(*) n FROM item_uses WHERE run_id = ?', runId)!.n >= MAX_USES) fail(429, 'too_many_uses', `You can use up to ${MAX_USES} items in one run.`)
    run('INSERT INTO item_uses(run_id, game_id, wallet, item_id, created_at) VALUES(?,?,?,?,?)', runId, row.id, r.wallet, item.id, Date.now())
    return { player: { ...player, inventory: inventoryOf(row, r.wallet, player.tier.perks) } }
  })
}

/** hits: what rules gave for this run. */
export interface RunResult { accepted: boolean; reason?: string; rank?: number; hits?: RuleHit[] }
/** What the game says about its score: see "runEnd" in bridge.ts. Games built before there were rules only send the score. */
export interface RunReport { score: number; plain?: number; rules?: Record<string, number> }

const MIN_RUN = 5 * SECOND
/** The start of a run reaches us a moment late on a slow connection, so honest top scores need a little room. */
const NETWORK_SLACK = 2 * SECOND

/** A game rounds after every gain, so with many small gains a boost does less than it says. This is the least it does. */
const leastBoost = (boost: number) => Math.min(...Array.from({ length: 40 }, (_, i) => Math.round((i + 1) * boost) / (i + 1)))

/**
 * The score without the boosts of tiers, groups and items, and without what rules added that are not open to everybody.
 * The server knows the boost and which rules those are. What the game says about it can only make it lower.
 */
export function plainScore({ score, plain, rules = {} }: RunReport, boost: number, runRules: RunRule[]): number {
  if (plain === undefined) return Math.floor(score / boost)
  const added = (open: boolean) => runRules.filter((r) => r.open === open).reduce((n, r) => n + Math.max(rules[r.id] ?? 0, 0), 0)
  const open = Math.min(added(true), score)
  const own = Math.max(score - open - added(false), 0)
  return Math.min(Math.min(plain, Math.floor(own / leastBoost(boost))) + open, score)
}

/** What score items did to this run, by today's shop. */
function itemBoost(row: GameRow, runId: string): number {
  const items = economyOf(row).items
  return all<{ item_id: string }>('SELECT item_id FROM item_uses WHERE run_id = ?', runId).reduce((n, u) => {
    const item = items.find((i) => i.id === u.item_id)
    return item?.effect.key === 'score' ? n * Math.min(Math.max(item.effect.value, 1), 3) : n
  }, 1)
}

/**
 * The browser reports the score, so a determined cheat can still claim any value
 * inside the limits below. That is why prizes are a small capped share of the
 * treasury and need a minimum holding: faking scores has to cost something.
 */
export async function endRun(row: GameRow, sessionId: string, runId: string, said: RunReport): Promise<RunResult> {
  const session = sessionOf(row, sessionId)
  const now = Date.now()
  const { score } = said
  const who = await standing(row, session.wallet)
  return tx(() => {
    const r = get<RunRow>('SELECT * FROM runs WHERE id = ? AND session_id = ?', runId, sessionId)
    if (!r) fail(404, 'no_run', 'This run was never started. Start a new one.')
    if (r.ended_at !== null) return { accepted: false, reason: 'This run has already ended.' }
    const ms = now - r.started_at
    const reason = ms < MIN_RUN ? 'That run was too short to count.'
      : score > MAX_SCORE || score > reachOf(row, session, r, now) ? 'That score is higher than this game allows.'
        : r.wallet === null ? 'Sign in to get on the leaderboard.'
          : null
    run('UPDATE runs SET ended_at = ?, score = ?, plain = ?, accepted = ?, reason = ? WHERE id = ?',
      now, score, plainScore(said, r.boost * itemBoost(row, runId), JSON.parse(r.rules) as RunRule[]), reason ? 0 : 1, reason, runId)
    run('UPDATE sessions SET last_seen = ? WHERE id = ?', now, sessionId)
    const given = settleHits(row, runId, !reason, ms)
    if (reason || !r.wallet) return { accepted: false, reason: reason! }
    const hits = [...given, ...noticed(row, r.wallet, who, { on: 'end', run: runId, lasted: ms }), ...noticed(row, r.wallet, who, { on: 'streak', days: streakOf(row.id, r.wallet, now), lasted: ms })]
    const place = leaderboard(row, utcDay(now), -1).findIndex((s) => s.wallet === r.wallet)
    return { accepted: true, ...(place < 0 ? {} : { rank: place + 1 }), ...(hits.length ? { hits } : {}) }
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
