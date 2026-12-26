import { surface, THREE } from '@ploot/engine'

// Nine ways to dress a car from the shop, and what every car wears without one. The paint of the body always says which
// side somebody plays for, so a skin changes the rest: the wing, what stands on the roof, the metal and the colour of the fire.

/** wing: low, tall, twin or duck. roof: lamps, fin or rails. metal and trim: their colours. fire: the colour of the jet, left out it is amber. */
const PLAIN = { wing: 'low', trim: '#15171a' }
export const SKINS = [
  PLAIN,
  { wing: 'tall', trim: '#d9d6cf', fire: '#5aa8ff' },
  { wing: 'low', trim: '#15171a', roof: 'lamps', metal: '#b9785a' },
  { wing: 'twin', trim: '#1b1d22', fire: '#a86bff' },
  { wing: 'duck', trim: '#8d9298', roof: 'fin', fire: '#58e08a' },
  { wing: 'tall', trim: '#7a1f1a', fire: '#ff4a32', metal: '#55585c' },
  { wing: 'twin', trim: '#d9d6cf', roof: 'fin', fire: '#e9f2ff' },
  { wing: 'duck', trim: '#2b3a2f', roof: 'rails', metal: '#8a7a55' },
  { wing: 'tall', trim: '#c7a14a', roof: 'lamps', fire: '#ffd36b' },
  { wing: 'twin', trim: '#0d0e10', roof: 'fin', fire: '#37e6e0', metal: '#26282c' },
]

const made = new Map()
/** The parts of a skin, once for all cars that wear it: a group to clone. top: how high the line of light sits on the wing. */
export function skinParts(k) {
  const id = JSON.stringify([k.wing, k.trim, k.roof, k.metal])
  if (made.has(id)) return made.get(id)
  const g = new THREE.Group(), dark = surface('metal-painted', { tint: k.trim, wear: 0.25, space: 'object' })
  const box = (w, h, d, x, y, z, tilt = 0, m = dark) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.rotation.x = tilt; b.castShadow = true; g.add(b); return b }
  const both = (f) => { for (const x of [-1, 1]) f(x) }
  let top = 1.2, back = -2.1
  if (k.wing === 'duck') { box(1.6, 0.03, 0.36, 0, 0.99, -1.98, 0.42); both((x) => box(0.03, 0.12, 0.34, x * 0.8, 0.97, -1.98, 0.42)); top = 1.075; back = -2.15 }
  else {
    const h = k.wing === 'tall' ? 0.2 : 0
    box(1.62, 0.035, 0.34, 0, 1.17 + h, -1.93, -0.12); both((x) => { box(0.035, 0.24 + h, 0.05, x * 0.52, 1.04 + h / 2, -1.86, 0.3); box(0.03, 0.2, 0.42, x * 0.82, 1.17 + h, -1.94) })
    if (k.wing === 'twin') { box(1.62, 0.03, 0.24, 0, 1.36, -1.99, -0.26); both((x) => box(0.03, 0.26, 0.3, x * 0.82, 1.3, -1.97)); top = 1.39 } else top += h
  }
  if (k.roof === 'lamps') { box(1.02, 0.05, 0.07, 0, 1.235, -0.08); for (const x of [-0.39, -0.13, 0.13, 0.39]) { const l = box(0.19, 0.15, 0.09, x, 1.315, -0.07), e = new THREE.Mesh(new THREE.CircleGeometry(0.066, 14), lamp()); e.position.set(0, 0, 0.047); l.add(e) } }
  if (k.roof === 'fin') { const s = new THREE.Shape([[0, 0], [-0.95, 0.3], [-1.12, 0.3], [-1.02, 0]].map(([x, y]) => new THREE.Vector2(x, y))), f = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.025, bevelEnabled: false }), dark); f.rotation.y = -Math.PI / 2; f.position.set(0.0125, 1.2, -0.25); f.castShadow = true; g.add(f) }
  if (k.roof === 'rails') both((x) => { box(0.04, 0.04, 0.78, x * 0.48, 1.285, -0.33); for (const z of [-0.64, -0.04]) box(0.035, 0.1, 0.05, x * 0.48, 1.23, z) })
  const out = { group: g, top, back }
  made.set(id, out)
  return out
}
let glow = null
const lamp = () => (glow ??= new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3, 2.6), toneMapped: false }))
