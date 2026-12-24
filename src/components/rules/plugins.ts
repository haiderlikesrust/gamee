import { withoutConsoles } from '@/lib/consoles'
import { GAMES_SHOW_SPOTS, NO_SPOTS_YET, packIdSchema, type PluginId, type Plugins, type PluginState, type PublicConfig } from '@/lib/types'

// Card packs, as the create page and the studio both see them.

/** What a creator can do with a plugin, or null while that is not known yet. */
export function pluginState(config: PublicConfig | undefined, id: PluginId): PluginState | null {
  if (!config) return null
  return GAMES_SHOW_SPOTS ? config.plugins[id] : { mode: 'off', why: NO_SPOTS_YET }
}
const can = (config: PublicConfig | undefined, id: PluginId) => (pluginState(config, id)?.mode ?? 'off') !== 'off'

/** What this site can do right now. The rest stays in the draft, so it is still there when a plugin comes back. */
export function usablePlugins(plugins: Plugins, config: PublicConfig | undefined): Plugins {
  const packs = plugins['collector-crypt']
  if (!packs || !can(config, 'collector-crypt')) return {}
  return { 'collector-crypt': packs, ...(plugins.jupiter && can(config, 'jupiter') && { jupiter: {} }) }
}

/** Both at once: Collector Crypt opens the pack, Jupiter turns SOL into what it costs. */
export const packsOn = (config: PublicConfig | undefined, before?: Plugins['collector-crypt']): Plugins => ({
  'collector-crypt': before ?? { idea: '', packs: [] }, ...(can(config, 'jupiter') && { jupiter: {} }),
})

/** Also reads a draft from when a creator set up every spot by hand. The packs that were picked there are kept. */
export function revivePlugins(raw: unknown): Plugins {
  const p = (raw ?? {}) as { 'collector-crypt'?: { idea?: unknown; packs?: unknown; spots?: { pack?: unknown }[] }; jupiter?: unknown }
  const on = p['collector-crypt']
  if (!on) return {}
  const listed = Array.isArray(on.packs) ? on.packs : Array.isArray(on.spots) ? on.spots.map((s) => s?.pack) : []
  const packs = [...new Set(listed.filter((x): x is string => packIdSchema.safeParse(x).success))].slice(0, 3)
  return { 'collector-crypt': { idea: typeof on.idea === 'string' ? on.idea.slice(0, 600) : '', packs }, ...(p.jupiter ? { jupiter: {} } : {}) }
}

const ABOUT_PACKS = /\b(?:packs?|boosters?|slabs?|graded|(?:pok[eé]mon|trading|collectible) cards?|collectors? ?crypt|sobres?|sammelkarten|cartas|cartes)\b/i
/** The sentences of a prompt that are about card packs, as they were written. */
export function packWords(prompt: string): string | null {
  const said = prompt.split(/(?<=[.!?])\s+|\n+/).filter((s) => ABOUT_PACKS.test(s)).map((s) => s.trim())
  return said.length ? said.join(' ') : null
}

// ---- Names that belong to somebody else -----------------------------------

const KNOWN = [
  'call of duty', 'cod', 'warzone', 'battlefield', 'counter[- ]?strike', 'csgo', 'valorant', 'overwatch', 'apex legends', 'fortnite', 'pubg', 'halo', 'half[- ]?life',
  'god of war', 'gow', 'kratos', 'dark souls', 'elden ring', 'bloodborne', 'sekiro', 'assassin\'?s creed', 'witcher', 'skyrim', 'diablo', 'warcraft', 'zelda', 'final fantasy', 'hollow knight',
  'mario', 'luigi', 'bowser', 'sonic the hedgehog', 'need for speed', 'gran turismo', 'forza', 'rocket league', 'grand theft auto', 'gta', 'red dead', 'cyberpunk 2077', 'tomb raider',
  'subway surfers', 'temple run', 'flappy bird', 'angry birds', 'minecraft', 'roblox', 'pac-?man', 'tetris', 'donkey kong', 'kirby', 'metroid', 'pok[eé]mon', 'pikachu', 'among us', 'league of legends',
  'nintendo', 'playstation', 'xbox', 'disney', 'marvel', 'spider-?man', 'batman', 'superman', 'star wars', 'harry potter', 'lego', 'naruto', 'dragon ?ball', 'one piece',
  'tesla', 'ferrari', 'nike', 'coca[- ]?cola', 'mcdonald\'?s', 'chatgpt', 'openai',
]
const KNOWN_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${KNOWN.join('|')})(?![\\p{L}\\p{N}])`, 'giu')

/** Well known names in these texts, as the creator typed them. */
export function borrowedNames(...texts: string[]): string[] {
  const found = new Map<string, string>()
  for (const text of texts) for (const m of withoutConsoles(text).matchAll(KNOWN_RE)) found.set(m[0].toLowerCase(), found.get(m[0].toLowerCase()) ?? m[0])
  return [...found.values()].slice(0, 3)
}
