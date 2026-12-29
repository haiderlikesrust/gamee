// Wheat uses the four growth pictures of the block world. Only planted cells
// need a clock. All changes in a room happen in room order, including ripening.
export const hearth = {
  light: 14, hard: 1, sound: 'stone',
  paint(p) {
    p.fill('#633832')
    for (let i = 0; i < 4; i++) {
      p.rect(i * 4, 0, 3, 16, '#443537')
      p.rect(i * 4, 3, 3, 10, '#df4f20', 0.7)
      p.rect(i * 4 + 1, 4 + i % 2 * 2, 2, 6, '#ffcf51', 1)
    }
    p.rect(0, 1, 16, 2, '#312939').rect(0, 13, 16, 2, '#312939')
  },
}
const soil = (n) => n === 'grass' || n === 'dirt' || n === 'farmland'
const LIMIT = 96

export function farm(ctx, land, bag, drops) {
  const { world } = land, { hud, room } = ctx, crops = new Map()
  const seconds = Math.max(6, ctx.num('cropSeconds'))
  let tick = 0
  function give(id, n) {
    const left = bag.add(id, n)
    if (left) drops.pop(id, ctx.player.position, left)
  }
  function sow(cell, from) {
    if (!Array.isArray(cell) || cell.length !== 3 || !cell.every(Number.isInteger)) return
    const [x, y, z] = cell
    if (crops.size >= LIMIT || !soil(world.get(x, y, z)) || world.get(x, y + 1, z) || world.index(x, y + 1, z) < 0) {
      if (from.me) { give('seeds', 1); hud.toast(crops.size >= LIMIT ? 'Harvest some wheat first' : 'Clear the ground first') }
      return
    }
    world.set(x, y, z, 'farmland'); world.set(x, y + 1, z, 'wheat', 0)
    crops.set(world.index(x, y + 1, z), [x, y + 1, z, 0])
  }
  function reap(cell, from) {
    if (!Array.isArray(cell) || cell.length !== 3 || !cell.every(Number.isInteger)) return
    const [x, y, z] = cell
    if (world.get(x, y, z) !== 'wheat' || world.metaOf(x, y, z) !== 3) return
    world.set(x, y, z, null); crops.delete(world.index(x, y, z))
    if (from.me) { give('wheat', 2); give('seeds', 2); hud.toast('Two wheat and two seeds') }
    ctx.fx.dust(world.center(x, y, z), 5, '#ffc954')
  }
  function grow() {
    for (const [id, cell] of crops) {
      const [x, y, z] = cell
      if (world.get(x, y, z) !== 'wheat') { crops.delete(id); continue }
      const stage = Math.min(3, Math.floor(3 * ++cell[3] / seconds))
      if (world.metaOf(x, y, z) !== stage) {
        world.set(x, y, z, 'wheat', stage)
        land.cropChanged?.()
      }
      if (stage === 3) crops.delete(id)
    }
  }
  const pulse = room.together ? room.shared('ripen', grow, { brief: true }) : grow
  if (room.together) { room.on('sow', sow); room.on('reap', reap) }
  function prompt(name) {
    if (name === 'campfire') return bag.held === 'meat' ? 'Cook meat' : 'Hold meat to cook'
    const h = world.aimed
    if (name === 'wheat' && h) return world.metaOf(h.x, h.y, h.z) === 3 ? 'Harvest' : 'Wheat is growing'
    if (bag.held === 'seeds' && soil(name)) return 'Sow seeds'
    return null
  }
  return {
    crops, prompt,
    use(name) {
      if (!prompt(name)) return false
      const { x, y, z } = world.aimed
      if (name === 'campfire') {
        if (bag.held !== 'meat') hud.toast('Hold meat to cook it')
        else {
          bag.take('meat'); give('roast', 1)
          ctx.fx.burst({ at: world.center(x, y + 1, z), count: 8, life: 0.5, speed: 1.5, color: '#ffbe44' })
          ctx.audio.play('pickup'); hud.toast('Roast is ready')
        }
        return true
      }
      const harvest = name === 'wheat'
      if (harvest && world.metaOf(x, y, z) !== 3) { hud.toast('Wait for golden wheat'); return true }
      if (!harvest && !bag.take('seeds')) return true
      if (room.together) room.send(harvest ? 'reap' : 'sow', [x, y, z], { brief: true })
      else (harvest ? reap : sow)([x, y, z], { me: true })
      return true
    },
    update(dt) {
      if (!crops.size || (room.together && !room.host)) return
      tick += dt
      if (tick >= 1) { tick -= 1; pulse() }
    },
    save(w) { w.u8(crops.size); for (const [x, y, z, time] of crops.values()) w.u8(x).u8(y).u8(z).u16(time) },
    load(r) {
      crops.clear()
      for (let i = r.u8(); i > 0; i--) {
        const x = r.u8(), y = r.u8(), z = r.u8(), n = r.u16()
        crops.set(world.index(x, y, z), [x, y, z, n])
      }
    },
  }
}
