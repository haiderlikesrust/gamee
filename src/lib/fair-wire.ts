import { TAPE_BYTES, type Played } from './bridge'

// What the page and the server say to each other about fair play: seeds, seals, tapes, and
// prizes that somebody looks at first. The rules themselves are in fair.ts and proofs.ts, what is
// behind them in docs/FAIR-PLAY.md. Both sides import this file and nobody copies it.
//
// THE PAGE, STEP BY STEP
//
//  1. Every time it loads the game into the frame it makes a new visit: newVisit(). `nth` starts at 0 and goes up by one
//     with every "runStart" of the game, also for runs that are never sent to the server.
//  2. "play": somebody pressed Play, and the game waits. POST run {action:'seed', sessionId, visit, nth: the run that is about
//     to begin}. The answer has `seed`. It posts {t:'seed', seed}, and the run begins. Nobody can know a seed before that.
//     Without an answer after SEED_WITHIN it posts a seed of its own and says that this run cannot win.
//     Where no run can win, because nobody is signed in, or PlaySession.fair is missing, or this is the creator, it posts
//     one of its own at once and asks nobody.
//  3. "runStart": POST run {action:'start', sessionId, visit, nth, seed}. seed is the one it posted, whoever made it.
//  4. "seal", every 20 seconds, when the game is stopped and when it goes on: POST seal {sessionId, seed, ...seal}, one after the
//     other, each until there is an answer. The last one comes with "runEnd". The answer has `luck`, a fresh number or null.
//     It posts {t:'luck', n, v} when the run still goes on. From there on everything that is chance in the run depends on it.
//     Only for seeds of the server. The game goes on in any case and waits for nothing.
//  5. "runEnd": POST run {action:'end', ..., played}.
//  6. "tape": TapeBox puts the pieces together. One whole tape belongs to the run that ended last. The page keeps all of a
//     visit, by nth, in memory only.
//  7. The answer to 'end' can have `tape`, a TapeAsk: send() every tape that wanted() names, one after the other, PUT to
//     tapeUrl(). Without waiting for the player, and with keepalive when it is smaller than KEEPALIVE. While it still has
//     tapes that nobody asked for it asks every ASK_EVERY ms: GET tapeUrl() with nth 0. A run can come onto a paid place later.
//  8. It loads the game anew, never during a run: when another wallet signed in or somebody signed out, when the visit
//     is older than VISIT.minutes, after VISIT.runs runs, and when a run ended and no tape came within TAPE_WITHIN ms.
//     A tape is one visit of one wallet from its beginning. With a hole in it nobody can play it again.
//  9. Signed out nothing of this is needed but step 2.

// ---- Seeds and seals --------------------------------------------------------------------

/** From 1 to 2^32 - 1. */
export const isSeed = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 0xffffffff
/** For a run that cannot win. */
export const ownSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]! || 1
/** Milliseconds in which the server has to answer whoever pressed Play. */
export const SEED_WITHIN = 5000
export const NO_SEED_LINE = 'We could not reach our server, so this run cannot win a prize. The next one can.'
export const UNKNOWN_LINE = 'We are not sure who is playing, so this run cannot win a prize. Load this page again to play for prizes.'
/** What POST seal answers. */
export interface SealAnswer { luck: number | null }
/** Null for anything that is not one, so an old server or a broken answer never stops a game. */
export const readLuck = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffffff ? v : null)

// ---- Visits ---------------------------------------------------------------------------

/** One load of the game in the frame, with all its runs. */
export const VISIT = { minutes: 30, runs: 40 } as const
export const isVisit = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{16,32}$/.test(v)
export const newVisit = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]).join('')

/** What POST run gets on top of what it had. */
export interface StartFair { visit: string; nth: number; /** The one the page posted. Null: it posted none. */ seed: number | null }
export interface EndFair {
  played: Played
  /**
   * Milliseconds that went by on a clock on the wall and are not on the tape: the phone slept during a call, or the end of
   * the run could not be sent at once. The page measures both, see late.ts.
   */
  lost?: number
}
/** What the answer to the end of a run has on top. */
export interface FairAnswer { tape?: TapeAsk | null }

// ---- Tapes ----------------------------------------------------------------------------

/** The server wants the tapes of a visit, from the first run to this one. */
export interface TapeAsk {
  visit: string
  /** The run that stands on a paid place, or gave coins. */
  upTo: number
  /** Tapes the server already has, by nth. */
  have: number[]
  /** Time of the server after which it takes them no more. Later is too late to be paid at once, but still helps whoever looks. */
  by: number
}
export function readAsk(v: unknown): TapeAsk | null {
  const a = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>
  if (!isVisit(a.visit) || !isNth(a.upTo) || typeof a.by !== 'number' || !Array.isArray(a.have)) return null
  return { visit: a.visit, upTo: a.upTo, have: a.have.filter(isNth), by: a.by }
}
const isNth = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000

/** Which tapes to send, in this order. kept: those the page has of this visit. */
export const wanted = (ask: TapeAsk, visit: string, kept: Iterable<number>) =>
  ask.visit === visit ? [...kept].filter((n) => n <= ask.upTo && !ask.have.includes(n)).sort((a, b) => a - b) : []

/** PUT with the bytes as they came from TapeBox, type application/octet-stream. The answer is TapeSent. GET with nth 0 only asks: TapeSent too. */
export const tapeUrl = (coin: string, sessionId: string, visit: string, nth: number) => `/api/games/${coin}/tape?${new URLSearchParams({ session: sessionId, visit, nth: String(nth) })}`
export interface TapeSent { /** What is still missing. null: nothing. */ tape: TapeAsk | null }
/**
 * Refusals the page can meet, as `code`. After any of them it does not send this tape again. Only 429 and 5xx mean later.
 * not_asked: this run is on no paid place any more. have_it: this one is here. too_large. full: no room for tapes now.
 */
export const TAPE_CODES = ['not_asked', 'have_it', 'too_large', 'full', 'no_run'] as const

export const LARGEST_TAPE = TAPE_BYTES
/** Bytes that a browser still sends while the page closes. */
export const KEEPALIVE = 60_000
/** Milliseconds between two questions, and how long a tape may take after "runEnd". */
export const ASK_EVERY = 60_000, TAPE_WITHIN = 4000

export function readTapeQuery(q: URLSearchParams): { session: string; visit: string; nth: number } | null {
  const session = q.get('session') ?? '', visit = q.get('visit'), nth = Number(q.get('nth'))
  return /^[A-Za-z0-9_-]{1,40}$/.test(session) && isVisit(visit) && (nth === 0 || isNth(nth)) ? { session, visit, nth } : null
}

// ---- What a player reads about a run that did not count -----------------------------------

/**
 * A run that would have won and did not come out the same on our side, or could not be played again in time. In EarnedIn.back
 * for 30 days after the last thing that happened to it. coins: what it would have won, or what was paid.
 */
export interface PrizeBack { text: string; coins: number; at: number; /** open: a person looks at it. */ state: 'open' | 'paid' | 'no' | 'over'; line: string }
/** Nobody is blamed in here, because about three honest runs in a hundred come out differently. {amount}: "1,200 COIN". {went}: one of WENT. */
export const RUN_LINES = {
  other: 'We played this run again and got another score. That can be our own mistake. {went} A person looks at your run, and if it is right you get up to {amount} from the prize pot. You need to do nothing.',
  none: 'The recording of this run did not reach us, so we could not play it again. {went} A person looks at it. Next time leave the page open for a minute after your run.',
  late: 'So many runs came in at once that we did not get to yours in time. That is our fault. {went} We still check it, and if it is right you can be paid from the prize pot.',
  clock: 'The connection was gone for too long during this run, or the game stood still, so we could not follow it. {went} A person looks at it.',
  lost: 'We lost the recording of this run on our side. That is our fault. {went} A person looks at it.',
  fits: 'The recording of this run does not fit what we know about it. That can be our own mistake. {went} A person looks at it, and if it is right you get up to {amount} from the prize pot.',
  copy: 'In another run of this game the same keys were pressed at the same moments. That can be our own mistake. {went} A person looks at your run, and if it is right you get up to {amount} from the prize pot.',
  same: 'We played this run again and got the same score, but too late for its prize. {went} A person can now pay you up to {amount} from the prize pot. You need to do nothing.',
  paid: 'We looked at your run. {amount} are on their way.',
  sent: 'We looked at your run and sent you {amount}.',
  no: 'We looked at this run and could not confirm it, so it was not paid. Write to us if you think that is wrong.',
  over: 'Nobody on our side got to this run within 30 days, so it was not paid. That is our fault. Write to us.',
} as const
export const WENT = { on: 'The prize went to the next places.', stayed: 'Its prize stayed in the pot.', rules: 'These coins were left out of the payment.' } as const
/** Beside a run of the player on a board, as soon as it stands on it no more. */
export const OFF_LINES = {
  none: 'The recording of this run has not reached us, so it has no place yet. Leave the page open, and it is sent by itself.',
  other: 'We played this run again and got another score, so it has no place. That can be our own mistake. If it would have won, a person looks at it.',
  clock: 'The connection was gone for too long during this run, or the game stood still, so we could not follow it, and it has no place. If it would have won, a person looks at it.',
  fits: 'The recording of this run does not fit what we know about it, so it has no place. That can be our own mistake. If it would have won, a person looks at it.',
} as const

/** For the studio and the admin page, when a version does not come out the same twice. VersionView.byHand says it. */
export const BY_HAND_LINE = 'A run of this version does not come out the same when we play it again. So nobody wins with it at once: a person looks at each winner first. The AI has it on its list.'

/** The switch in a contest or an event: `holdCap` in Contest and CupInput. Left out means off. The line for players comes ready in ContestView.holdLine. */
export const HOLD_OPTION = { title: 'A prize is at most 20 times what the winner holds', line: 'Players read it beside the prize. What is above the limit goes to the other winners.' } as const

// ---- The admin page ------------------------------------------------------------------------

/** Most lines one round makes. Somebody can come with hundreds of wallets, and an honest player among them needs his line too. */
export const ROUND_LINES = 500
/** The page of the owner counts and closes at most this many lines at once, or a flood of weeks would stop the site while it counts. */
export const COUNTED_LINES = 5000

/** GET /api/admin/fair answers FairView. So does POST, after it did what FairOrder says. */
export interface DoubtView {
  id: string
  game: { id: string; slug: string; mint: string; name: string; symbol: string }
  version: number
  wallet: string
  /** "Best of the hour, place 2" or "Coins from rules". */
  text: string
  /** What the run would have won. now: what the pot can pay of it at this moment, after everything that others were promised. */
  coins: number
  usd: number
  now: number
  /** The best run it was won with. null for coins from rules. */
  score: number | null
  /** What our side got, when it could play the run again. */
  ours: number | null
  /** Why it was not paid, strongest first, in sentences. */
  reasons: string[]
  /** Other things worth knowing that decide nothing: a new wallet, the same connection. */
  notes: string[]
  /** What came out when we played it after all. null: not played again yet, or it never can be. */
  came: 'same' | 'other' | null
  /** What we have of the visit. minutes: how long somebody played. */
  tape: { kb: number; minutes: number; runs: number } | null
  /** Runs of this version we played again, and how many differed. */
  differs: { runs: number; other: number }
  at: number
  /** After that the line is closed, and nothing is paid. */
  until: number
}
export interface FairGame {
  game: DoubtView['game']
  version: number
  runs: number
  other: number
  /** The same by players: how many we looked at, and of how many a run differed. One player can send many odd runs. */
  players: number
  differing: number
  /** Of those whose runs differ: players with not one run in this game that came out the same. Many of them can be one person. */
  never: number
  /** Our own test of this version: it came out the same, or not. null: not tested yet. */
  tested: boolean | null
  /** More than a fifth of the players differ, or our own test of this version did: the game is at fault, and one press pays those on the list. */
  atFault: boolean
  /** Runs on the list that nothing speaks against but another score, and their coins. That can be the game. */
  waiting: number
  coins: number
  /** Runs on the list for something no game is to blame for: no tape, a tape that does not fit, the presses of another player. */
  others: number
  /**
   * Runs of wallets that have never shown us a real one in this game. One press closes them all. Those with another score are
   * only in it when our own test of the version is fine and there is a whole crowd of them.
   */
  unproven: { runs: number; wallets: number; coins: number }
}
export interface FairView {
  /** Those that came out the same after all first, then the oldest. Only the first hundred. total: all that are open. */
  doubts: DoubtView[]
  total: number
  /** Runs that would have won and got no line, because one round had more than ROUND_LINES of them. */
  more: number
  /** Games with runs on the list, or at fault. Counted in the first COUNTED_LINES lines, and an order for a whole game is about these. */
  games: FairGame[]
  /** Runs that came out the same after all, by game. One press pays them. */
  same: { game: DoubtView['game']; runs: number; coins: number }[]
  /** Rounds that are over and wait until their places are proved. since: when the oldest of them ended. */
  rounds: { waiting: number; since: number | null }
  /** Tapes on the disk, and runs that wait to be played again. */
  tapes: { count: number; mb: number; mostMb: number }
  queue: { waiting: number; /** Why nothing is played again right now, or null. */ trouble: string | null }
  /** Only in the answer to an order to pay. left: those that the pot cannot pay in full right now. They stay on the list. */
  done?: { paid: number; left: number }
}
/**
 * pay: a new payment out of the pot, with at most what the pot can pay now. no: it is closed. paySame: everything of this
 * game that came out the same after all. payGame: everything of this version that only another score speaks against.
 * noGame: everything of it is closed that nothing speaks for, see FairGame.unproven.
 */
export type FairOrder = { do: 'pay' | 'no'; id: string } | { do: 'paySame'; game: string } | { do: 'payGame' | 'noGame'; game: string; version: number }
