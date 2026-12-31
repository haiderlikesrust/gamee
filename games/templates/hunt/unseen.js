import { loadLand } from '@ploot/engine'
import { createPlaces } from './places.js'
import { LAND_FILE } from './scene.js'

// Our server plays every hunt again to see that its points are true. Nobody looks then (ctx.unseen), so there is only what decides:
// the land and the ways over it. Everything else has the same shape as in the other files, as far as main.js uses it.

const none = () => {}

export async function unseen(_ctx) {
  const land = await loadLand({ url: LAND_FILE })
  return {
    scene: { land, prints: { clear: none, add: none }, stains: {}, blood: { clear: none, hit: none, drip: none, bite: none, lies: none, frame: none }, bones: { show: none }, deer: { frame: none, beast: () => null } }, places: createPlaces(land),
    hunter: { begin: none, hide: none, fire: none, frame: none, tracks: none }, camera: { scoped: false, target: null, follow: none, off: none, frame: none, cut: none, jolt: none },
    sound: { begin: none, stop: none, frame: none, step: none, hoof: none, paw: none, huff: none, snort: none, howl: none, growl: none, grunt: none, knock: none, shot: none, bolt: none, empty: none, raise: none, lift: none, weight: none, hit: none, good: none, hide: none },
  }
}
