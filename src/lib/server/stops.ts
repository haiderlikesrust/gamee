import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
// Loads .env.local, where DATA_DIR stands.
import './env'

// The switches the owner of the site can throw by hand. Each one is a small file in <DATA_DIR>/stop. While the file is
// there, that part stands still. No database and no running site is needed for it, so it works when everything else is
// broken, and somebody who cannot run a command can still make or delete the file. The site and the worker look at it
// right before each action. This module must not import db.ts, directly or through something else.

export const STOPS = ['payouts', 'launches', 'building', 'packs', 'matches', 'chat'] as const
export type StopId = (typeof STOPS)[number]

/** For the commands, the admin page and docs/EMERGENCY.md. */
export const STOP_INFO: Record<StopId, { name: string; stops: string; goesOn: string }> = {
  payouts: {
    name: 'Payouts',
    stops: 'No money leaves a game treasury: no prizes, no burning, no buying of coins, no money for building.',
    goesOn: 'Fees still come in, contests still run, and what players have won stays written down. It is paid after "go".',
  },
  launches: {
    name: 'Launches',
    stops: 'Nobody can start a new coin.',
    goesOn: 'Coins that exist are not touched. A launch that somebody has just signed still finishes, because it is paid.',
  },
  building: {
    name: 'Building',
    stops: 'The AI starts no new work and stops in the middle of what it does, after the request that is already paid.',
    goesOn: 'Games stay online as they are. Work that was cut off goes on where it was after "go".',
  },
  packs: {
    name: 'Card packs',
    stops: 'Nobody can order a new pack or swap for one.',
    goesOn: 'Packs that are paid already are still opened and followed.',
  },
  matches: {
    name: 'Matches',
    stops: 'Matches with others bring nothing: no points, no wins, no coins. What was set aside for one that runs goes back into its pot.',
    goesOn: 'People can still play together for fun. Runs alone count as always, and prizes that are won already are paid.',
  },
  chat: {
    name: 'Chat',
    stops: 'Nobody can write to others any more, in any game. It takes a few seconds.',
    goesOn: 'Lobbies and matches go on. Lines that were reported stay on the admin page.',
  },
}

/** What no switch here can stop. */
export const NEVER_STOPS = 'Trading goes on whatever you do, because it happens on pump.fun and not here. Playing goes on as long as the site is up.'

/** Read without env(), which refuses to work with a broken configuration. Stopping has to work then too. */
export const stopFolder = () => path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.DATA_DIR?.trim() || './data', 'stop')
const fileOf = (id: StopId) => path.join(stopFolder(), id)

/** Since when, in milliseconds. Null while it is running. A folder that cannot be read counts as stopped. */
export function stoppedSince(id: StopId): number | null {
  try {
    return statSync(/* turbopackIgnore: true */ fileOf(id)).mtimeMs
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException
    return code === 'ENOENT' || code === 'ENOTDIR' ? null : Date.now()
  }
}
export const stopped = (id: StopId): boolean => stoppedSince(id) !== null

export interface StopState { id: StopId; since: number | null; /** Whether the admin page may let it go on. */ byPage: boolean }
export const stopStates = (): StopState[] => STOPS.map((id) => ({ id, since: stoppedSince(id), byPage: !stopped(id) || stoppedByPage(id) }))

/** How the admin page signs a file. What somebody stopped at the server, by a command or with a file made by hand, only goes on there. */
export const BY_PAGE = 'the admin page'
export function stoppedByPage(id: StopId): boolean {
  try { return readFileSync(/* turbopackIgnore: true */ fileOf(id), 'utf8').startsWith(`${STOP_INFO[id].name} stopped by ${BY_PAGE},`) } catch { return false }
}

/** who: written into the file for whoever finds it. */
export function stop(id: StopId, who: string): void {
  // Somebody at the server takes a stop over that the page made, and never the other way round.
  if (stopped(id) && (who.startsWith(BY_PAGE) || !stoppedByPage(id))) return
  mkdirSync(stopFolder(), { recursive: true })
  writeFileSync(fileOf(id), `${STOP_INFO[id].name} stopped by ${who} on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.\n${STOP_INFO[id].stops}\nTo go on: npm run go -- ${id}\nDeleting this file does the same.\n`)
}

export const go = (id: StopId): void => rmSync(fileOf(id), { force: true, recursive: true })

let alsoHeld: () => string | null = () => null
/** db.ts adds the second reason: a database that came back from a copy. It is told this way round because nothing here may need a database. */
export const holdPayoutsWhile = (why: () => string | null) => { alsoHeld = why }

/**
 * Why no treasury may pay right now although the settings allow it, as a sentence, or null when it may.
 * Every way out of a treasury asks this right before it sends: rounds.ts, treasury.ts and both chain adapters.
 * What is owed stays written down and is paid later, so nothing that is refused for this reason may be given up.
 */
export function payoutsHeld(): string | null {
  if (stopped('payouts')) return 'The owner of this site has paused payouts.'
  try { return alsoHeld() } catch { return 'The database of this site cannot be read right now.' }
}
