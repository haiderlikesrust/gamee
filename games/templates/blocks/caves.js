// The lower galleries meet at a geode below camp. Follow the amber seams back
// to the mine. All cuts are part of the original island, before world.load().
const ORES = ['copper_ore', 'coal_ore', 'iron_ore', 'gold_ore', 'iron_ore', 'opal_ore']
export const DEPTH = 9

export function galleries(world, rooms, count) {
  const mid = [80, 80], hall = world.places.hall
  const chamber = (x, z, r, n) => {
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const d = Math.hypot(i, j)
      if (d > r + 0.45 * Math.sin(i * 2 + j)) continue
      const h = 3 + Math.round(Math.sqrt(r * r - Math.min(d, r) ** 2) * 0.72)
      clear(x + i, z + j, h)
      if (d > r - 1.1 && (i * 3 + j) % 5 === 0) {
        const top = DEPTH + h - 1
        world.set(x + i, top, z + j, 'slate')
        world.set(x + i, top - 1, z + j, 'amber_seam')
        world.set(x + i, DEPTH, z + j, ORES[(n + Math.abs(i + j)) % ORES.length])
      }
    }
    // A shallow molten pocket off the path, with an ore vein beyond it.
    for (let j = -1; j <= 1; j++) {
      world.set(x + r - 2, DEPTH - 2, z + j, 'slate')
      world.set(x + r - 2, DEPTH - 1, z + j, 'lava')
      world.set(x + r - 1, DEPTH, z + j, ORES[n % ORES.length])
    }
  }
  function clear(x, z, h) {
    if (!world.solid(x, DEPTH - 1, z)) world.set(x, DEPTH - 1, z, 'slate')
    for (let y = DEPTH; y < DEPTH + h; y++) if (world.get(x, y, z)) world.set(x, y, z, null)
    if (/water|lava|sand|gravel/.test(world.get(x, DEPTH + h, z))) world.set(x, DEPTH + h, z, 'stone')
  }
  function tunnel([x, z], [u, v], n) {
    const dx = u - x, dz = v - z, length = Math.hypot(dx, dz) || 1
    for (let t = 0; t <= length; t += 0.8) {
      const a = t / length, bend = 4 * Math.sin(a * Math.PI) * Math.sin(a * 7 + n)
      const cx = Math.round(x + a * dx - bend * dz / length), cz = Math.round(z + a * dz + bend * dx / length)
      const h = 3 + Math.round(1 + Math.cos(t * 0.32))
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) clear(cx + i, cz + j, h)
      if (Math.floor(t * 1.25) % 16 === 5) {
        world.set(cx, DEPTH + h - 1, cz, 'amber_seam')
        for (let i = 0; i < 3; i++) world.set(cx + i - 1, DEPTH - 1, cz, ORES[(n + Math.floor(t / 12)) % ORES.length])
      }
    }
  }
  if (hall) {
    const [x, y, z] = world.cellAt(hall)
    tunnel(mid, [x, z], 0)
    // The old hall may be much higher than the galleries on a different island.
    for (let v = DEPTH; v <= y; v++) {
      world.set(x + 1, v, z, 'stone_brick')
      world.set(x, v, z, 'ladder', 1)
    }
  }
  for (const [i, room] of rooms.entries()) tunnel(mid, room.exit, i + 1)
  const caves = []
  for (let i = 0; i < count; i++) {
    const a = (i + 0.5) * Math.PI * 2 / count, r = 23 + (i % 3) * 6
    const at = [80 + Math.round(Math.cos(a) * r), 80 + Math.round(Math.sin(a) * r)]
    tunnel(mid, at, i)
    if (i) tunnel(caves[i - 1], at, i)
    caves.push(at)
  }
  if (count > 2) tunnel(caves[count - 1], caves[0], 0)
  caves.forEach(([x, z], i) => chamber(x, z, 5 + i % 3, i))
  chamber(...mid, 7, 4)
}
