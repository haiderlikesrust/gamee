// The camp beside the way in: a low bed of poles and spruce twigs where what he brings lies side by side for the rest of the hunt.
// Only places: the server asks here as well. What it looks like comes from deepCamp() of the engine.

/** Middle of the camp, for the sign on the band and for whoever walks there. */
export const CAMP = { x: 1.6, z: -42.4, /** The fire: nobody walks through it. */ fire: { x: 5, z: -42.9 }, /** The shelter: its middle and the way its open side looks. */ shelter: { x: 1.4, z: -46.4, yaw: 0 }, /** Metres from the middle at which E brings the animal to its place. */ reach: 5.5, /** No deer walks through it. */ keep: 6.5 }
/** The bed: place of the first animal, metres to the next, places in a row. Every animal lies across it, along z. */
export const BED = { x: -1.3, z: -41.5, step: 1.3, row: 4, next: -3.9, /** So far beside the back of an animal he kneels to lay it down. */ off: 0.95 }

/** Place of the n-th animal, and where he stands to lay it there. He comes from the open side, so the first one lies furthest in. */
export function placeOf(n) { const i = n % BED.row, r = Math.floor(n / BED.row), x = BED.x + i * BED.step, z = BED.z - r * BED.next; return { x, z, stand: { x: x + BED.off, z }, yaw: -Math.PI / 2 } }
/** What stands in the way in the camp, as circles. */
export const SOLID = [{ x: CAMP.fire.x, z: CAMP.fire.z, r: 0.75 }, ...[-1.5, 0, 1.5].map((k) => ({ x: CAMP.shelter.x + k, z: CAMP.shelter.z - 0.2, r: 1 }))]
