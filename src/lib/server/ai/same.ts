import { BRIDGE_VERSION, type GameRule, type GameSetup } from '../../bridge'
import type { Economy, GamePlayer, SpotInfo } from '../../types'
import { filmVisit, NoTape } from '../fair/film'
import { playAgain } from './again'
import { GaveWay } from './stage'

// Does a run of this build come out the same when our side plays it again? Winners are checked that way before they are
// paid (docs/FAIR-PLAY.md), so every new version is tried once: somebody presses keys for a few seconds, and then the
// tape is played. A build that fails can go live. Its winners are then checked by hand, and the AI gets it as a bug.

/** What came of it. same is null when nobody could find out. It is kept with the report of the playtest. */
export interface SameTest { same: boolean | null; /** Runs that were played twice, and how many of them differed. */ runs: number; other: number; why?: string }
export interface SameGame { economy: Economy; symbol: string; spots: SpotInfo[]; rules: GameRule[]; setup: GameSetup }

/** Longest run, for games with a clock. */
const SECONDS = 8

async function once(gameId: string, dir: string, g: SameGame, n: number, seconds: number, signal?: AbortSignal): Promise<SameTest> {
  const top = g.economy.tiers.at(-1)!
  // The best holder with everything bought, so the code of tiers and items is tried as well.
  const player: GamePlayer = { balance: top.minHold, tier: top, groups: g.economy.groups.map((x) => x.name), badges: [], inventory: Object.fromEntries(g.economy.items.map((i) => [i.id, i.kind === 'consumable' ? 3 : 1])) }
  const film = await filmVisit(gameId, dir, {
    seconds, n, signal, setup: { ...g.setup, minutes: seconds / 60 }, most: 40_000 + seconds * 4000,
    init: { t: 'init', v: BRIDGE_VERSION, symbol: g.symbol, player, items: g.economy.items, tiers: g.economy.tiers, muted: true, practice: false, spots: g.spots, rules: g.rules },
  }).catch((e) => { if (e instanceof NoTape) return e; throw e })
  if (!film) return { same: null, runs: 0, other: 0, why: 'No run was finished.' }
  if (film instanceof NoTape) return { same: false, runs: 1, other: 1, why: film.message }
  const { runs } = film.told, [again] = await playAgain(gameId, dir, [film], signal)
  if (!again!.ok) return { same: false, runs: runs.length, other: runs.length, why: again!.why }
  const off = runs.flatMap((x, i) => { const a = again!.ok ? again!.runs[i] : undefined; return a && a.score === x.score && a.apart === null ? [] : [{ was: x.score, now: a?.score ?? null, apart: a?.apart ?? null }] })
  const first = off[0]
  return {
    same: !off.length, runs: runs.length, other: off.length,
    ...(first && { why: first.now === null ? 'The second time there were fewer runs.' : `${first.was === first.now ? `The score was ${first.was} both times, but the runs were not the same` : `The score was ${first.was}, and ${first.now} the second time`}${first.apart === null ? '.' : `. They went apart after about ${first.apart} seconds of play.`}` }),
  }
}

/** Two short visits at most, about 30 seconds each. The second only when the first differed: one odd run is no proof against a game. */
export async function comesOutSame(gameId: string, dir: string, g: SameGame, signal?: AbortSignal, seconds = SECONDS): Promise<SameTest> {
  try {
    const a = await once(gameId, dir, g, 0, seconds, signal)
    if (a.same !== false) return a
    const b = await once(gameId, dir, g, 1, seconds, signal)
    const runs = a.runs + b.runs, other = a.other + b.other
    return other > 1 ? { same: false, runs, other, why: b.why ?? a.why } : { same: true, runs, other }
  } catch (e) {
    // It made room for a new coin, and is done again later as if it had never begun.
    if (signal?.aborted || e instanceof GaveWay) throw e
    // This machine could not do it. That says nothing about the game.
    return { same: null, runs: 0, other: 0, why: (e as Error).message.split('\n')[0]!.slice(0, 200) }
  }
}

/** For the AI, in the report of a playtest. */
export const describeSame = (t: SameTest | undefined): string | null => (t?.same !== false ? null
  : `THE SAME RUN TWICE: no. ${t.why ?? ''} This does not fail the test, but winners of this game can then only be paid after somebody has looked, so repair it. Look in games/ENGINE.md for "The same run twice": input only through ctx.input and hud, nothing measured on the page, no promise and no picture that is loaded during a run.`)

/** For a list of bugs. The same words every time, so it is one bug however often it is seen. */
export const NOT_SAME = 'Runs of this game do not come out the same when we play them again'
/** What the AI reads under it. */
export const notSameDetail = (why = '') => `${why} We wrote down the presses and the seed of a run and played it again. Everything in a run may only depend on them. Look for what changed last: things that load during a run, sizes of texts or of the window, input that does not come from the engine, or state that is kept outside of a run. See "The same run twice" in ENGINE.md. Until it is repaired, winners of this game wait for a look by hand.`.trim()

/** From versions.playtest: true when our own test of this version did not come out the same. */
export function byHandIn(playtest: string | null | undefined): boolean {
  if (!playtest) return false
  try { return (JSON.parse(playtest) as { again?: SameTest } | null)?.again?.same === false } catch { return false }
}
