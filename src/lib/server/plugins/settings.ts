import { createHash } from 'node:crypto'
import { diffPlugins } from '../../rules'
import { PLUGIN_IDS, PLUGINS, pluginsSchema, SPOT_LINES, spotSchema, type Manifest, type PluginId, type Plugins, type PluginState, type Spot } from '../../types'
import { placeProblem, strictFranchisesIn } from '../ai/flavor'
import { all, get, kvGet, kvSet, publishChanges, run, tx, type GamePluginRow, type GameRow } from '../db'
import { env, pluginStates } from '../env'
import { fail, logError, parse } from '../http'
import { liveManifest } from '../lookup'
import { stopped } from '../stops'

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
  // The stop switch works without the database, this one is in it. Either is enough.
  const paused = stopped('packs')
  for (const id of PLUGIN_IDS) if ((paused || off[id]) && states[id].mode !== 'off') states[id] = { mode: 'off', why: `${PLUGINS[id].name} is paused on this site for now.` }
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

type Place = Omit<Spot, 'pack'>
/** Where packs are until the AI has built something better, so they work from the first minute. */
const IN_THE_MENU: Place = { id: 'packs', place: 'menu', title: 'Card packs', line: SPOT_LINES[0] }
/** Pack codes end in their price, for example pokemon_25. */
const priceIn = (code: string) => Number(/_(\d{1,5})$/.exec(code)?.[1] ?? Infinity)

/** The packs of a game that are on offer here. Without a choice of the creator it is the cheapest one. */
function packsFor(chosen: string[]): string[] {
  const offered = env().PACKS_ALLOWED
  const mine = chosen.filter((p) => offered.includes(p))
  return mine.length ? mine : [...offered].sort((a, b) => priceIn(a) - priceIn(b)).slice(0, 1)
}

/** Spots a creator filled in before packs came from words. They work until the game offers packs by itself. */
function savedSpots(gameId: string): Spot[] {
  const row = get<{ settings: string }>("SELECT settings FROM game_plugins WHERE game_id = ? AND plugin = 'collector-crypt'", gameId)
  const read = spotSchema.array().max(5).safeParse(row && (JSON.parse(row.settings) as { spots?: unknown }).spots)
  return read.data ?? []
}

/** Where a game offers card packs, whether the site sells any right now or not. */
function spotsFor(manifest: Pick<Manifest, 'packs'> | null, chosen: string[], old: Spot[] = []): Spot[] {
  const packs = packsFor(chosen)
  if (!packs.length) return []
  // The build was checked already. A rule of ours that has changed since must not put a bad line in front of players.
  const built = (manifest?.packs ?? []).map((p): Place => (placeProblem(p) ? { ...p, title: IN_THE_MENU.title, line: '' } : p))
  if (!built.length) return old.length ? old.map((s) => (packs.includes(s.pack) || env().PACKS_ALLOWED.includes(s.pack) ? s : { ...s, pack: packs[0]! })) : [{ ...IN_THE_MENU, pack: packs[0]! }]
  return built.map((p, i) => ({ ...p, pack: packs[i % packs.length]! }))
}

/** The places a build of this game would show, each with its pack. */
export function spotsWith(gameId: string, manifest: Pick<Manifest, 'packs'> | null): Spot[] {
  const on = siteStates()['collector-crypt'].mode === 'off' ? undefined : pluginsOf(gameId)['collector-crypt']
  return on ? spotsFor(manifest, on.packs, savedSpots(gameId)) : []
}
/** The places the live version shows right now. The game gets them through spotInfo(), without the pack. */
export function spotsOf(gameId: string): Spot[] {
  const row = get<Pick<GameRow, 'id' | 'version_n'>>('SELECT id, version_n FROM games WHERE id = ?', gameId)
  return row ? spotsWith(gameId, liveManifest(row)) : []
}

/** The server's last word on what a creator may switch on. */
export function checkPlugins(plugins: Plugins, game: Pick<GameRow, 'name' | 'symbol' | 'description'>): void {
  const states = siteStates()
  for (const id of PLUGIN_IDS) if (plugins[id] && states[id].mode === 'off') fail(409, 'no_plugin', `${PLUGINS[id].name} is not available right now. ${states[id].why ?? ''}`.trim())
  const packs = plugins['collector-crypt']
  if (!packs) return
  const brand = strictFranchisesIn(`${game.name}\n${game.symbol}\n${game.description}`)[0]
  if (brand) fail(400, 'brand', `"${brand}" belongs to someone else. A game that uses it in its name, ticker or description cannot have card packs.`)
  for (const p of packs.packs) if (!env().PACKS_ALLOWED.includes(p)) fail(409, 'no_pack', `The pack "${p}" is not offered here. Pick another one.`)
}

/** Replaces what is switched on. Spots from before stay as long as packs do. */
export function savePlugins(gameId: string, plugins: Plugins): void {
  tx(() => {
    const spots = savedSpots(gameId)
    run('DELETE FROM game_plugins WHERE game_id = ?', gameId)
    for (const id of PLUGIN_IDS) if (plugins[id]) run('INSERT INTO game_plugins(game_id, plugin, settings, updated_at) VALUES(?,?,?,?)', gameId, id, JSON.stringify(id === 'collector-crypt' && spots.length ? { ...plugins[id], spots } : plugins[id]), Date.now())
  })
}

export function updatePlugins(row: GameRow, wallet: string, input: unknown): Plugins {
  if (row.creator !== wallet) fail(403, 'not_creator', `Only the wallet that launched ${row.name} can change it.`)
  const plugins = parse(pluginsSchema, input)
  checkPlugins(plugins, row)
  tx(() => {
    const before = pluginsOf(row.id)
    savePlugins(row.id, plugins)
    publishChanges(row.id, diffPlugins(before, plugins))
  })
  return plugins
}
