import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { cannotGoBack } from '../../director'
import { readEconomy } from '../../rules'
import { dropBuilt } from '../brief'
import { addEvent, all, booksHeld, get, kvGet, kvSet, run, tx, type GameRow } from '../db'
import { note } from '../diary'
import { activeJob, withPlan } from '../direct'
import { fail, logError } from '../http'
import { gameById, mustOwn } from '../lookup'
import { DAY } from '../rate'
import { savedAfter } from '../saves'
import { backKey, isBuilt, isBusy, stepsOf } from './jobs'
import { readManifest } from './policy'
import { PlaytestUnavailable } from './stage'
import { noteSame, noteScoring } from './tryouts'
import { publish, versionDir } from './versions'
import { droppedBy } from './wiring'

// An older version comes back as a new one, so nothing in the past ever changes. The page only writes down what its
// creator wants. The worker plays it with our test player, like every build, and makes it live when it passes.

interface Wanted { n: number; at: number }
/** The version that is on its way back, if one is. */
export const comingBack = (gameId: string): number | null => kvGet<Wanted>(backKey(gameId))?.n ?? null

const codeOf = (gameId: string, n: number) => {
  const file = ['test.js', 'main.js'].map((f) => path.join(versionDir(gameId, n), f)).find((f) => existsSync(/* turbopackIgnore: true */ f))
  return file ? readFileSync(/* turbopackIgnore: true */ file, 'utf8') : null
}
/** Things people bought that a version does something with. Its code names them, or what they do. */
function soldAndKnown(row: GameRow, code: string): { id: string; known: boolean }[] {
  const { items } = readEconomy(row.economy), sold = new Set(all<{ id: string }>('SELECT DISTINCT item_id id FROM purchases WHERE game_id = ?', row.id).map((p) => p.id))
  return items.filter((i) => sold.has(i.id)).map((i) => ({ id: i.id, known: [i.id, i.effect.key].some((k) => ['"', "'", '`'].some((q) => code.includes(q + k + q))) }))
}

/** What stands in the way, in a sentence, and how many players have saved something in a newer one. */
export function backView(row: GameRow, n: number, now = Date.now()): { refused: string | null; saved: number } {
  const v = get<{ status: string }>('SELECT status FROM versions WHERE game_id = ? AND n = ?', row.id, n), saved = savedAfter(row.id, n)
  const no = (refused: string | null) => ({ refused, saved })
  if (!v || v.status === 'rejected') return no('There is no such version.')
  if (v.status === 'live') return no('Players have this version right now.')
  if (v.status === 'rolled_back') return no('This version crashed for players and was taken down.')
  if (comingBack(row.id) !== null) return no('Another version is on its way back right now.')
  if (isBusy(row.id)) return no(activeJob(row.id) ? 'The AI works on this game right now. Stop it on the page Build, or wait until it is done.' : 'The AI has just stopped. Try it again in a minute.')
  const m = readManifest(path.join(versionDir(row.id, n), 'src')), old = codeOf(row.id, n), live = codeOf(row.id, row.version_n!)
  if ('error' in m || old === null || live === null) return no('The files of this version are not here any more.')
  const before = new Map(soldAndKnown(row, live).map((s) => [s.id, s.known])), sold = soldAndKnown(row, old)
  const switchesToday = get<{ n: number }>(`SELECT COUNT(*) n FROM versions WHERE game_id = ? AND maker = 'creator' AND created_at > ?`, row.id, now - DAY)!.n
  return no(cannotGoBack({
    switchesToday, dropped: droppedBy(row.id, m.manifest, old).length ? ['It does not have something that your rules or settings use.'] : [],
    // What the live version does not know either is nothing that anybody loses.
    sold: sold.filter((s) => before.get(s.id)).map((s) => s.id), knows: new Set(sold.filter((s) => s.known).map((s) => s.id)),
  }))
}

export function goBack(row: GameRow, wallet: string, n: number): void {
  mustOwn(row, wallet)
  tx(() => {
    const { refused } = backView(gameById(row.id)!, n)
    if (refused) fail(409, 'refused', refused)
    kvSet(backKey(row.id), { n, at: Date.now() } satisfies Wanted)
    note(row.id, 'creator', `You went back to version ${n}.`)
  })
}

/** For the worker: tests what was asked for and makes it live. */
export async function bringBack(signal?: AbortSignal): Promise<string | void> {
  if (booksHeld()) return
  const said: string[] = []
  for (const { key, value } of all<{ key: string; value: string }>(`SELECT key, value FROM kv WHERE key LIKE 'version.back.%'`)) {
    if (signal?.aborted) return
    const { n } = JSON.parse(value) as Wanted, g = gameById(key.slice(backKey('').length))
    const over = () => run('DELETE FROM kv WHERE key = ?', key)
    if (!g?.version_n) { over(); continue }
    try {
      const src = path.join(versionDir(g.id, n), 'src'), from = g.version_n, built = new Set(stepsOf(g).filter((s) => isBuilt(g.id, s.id)).map((s) => s.id))
      let same: Parameters<typeof noteSame>[2]
      const made = await publish({
        gameId: g.id, src, jobId: null, notes: `Back to version ${n}.`, maker: 'creator', cost: () => 0, base: from,
        onLive(made) {
          if (over().changes !== 1) throw new Error('It is back already')
          run('UPDATE versions SET back_to = ? WHERE game_id = ? AND n = ?', n, g.id, made)
          dropBuilt(g.id, n)
          // Steps that are not in it are left out and not built again right away: its creator went back because of one of them.
          const gone = stepsOf(g).filter((s) => built.has(s.id) && !isBuilt(g.id, s.id))
          if (gone.length) withPlan(g.id, `Left out, because version ${n} does not have it: ${gone.map((s) => s.name).join(', ')}. You can put it back on the plan.`, () => gone.map((s) => ({ do: 'skip', id: s.id })), 'site')
          addEvent(g.id, 'info', 'published', `Version ${made} is live. The creator went back to version ${n}.`)
          noteScoring(g.id, null, from, src)
          same = (JSON.parse(get<{ p: string | null }>('SELECT playtest p FROM versions WHERE game_id = ? AND n = ?', g.id, made)?.p ?? '{}') as { again?: typeof same }).again
        },
      })
      noteSame(g.id, made, same)
      said.push(`${g.slug}: back to version ${n}`)
    } catch (e) {
      // This machine cannot test right now, so it is tried again on the next round.
      if (e instanceof PlaytestUnavailable) continue
      logError(`back ${g.id} v${n}`, e)
      over()
      note(g.id, 'site', `Version ${n} could not come back, because it does not pass our tests today. Version ${g.version_n} stays live.`)
    }
  }
  if (said.length) return said.join(', ')
}
