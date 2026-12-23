import { createHash } from 'node:crypto'
import { spotInfo } from '../../bridge'
import { PLUGIN_IDS, PLUGINS, pluginsSchema, SPOT_LINES, spotTitleProblem, type PluginId, type Plugins, type PluginState, type SpotInfo } from '../../types'
import { strictFranchisesIn } from '../ai/flavor'
import { addEvent, all, kvGet, kvSet, run, tx, type GamePluginRow, type GameRow } from '../db'
import { env, pluginStates } from '../env'
import { fail, logError, parse } from '../http'

// Which plugins work on this site, and what each creator switched on.
// Small and without network, because every page view and every launch asks it.

// ---- The site -----------------------------------------------------------------

/** The admin off switch: plugin id to when it was thrown. Missing means on. */
const SWITCH = 'plugins.off'
export const switchedOff = () => kvGet<Partial<Record<PluginId, number>>>(SWITCH) ?? {}

/** Stops new orders. Paid ones are always finished, so nothing that advances an order may ask this. */
export function switchPlugin(id: PluginId, on: boolean) {
  tx(() => {
    const { [id]: since, ...rest } = switchedOff()
    kvSet(SWITCH, on ? rest : { ...rest, [id]: since ?? Date.now() })
  })
}

const KEY_CHECK = 'plugins.pack-key'
/** Tells keys apart in the database without storing one. */
const keyMark = () => createHash('sha256').update(env().COLLECTOR_CRYPT_API_KEY ?? '').digest('hex').slice(0, 16)
/** The worker tests the key, because a wrong one is otherwise accepted without a word. */
export const notePackKey = (ok: boolean) => kvSet(KEY_CHECK, { key: keyMark(), ok, at: Date.now() })
export function packKeyCheck(): { ok: boolean; at: number } | null {
  const last = kvGet<{ key: string; ok: boolean; at: number }>(KEY_CHECK)
  return last?.key === keyMark() ? { ok: last.ok, at: last.at } : null
}

/** What every plugin can do right now: the settings, minus the off switch and a key that was refused. */
export function siteStates(): Record<PluginId, PluginState> {
  const states = pluginStates()
  const off = switchedOff()
  for (const id of PLUGIN_IDS) if (off[id] && states[id].mode !== 'off') states[id] = { mode: 'off', why: `${PLUGINS[id].name} is paused on this site for now.` }
  if (states['collector-crypt'].mode === 'live' && env().CHAIN_MODE === 'mainnet' && packKeyCheck()?.ok === false) {
    states['collector-crypt'] = { mode: 'off', why: 'Card packs are paused, because Collector Crypt refused this site\'s key.' }
  }
  return states
}

// ---- A game -------------------------------------------------------------------

/** What the creator switched on, whether it works on this site right now or not. */
export function pluginsOf(gameId: string): Plugins {
  const rows = all<GamePluginRow>('SELECT * FROM game_plugins WHERE game_id = ?', gameId)
  const read = pluginsSchema.safeParse(Object.fromEntries(rows.map((r) => [r.plugin, JSON.parse(r.settings)])))
  // Checked when it was written. If the rules have changed since, the game's page must still open.
  if (!read.success) logError(`plugins of ${gameId}`, read.error)
  return read.data ?? {}
}

/** The pack spots a game may show right now. */
export const spotsOf = (gameId: string): SpotInfo[] =>
  siteStates()['collector-crypt'].mode === 'off' ? [] : (pluginsOf(gameId)['collector-crypt']?.spots ?? []).map(spotInfo)

/** The server's last word on what a creator may switch on. */
export function checkPlugins(plugins: Plugins, game: Pick<GameRow, 'name' | 'symbol' | 'description'>): void {
  const states = siteStates()
  for (const id of PLUGIN_IDS) if (plugins[id] && states[id].mode === 'off') fail(409, 'no_plugin', `${PLUGINS[id].name} is not available right now. ${states[id].why ?? ''}`.trim())
  const spots = plugins['collector-crypt']?.spots
  if (!spots) return
  const brand = strictFranchisesIn(`${game.name}\n${game.symbol}\n${game.description}`)[0]
  if (brand) fail(400, 'brand', `"${brand}" belongs to someone else. A game that uses it in its name, ticker or description cannot have card packs.`)
  for (const s of spots) {
    if (!env().PACKS_ALLOWED.includes(s.pack)) fail(409, 'no_pack', `The pack at "${s.title}" is not offered here. Pick another one.`)
    const name = strictFranchisesIn(s.title)[0]
    if (name) fail(400, 'wording', `"${name}" belongs to someone else. Use your own words for the pack spot.`)
    const wrong = spotTitleProblem(s.title)
    if (wrong) fail(400, 'wording', `The title "${s.title}" does not work. ${wrong}`)
    if (s.line && !(SPOT_LINES as readonly string[]).includes(s.line)) fail(400, 'wording', 'Pick one of the lines on offer for the pack spot.')
  }
}

/** Replaces what is switched on. */
export function savePlugins(gameId: string, plugins: Plugins): void {
  tx(() => {
    run('DELETE FROM game_plugins WHERE game_id = ?', gameId)
    for (const id of PLUGIN_IDS) if (plugins[id]) run('INSERT INTO game_plugins(game_id, plugin, settings, updated_at) VALUES(?,?,?,?)', gameId, id, JSON.stringify(plugins[id]), Date.now())
  })
}

export function updatePlugins(row: GameRow, wallet: string, input: unknown): Plugins {
  if (row.creator !== wallet) fail(403, 'not_creator', `Only the wallet that launched ${row.name} can change it.`)
  const plugins = parse(pluginsSchema, input)
  checkPlugins(plugins, row)
  tx(() => {
    savePlugins(row.id, plugins)
    addEvent(row.id, 'info', 'plugins', 'The creator changed the plugins of this game.')
  })
  return plugins
}
