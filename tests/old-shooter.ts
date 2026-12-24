import type { Moment } from '../src/lib/types'

// The moments of the first shooter: waves in a warehouse, drones and barrels. The shooter on the site is another
// game now, but coins that started from the first one keep its moments, and the reader has to know both kinds:
// the same sentence means a wave there, and here it is something the AI has to build.

export const OLD_SHOOTER: Moment[] = [
  { key: 'enemy-beaten', label: 'an enemy is beaten', also: ['shoot an enemy', 'a frag'] },
  { key: 'headshot', label: 'an enemy is beaten with a headshot', also: ['shoot someone in the head', 'hit the head'] },
  { key: 'drone-down', label: 'a drone is shot down', also: [] },
  { key: 'barrel-kill', label: 'a barrel blows up an enemy', also: ['kill someone with a barrel', 'a barrel kill'] },
  { key: 'chain-ten', label: 'ten enemies are beaten without a break', also: ['10 kills in a row', 'ten kills without stopping'] },
  { key: 'wave-cleared', label: 'a wave is cleared', also: ['hold a wave'] },
  { key: 'clean-wave', label: 'a wave is cleared without a scratch', also: ['a perfect wave'] },
  { key: 'boss-comes', label: 'a boss arrives', also: [] },
  { key: 'boss-beaten', label: 'a boss is beaten', also: [] },
  { key: 'shotgun-found', label: 'the shotgun is picked up', also: ['get the shotgun', 'the shotgun'] },
  { key: 'health-taken', label: 'a health pack is picked up', also: ['a medkit'] },
]
