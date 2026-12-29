import { chain } from './chain'
import { REHEARSALS, noteOf, noteRehearsal, type Rehearsal } from './chain/rehearsal'
import { get, type GameRow } from './db'
import { gameRef } from './lookup'
import { MINUTE } from './rate'

// Notices when pump.fun changes what it asks of a transaction, before people do. One small question to the network at a time.

/** How often each of the three is tried, and how often one that failed. */
const EVERY = 6 * MINUTE, AGAIN = MINUTE

/** The newest coin of this site that has moved to its open market. Before there is one, nobody trades there. */
const moved = (what: Rehearsal) => get<GameRow>(`SELECT * FROM games WHERE status = 'live' AND config IS NULL AND graduated_at IS NOT NULL ${what === 'claim' ? `AND origin = 'launched'` : ''} ORDER BY graduated_at DESC LIMIT 1`)

/** Only for the worker, about twice a minute. Tries the one that waits longest, if it is time. Returns a line for the log when something is new. */
export async function rehearseNext(now = Date.now()): Promise<string | null> {
  const due = REHEARSALS.map((what) => ({ what, note: noteOf(what), row: what === 'curve' ? undefined : moved(what) }))
    // An answer from later than now is from a clock that was wrong.
    .filter(({ what, note, row }) => (what === 'curve' || row) && (!note || note.at > now || now - note.at >= (note.trouble ? AGAIN : EVERY)))
    .sort((a, b) => (a.note?.at ?? 0) - (b.note?.at ?? 0))[0]
  if (!due) return null
  const r = await chain().rehearse(due.what, due.row && gameRef(due.row))
  // Nothing to try, like a claim without fees. It counts as looked at, and what was wrong before stays wrong.
  if (!r) { noteRehearsal(due.what, { ok: null, why: '' }, now); return null }
  if (!noteRehearsal(due.what, r, now)) return null
  const where = due.what === 'curve' ? 'on the curve' : 'on PumpSwap'
  return r.ok === false ? `${r.step} ${where} would fail now: ${r.why}.${r.changed ? ' pump.fun changed something, so nobody is asked to sign this until it works again.' : ''} Nothing was moved.` : `${due.what === 'claim' ? 'claims' : 'trades'} ${where} work again`
}
