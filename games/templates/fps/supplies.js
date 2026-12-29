// What lies around: chests of ammunition, guns of those who fell, and the field
// store at the tent, where the coin is spent.

const REST = 25

/** place.ammo: chests as [x, z]. place.store: { at: [x, z], reach }. */
export function createSupplies(ctx, guns, place) {
  const { hud, input, coin, player: p } = ctx, { store: shop } = place, boxes = place.ammo.map(([x, z]) => ({ x, z, wait: 0 })), dropped = []
  let shown = '', chosen = null, dry = false

  /** The fight waits while the shop is open. What is bought works at once. */
  const store = () => { if (hud.openShop()) ctx.moment('store-opened') }
  const take = (d) => {
    if (!guns.grab(d.gun)) return false
    d.mob.body.weapon.object.visible = false; dropped.splice(dropped.indexOf(d), 1); ctx.audio.play('pickup')
    return true
  }
  const carried = (d) => guns.slots.some((s) => s.kind === d.gun)
  /** What E does here, the closest thing first. */
  const near = () => {
    // E helps a friend up first.
    if (ctx.room.seats.some((s) => !s.me && s.down >= 0 && s.player && s.player.position.distanceTo(p.position) < 2.4)) return null
    let best = null, far = 2.1
    for (const d of dropped) {
      if (carried(d)) continue
      const q = Math.hypot(d.mob.position.x - p.position.x, d.mob.position.z - p.position.z); if (q < far && Math.abs(d.mob.position.y - p.position.y) < 1.5) { far = q; best = { text: `Take the ${d.name.toLowerCase()}`, act: () => take(d) && ctx.moment('gun-found', d.gun) } } }
    if (!best && hud.hasShop && Math.hypot(shop.at[0] - p.position.x, shop.at[1] - p.position.z) < shop.reach) best = { text: `Field store: spend ${coin.symbol}`, act: store }
    return best
  }
  return {
    /** The gun of a man who fell can be taken. */
    leave(mob, gun, name) { dropped.push({ mob, gun, name }); if (dropped.length > 8) dropped.shift() },
    boxes,
    update(dt) {
      for (const b of boxes) {
        b.wait -= dt
        if (b.wait > 0 || Math.hypot(b.x - p.position.x, b.z - p.position.z) > 1.7 || p.position.y > 2) continue
        const more = guns.grenades < ctx.num('grenades')
        if (!guns.addAmmo(0.6) && !more) continue
        guns.grenades = Math.max(guns.grenades, ctx.num('grenades')); guns.addAmmo(0.01); b.wait = REST; ctx.audio.play('reload-rifle'); hud.toast('Ammunition and grenades taken')
      }
      for (let i = dropped.length - 1; i >= 0; i--) if (!ctx.mobs.list.includes(dropped[i].mob)) dropped.splice(i, 1)
      // Rounds for a gun he has are taken in passing.
      const own = dropped.find((d) => carried(d) && Math.hypot(d.mob.position.x - p.position.x, d.mob.position.z - p.position.z) < 1.3 && Math.abs(d.mob.position.y - p.position.y) < 1.5)
      if (own) take(own)
      chosen = near()
      const text = chosen?.text ?? '', now = text + input.device
      // On a phone the line itself is the button.
      if (now !== shown) { shown = now; if (input.touch) hud.hold(text || null, '', () => chosen?.act()); else hud.prompt(text ? (input.device === 'pad' ? 'X' : 'E') : null, text) }
      if (chosen && input.take('interact')) chosen.act()
      // With nothing left in any gun the closest chest is shown from everywhere, also when it is behind the player.
      const none = guns.slots.every((s) => s.ammo + s.left <= 0), far = (b) => Math.hypot(b.x - p.position.x, b.z - p.position.z)
      if (none && !dry) hud.toast('No rounds left. The closest ammunition is marked', { tone: 'bad', seconds: 5 })
      dry = none
      const best = none ? boxes.filter((b) => b.wait <= 0).sort((a, b) => far(a) - far(b))[0] : null
      for (const [i, b] of boxes.entries()) if (b === best) hud.marker(`ammo${i}`, { x: b.x, y: 1, z: b.z }, { label: 'Ammunition', color: '#d9c98a', edge: true })
      else if (b.wait <= 0 && guns.full < 0.35 && far(b) < 30) hud.marker(`ammo${i}`, { x: b.x, y: 1, z: b.z }, { label: 'Ammunition', color: '#d9c98a', edge: false })
    },
  }
}
