import * as THREE from 'three'
import type { Collider, Hit } from '../engine/physics'
import type { Ctx } from '../engine/types'
import type { ImpactKind } from './impacts'
import { isRealSurface, surfaceKind, type RealSurface } from './surface'

// What a bullet, a boot or a tyre meets. Walls and props carry the answer in the
// tag of their collider. Land is one collider with many surfaces, so it answers
// for a place.

const KINDS = new Set<string>(['concrete', 'metal', 'wood', 'dirt', 'glass', 'fabric', 'flesh', 'water', 'snow'])
const lands = new WeakMap<Collider, (x: number, z: number) => string>()
/** Land tells here which surface lies where. */
export function landTouch(c: Collider | null, at: (x: number, z: number) => string) { if (c) lands.set(c, at) }

/** Tags that say what a thing is. This is what it is made of. */
const MADE_OF: Readonly<Record<string, ImpactKind>> = { car: 'metal', rail: 'metal', tree: 'wood', rubber: 'fabric' }
const nameOf = (c: Collider | null, x: number, z: number): string => { const n = c ? lands.get(c)?.(x, z) ?? c.tag : ''; return MADE_OF[n] ?? n }

export interface Touch { kind: ImpactKind | undefined; on: RealSurface | undefined }
const out: Touch = { kind: undefined, on: undefined }
/** Kind and surface of what a ray met, ready for impact(). The object is reused. */
export function touched(hit: Hit): Touch {
  const layer = hit.collider.layer
  out.kind = out.on = undefined
  if (layer === 'enemy' || layer === 'player') { out.kind = (hit.owner as { body?: { bones?: unknown } } | null)?.body?.bones ? 'flesh' : 'metal'; return out }
  const n = nameOf(hit.collider, hit.point.x, hit.point.z)
  if (KINDS.has(n)) out.kind = n as ImpactKind; else if (isRealSurface(n)) { out.on = n; out.kind = surfaceKind(n) }
  return out
}

/** Name for footstep() and tyre dust: the surface or kind of the floor below a point. */
export function underfoot(ctx: Ctx, p: { x: number; y: number; z: number }): string {
  if (ctx.physics.groundAt(p.x, p.z, p.y + 0.4) === -Infinity) return 'concrete'
  return nameOf(ctx.physics.ground, p.x, p.z) || 'concrete'
}

const FROM = new THREE.Vector3(), INTO = new THREE.Vector3()
/** The same for a point on a wall, when only the point and its normal are known. */
export function touchedAt(ctx: Ctx, at: THREE.Vector3, normal: THREE.Vector3): Touch {
  const h = ctx.physics.raycast(FROM.copy(at).addScaledVector(normal, 0.15), INTO.copy(normal).negate(), 0.4, { layers: ['world', 'prop'] })
  if (h) return touched(h)
  out.kind = out.on = undefined
  return out
}
