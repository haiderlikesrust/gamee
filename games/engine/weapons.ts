import * as models from './models'
import { buildWeapon, WEAPONS } from './weapons-kit'
import './weapons-more'

// One door for everything a hand can hold: weapon('bow').

const FIRST: Record<string, readonly string[]> = { rifle: ['shoot'], pistol: ['shoot'], shotgun: ['shoot'], launcher: ['shoot'], sword: ['slash', 'slash2'], axe: ['overhead', 'sweep'], hammer: ['overhead'], spear: ['thrust'], shield: ['block'] }

/** Creates a weapon, tool or hand light. Kinds are listed in docs/models.md. */
export function weapon(kind: models.WeaponKind, colors: models.WeaponColors = {}): models.Weapon {
  const def = WEAPONS[kind]
  if (def) return buildWeapon(kind, def, { ...colors })
  if (!FIRST[kind]) throw new Error(`Unknown weapon "${kind}". Kinds: ${[...Object.keys(FIRST), ...Object.keys(WEAPONS)].join(', ')}`)
  const w = models.weapon(kind, colors)
  w.clips = FIRST[kind]
  return w
}
