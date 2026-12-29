import { hasTool, makeAll, plan, planks, stock, takes, wanted } from './make.js'

// Tells the player what to do next: one goal with its counts at the top left, one
// marker in the world, and the quick button that makes things. The test player
// follows the same steps.

const STATIONS = ['workbench', 'furnace']
const FROM = { coal: 'coal_ore', copper: 'copper_ore', iron: 'iron_ore', gold: 'gold_ore', opal: 'opal_ore' }
const ORE_TIER = { coal: 1, copper: 2, iron: 2, gold: 4, opal: 4 }

export function createQuest(ctx, land, { bag, beacons, points, nights }) {
  const { world, sites } = land, { hud, input } = ctx, close = new Set()
  let shown = null, show = 0, clock = 0, goal = null, offer = null, steps = null, inside = false, entered = false
  const near = (s) => close.has(s)
  const fight = () => ctx.mobs.nearest(ctx.player.position, 6, (m) => !m.dead && !/woolly|rootling|clucker|longear|wolf/.test(m.kind)) !== null

  /** Where to look for an ore: first the old mine, and once there the nearest one, also behind rock. */
  function mine(p, name) {
    const id = FROM[name] ?? name, at = id.endsWith('_ore') ? land.ore(id, p) : land.find(id, p, 9, 4, 1), cave = world.places.cave
    if (land.inMine(p)) inside = true; else if (!cave || Math.hypot(p.x - cave.x, p.z - cave.z) > 40) inside = false
    if (at && (inside || !cave || (id.endsWith('_ore') && at.distanceTo(p) < 7))) return { at, icon: 'pickaxe', label: id.endsWith('_ore') ? bag.info(name).name : 'Stone' }
    return { at: cave ?? at, icon: 'pickaxe', label: 'Mine' }
  }
  /** The next trunk. The one that lies in the camp is no tree. */
  function log(p) { const at = land.tree(p); return { id: 'wood', at, icon: 'axe', label: 'Wood', lies: !!at && world.metaOf(...world.cellAt(at)) > 0 } }
  function choose(p) {
    // Planks that were made already count as wood.
    const wood = planks(bag), bench = takes('workbench', 'plank') + (stock(bag, 'stick') < takes('workbench', 'stick') ? 1 : 0), handle = stock(bag, 'stick') < 2 ? 1 : 0, can = (id) => offer === id, key = input.touch ? 'Make' : input.device === 'pad' ? 'Up' : 'F'
    if (nights.won) return { id: 'wait', title: 'The frontier is safe', rows: ['You did it'] }
    if (nights.beast) return { id: 'beast', title: 'The last night', rows: [beacons.all ? 'Beat the beast' : nights.until] }
    if (nights.called) return { id: 'wait', title: 'The last night', rows: ['Take your best sword. It is coming'] }
    if (!hasTool(bag, 'pick', 1)) {
      if (can('wood_pick')) return { id: 'make', make: 'wood_pick', rows: [`Press ${key} to make a pick`] }
      const l = log(p), per = planks({ slots: [{ id: 'wood', count: 1 }] }), of = Math.ceil((takes('wood_pick', 'plank') + 1) / per)
      return { ...l, rows: [{ text: l.lies ? 'Dig the log' : 'Dig wood from a tree', count: Math.min(of, Math.floor(wood / per)), of }] }
    }
    if (!hasTool(bag, 'pick', 2)) {
      const rock = stock(bag, 'cobble'), need = takes('stone_pick', 'cobble')
      if (can('stone_pick')) return { id: 'make', make: 'stone_pick', rows: [`Press ${key} to make a stone pick`] }
      if (can('workbench')) return { id: 'make', make: 'workbench', rows: [`Press ${key} to make a workbench`] }
      if (!near('workbench') && !bag.count('workbench') && wood < bench) { const l = log(p); return { ...l, rows: [{ text: l.lies ? 'Dig the log. Planks' : 'Planks for a workbench', count: wood, of: bench }] } }
      if (rock < need) return { id: 'dig', name: 'stone', rows: [{ text: 'Dig stone in the mine', count: rock, of: need }], ...mine(p, 'stone') }
      if (!near('workbench')) return bag.count('workbench') ? { id: 'place', name: 'workbench', rows: [`Press ${key} to put the workbench down`] } : { id: 'make', make: 'workbench', rows: [`Press ${key} to make a workbench`] }
      return { ...log(p), rows: [{ text: 'Wood for the handle', count: 0, of: 1 }] }
    }
    const land1 = beacons.next
    if (!land1) return { id: 'call', title: 'All four burn', rows: ['Wake the old beacon in the camp', `The beast comes ${land.sky.still === 'day' ? 'after day' : 'in night'} ${nights.last}`], at: sites.home.at, icon: 'flag', label: 'Camp' }
    if (beacons.ready(land1.id, bag)) return { id: 'light', site: sites[land1.id], title: `${land1.name} beacon`, rows: [beacons.near(p) === sites[land1.id] ? `Light it with ${input.touch ? 'Use' : input.device === 'pad' ? 'Y' : 'E'}` : 'Bring everything to the beacon'], at: sites[land1.id].at, icon: 'fire', label: land1.name, color: land1.color }
    const needs = beacons.needs(land1.id), rows = needs.map((n) => ({ text: bag.info(n.name).name, count: Math.min(n.of, beacons.has(land1.id, n.name) + bag.count(n.name)), of: n.of })), miss = needs.find((n) => beacons.has(land1.id, n.name) + bag.count(n.name) < n.of), tier = ORE_TIER[miss.name] ?? 0
    if (!hasTool(bag, 'pick', tier)) {
      if (can('iron_pick')) return { id: 'make', make: 'iron_pick', rows: [`Press ${key} to make an iron pick`] }
      const iron = takes('iron_pick', 'iron')
      if (bag.count('iron') < iron) return { id: 'dig', name: 'iron_ore', title: 'For an iron pick', rows: [{ text: 'Iron', count: bag.count('iron'), of: iron }], ...mine(p, 'iron') }
      const table = !near('workbench') && !bag.count('workbench'), want = (table ? bench : 0) + handle
      return wood < want ? { ...log(p), title: 'For an iron pick', rows: [{ text: table ? 'Planks for a workbench' : 'Planks for the handle', count: wood, of: want }] } : { id: 'bench', title: 'For an iron pick', rows: [near('workbench') ? `Press ${key}` : bag.count('workbench') ? `Press ${key} to put the workbench down` : 'Go to a workbench or make one'], name: 'workbench', at: land.find('workbench', p, 24, 8) }
    }
    return { id: 'dig', name: FROM[miss.name] ?? (miss.name === 'cobble' ? 'stone' : miss.name), title: `${land1.name} beacon`, rows, ...mine(p, miss.name === 'cobble' ? 'stone' : miss.name), color: land1.color }
  }

  /** Puts the workbench on free ground in front of the player, or beside him. */
  function put(id) {
    const p = ctx.player, at = p.position
    for (const [turn, far] of [[0, 2.2], [0, 1.6], [0, 1.15], [0.7, 1.7], [-0.7, 1.7], [1.57, 1.3], [-1.57, 1.3], [3.14, 1.3]]) {
      const a = p.yaw + turn, [x, y, z] = world.cellAt({ x: at.x + Math.sin(a) * far, y: at.y + 0.1, z: at.z + Math.cos(a) * far })
      for (const v of [y, y + 1, y - 1]) {
        if (world.solid(x, v, z) || !world.solid(x, v - 1, z) || world.solid(x, v + 1, z) || world.taken(x, v, z)) continue
        if (world.link) { if (!world.link.puts(x, v, z, id)) return false; bag.take(id); clock = 0; return true }
        world.set(x, v, z, id); world.sound(world.blocks.of(id), 'place', world.center(x, v, z)); bag.take(id); clock = 0
        return true
      }
    }
    hud.toast('No room here. Dig some first')
    return true
  }
  const TOOL = /_(pick|sword|axe)$/
  const canPut = () => !offer && bag.count('workbench') > 0 && !near('workbench') && (goal?.id === 'place' || goal?.id === 'bench')

  const quest = {
    get goal() { return goal },
    get offer() { return offer },
    near,
    /** A new tool gets a place in the bar. The one in the hand stays there, unless it is a better pick. */
    make() { if (canPut()) return put('workbench'); if (!offer || !steps || !makeAll(bag, steps)) return false; ctx.audio.play('chop', { volume: 0.7 }); if (!points.made()) hud.toast(`Made: ${bag.info(offer).name}`, { tone: 'good' }); if (TOOL.test(offer)) { const was = bag.held; bag.hold(offer); if (!offer.endsWith('_pick') && TOOL.test(was ?? '')) bag.hold(was) } clock = 0; return true },
    update(dt, p, prompt) {
      if ((clock -= dt) <= 0) {
        clock = 0.3; close.clear()
        for (const s of STATIONS) if (land.find(s, p, 4, 3)) close.add(s)
        offer = steps = null
        for (const id of wanted(bag, near, beacons)) { const s = plan(bag, id, near); if (s) { offer = id; steps = s; break } }
        goal = choose(p)
        if (!entered && land.inCave(p) && p.y < land.start.at.y - 2) { entered = true; points.once('cave', 150, 'First cave'); ctx.moment('cave') }
      }
      if (!goal) return
      hud.objective(goal.rows, goal.title ?? 'Next')
      if (goal.at) hud.marker('goal', goal.at, { icon: goal.icon, label: goal.label, color: goal.color })
      if (input.pressed('make') && !quest.make()) ctx.audio.play('deny', { volume: 0.5 })
      // The offer is shown for a while. It stays when the goal waits for it.
      if (offer !== shown) { shown = offer; show = 6 } else show -= dt
      const ask = offer ? show > 0 || goal.id === 'make' || goal.id === 'bench' : canPut()
      if (!prompt && !input.touch && ask && !fight()) hud.prompt(input.device === 'pad' ? 'Up' : 'F', offer ? `Make ${bag.info(offer).name.toLowerCase()}` : 'Put the workbench down'); else if (!prompt) hud.prompt(null)
    },
  }
  return quest
}
