import { sculpt } from '@ploot/engine'
import { BRASS } from './colors.js'

// The coin of this game on the bench: on the lid of a tin of polish, and in gold on the leather behind the tray.
// Looks only, and never on the tray. ctx.signs is explained in the engine guide.

export function hangPosters({ scene, signs }) {
  const tin = sculpt().lathe([[0, 0], [0.8, 0], [0.84, 0.05], [0.84, 0.2], [0.88, 0.22], [0.88, 0.42], [0.84, 0.46], [0, 0.46]], { ...BRASS, seg: 48 }).mesh()
  tin.position.set(6.75, 0, 5.1); tin.rotation.y = -0.3; tin.traverse((o) => { o.castShadow = o.receiveShadow = true }); scene.add(tin)
  signs.mark({ on: tin, at: [0, 0.465, 0], flat: true, size: 1.6 })
  // An upright phone has room there, above the card.
  signs.mark({ at: [0, 0.012, -12.7], flat: true, size: 4.2, show: 'ticker', color: '#d0a75c' })
}
