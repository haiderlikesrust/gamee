import { partText } from '../step-text'
import { TEMPLATES, type GameCard, type TemplateId } from '../types'
import { templatesOnDisk } from './ai/templates'
import { all, get } from './db'
import { earningOf } from '../explore'
import { listGames, liveCards } from './explore'
import { DAY } from './rate'
import { siteStats } from './stats'

// What happens on the whole site, for the home page. Everything here is read from what
// games already wrote down. Nothing is made up for a quiet day.

export type ActivityKind = 'launched' | 'building' | 'built' | 'fixed' | 'won' | 'event' | 'burned' | 'bonded' | 'score'
export interface Activity {
  id: string
  ts: number
  kind: ActivityKind
  /** One sentence. The name of the game stands next to it, so it is not in here. */
  text: string
  game: Pick<GameCard, 'slug' | 'mint' | 'name' | 'symbol' | 'logo'>
}

interface Row { id: number; ts: number; type: string; level: string; message: string; job_kind: string | null; milestone: string | null; job_status: string | null; slug: string; mint: string; name: string; symbol: string; logo: string }

/** The first sentence, so a line stays a line. A price like 1.5 does not end it. */
const first = (text: string) => /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text

function told(r: Row): { kind: ActivityKind; text: string } | null {
  switch (r.type) {
    case 'launch': return r.level === 'good' ? { kind: 'launched', text: 'A new coin with a game to play.' } : null
    case 'build_started': return r.job_status === 'running' ? { kind: 'building', text: r.job_kind === 'autofix' ? 'The AI is fixing a bug.' : r.job_kind === 'request' ? 'The AI is making a change for the creator.' : `The AI is building ${partText(r.milestone)}.` } : null
    case 'published':
      // The version a game launches with is not news of its own.
      return r.job_kind === null ? null : r.job_kind === 'autofix' ? { kind: 'fixed', text: 'The AI fixed a bug.' }
        : { kind: 'built', text: r.job_kind === 'request' ? 'A change the creator asked for is in.' : `The AI finished ${partText(r.milestone)}.` }
    case 'round': return r.level === 'good' ? { kind: / has started\./.test(r.message) ? 'event' : 'won', text: first(r.message) } : null
    case 'burn': return { kind: 'burned', text: r.message }
    case 'bonded': return { kind: 'bonded', text: 'The coin bonded. It trades on the open market now, and nobody can take the money out of its pool.' }
    default: return null
  }
}

/** Somebody at the top of a board today. */
function topScores(now: number): Activity[] {
  return all<{ id: string; ts: number; score: number } & Activity['game']>(
    // Next to MAX, SQLite takes the other columns from the row that has it.
    `SELECT r.id, r.ended_at ts, MAX(r.score) score, g.slug, g.mint, g.name, g.symbol, g.logo FROM runs r JOIN games g ON g.id = r.game_id
     WHERE g.status = 'live' AND g.off_at IS NULL AND r.accepted = 1 AND r.score > 0 AND r.ended_at > ?
     GROUP BY r.game_id ORDER BY ts DESC LIMIT 4`, now - DAY)
    .map(({ id, ts, score, ...game }) => ({ id: `run-${id}`, ts, kind: 'score', text: `Best score of the day: ${score.toLocaleString('en-US')}.`, game: { ...game } }))
}

/** The newest things that happened, newest first. Two lines at most from one game and two of one kind, so a busy game does not fill it. */
export function latest(limit = 10): Activity[] {
  // CROSS JOIN: from the newest event back, instead of through all games.
  const rows = all<Row>(
    `SELECT e.id, e.ts, e.type, e.level, e.message, j.kind job_kind, j.milestone, j.status job_status, g.slug, g.mint, g.name, g.symbol, g.logo
     FROM events e CROSS JOIN games g ON g.id = e.game_id LEFT JOIN jobs j ON j.id = e.job_id
     WHERE g.status = 'live' AND g.off_at IS NULL AND e.type IN ('launch','build_started','published','round','burn','bonded') ORDER BY e.id DESC LIMIT 300`)
  const news = rows.flatMap((r): Activity[] => {
    const t = told(r)
    return t ? [{ id: `event-${r.id}`, ts: r.ts, ...t, game: { slug: r.slug, mint: r.mint, name: r.name, symbol: r.symbol, logo: r.logo } }] : []
  })
  const count = new Map<string, number>()
  const free = (key: string) => (count.get(key) ?? 0) < 2
  return [...news, ...topScores(Date.now())].sort((a, b) => b.ts - a.ts).filter(({ kind, game }) => {
    if (!free(kind) || !free(game.slug)) return false
    for (const key of [kind, game.slug]) count.set(key, (count.get(key) ?? 0) + 1)
    return true
  }).slice(0, limit)
}

/** The site in numbers. prizesUsd is what players have been paid so far, at the price of today. */
export interface Pulse { games: number; players: number; building: number; prizesUsd: number }

export async function pulse(): Promise<Pulse> {
  return {
    games: get<{ n: number }>(`SELECT COUNT(*) n FROM games WHERE status = 'live' AND off_at IS NULL`)!.n,
    players: get<{ n: number }>('SELECT COUNT(DISTINCT COALESCE(wallet, visitor, id)) n FROM sessions WHERE started_at > ? AND runs > 0 AND room <> 2', Date.now() - DAY)!.n,
    building: get<{ n: number }>(`SELECT COUNT(*) n FROM jobs WHERE status = 'running'`)!.n,
    // The worker adds this up once a minute. Over every prize there ever was it would keep the site busy for a second.
    prizesUsd: (await siteStats('all')).earned.total,
  }
}

let kept: { until: number; what: { latest: Activity[]; pulse: Pulse } } | undefined
/** Both for the home page. On a large site they take a while, and then everybody gets the same ones for ten seconds. */
export async function lately(): Promise<{ latest: Activity[]; pulse: Pulse }> {
  if (kept && Date.now() < kept.until) return kept.what
  const from = performance.now()
  const what = { latest: latest(), pulse: await pulse() }
  kept = performance.now() - from > 50 ? { until: Date.now() + 10_000, what } : undefined
  return what
}

/** A kind of game that can be built today. */
export interface Kind { id: TemplateId; name: string; blurb: string; /** The picture of the template. The games on the site have pictures of their own. */ cover: string; games: number }

export function kinds(): Kind[] {
  const live = new Map<TemplateId, number>()
  for (const g of liveCards()) live.set(g.template, (live.get(g.template) ?? 0) + 1)
  return templatesOnDisk().map((id) => ({ id, name: TEMPLATES[id].name, blurb: TEMPLATES[id].blurb, cover: TEMPLATES[id].cover, games: live.get(id) ?? 0 }))
}

/** What stands large at the top: the site's own coin, an event that is on, then games where something can be earned, and among those the ones most people play. Only games that can be opened, so a coin without a game is never here. */
export function featured(limit = 5): GameCard[] {
  const played = listGames({ sort: 'played' }).filter((g) => g.versionN !== null)
  const rank = (g: GameCard) => (g.prize?.event ? 2 : earningOf(g) ? 1 : 0)
  return played.sort((a, b) => Number(b.platform) - Number(a.platform) || rank(b) - rank(a)).slice(0, limit)
}

/** The newest coins in full rows of three, without those that stand at the top of the page already, as long as there are enough others. The site's own coin is among them while it has no game, because then it is not at the top. */
export function justLaunched(top: GameCard[]): GameCard[] {
  const newest = listGames({ sort: 'new', limit: 12 })
  const others = newest.filter((g) => !(g.platform && g.hasGame) && !top.some((t) => t.id === g.id))
  return others.length >= 3 ? others.slice(0, others.length >= 6 ? 6 : 3) : newest.slice(0, 3)
}
