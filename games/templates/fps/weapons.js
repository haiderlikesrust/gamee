import { clamp, damp, Mob, THREE } from '@coinop/engine'

// The player's guns: what they are, how they fire, and how they look.

/** Looks sold as cosmetics. effect.key "skin" picks one by its value. */
const SKINS = {
  0: {},
  1: { main: '#f4f6f8', trim: '#e2483d', sleeve: '#f4f6f8' }, 2: { main: '#343844', trim: '#7f8cff', sleeve: '#2b2e38', glow: '#9aa4ff' }, 3: { main: '#f6c83a', trim: '#2f2a22', sleeve: '#f6c83a' },
  4: { main: '#6fae5b', trim: '#e9dfc4', sleeve: '#55763f' }, 5: { main: '#f28fb0', trim: '#ffffff', sleeve: '#f7c4d4', glow: '#7ff0ff' }, 6: { main: '#3d7fd6', trim: '#f2f4f8', sleeve: '#2d5fa3' },
  7: { main: '#8c5bd0', trim: '#ffd166', sleeve: '#5d3a94' }, 8: { main: '#d9643a', trim: '#33313a', sleeve: '#3c3942' }, 9: { main: '#dfe6ee', trim: '#39c6d8', sleeve: '#8b97a8', glow: '#7ff0ff' },
}

/** Every gun. Add an entry here and a slot in the list below to make a new one. */
function guns(n) {
  return {
    rifle: { name: 'Rifle', model: 'rifle', sound: 'rifle', auto: true, damage: n('rifleDamage'), rate: n('rifleRate'), magazine: Math.round(n('rifleMagazine')), spare: 160, spread: n('rifleSpread'), aimSpread: 0.003, pellets: 1, kick: 0.013, reload: 1.35, zoom: 48, range: 90, keep: 0.55 },
    pistol: { name: 'Pistol', model: 'pistol', sound: 'pistol', auto: false, damage: n('pistolDamage'), rate: n('pistolRate'), magazine: Math.round(n('pistolMagazine')), spare: Infinity, spread: 0.01, aimSpread: 0.0015, pellets: 1, kick: 0.024, reload: 1.0, zoom: 52, range: 80, keep: 0.7 },
    shotgun: { name: 'Shotgun', model: 'shotgun', sound: 'shotgun', auto: false, damage: n('shotgunDamage'), rate: n('shotgunRate'), magazine: Math.round(n('shotgunMagazine')), spare: 12, spread: 0.055, aimSpread: 0.036, pellets: 9, kick: 0.055, reload: 1.7, zoom: 58, range: 34, keep: 0.25 },
  }
}

export function createWeapons(ctx, player, fuel) {
  const { input, fx, audio, hud, coin, physics, camera, theme, time } = ctx
  const all = guns(ctx.num), slots = ['rifle', 'pistol'], look = { trim: theme.primary, glow: theme.accent, ...SKINS[Math.round(coin.bonus('skin')) % 10] }
  if (coin.unlocked('gold')) look.trim = '#e8b93c'
  const power = coin.effect('damage') * ctx.num('gunPower'), head = ctx.num('headshotMultiplier'), recoil = ctx.num('recoil')
  for (const g of Object.values(all)) { g.ammo = g.magazine; g.left = g.spare }
  let current = 'pistol', view = null, wait = 0, reloading = 0, swapping = 0, next = '', bloom = 0, heat = 0
  const stats = { shots: 0, hits: 0, boost: 1 }
  const dir = new THREE.Vector3(), tip = new THREE.Vector3(), end = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), shell = new THREE.Vector3()

  const equip = (id) => { current = id; view = ctx.viewModel(all[id].model, look); view.object.position.y = -0.7; reloading = 0; show() }
  const show = () => { const g = all[current]; hud.ammo(g.ammo, g.left, g.name); hud.slots(slots.map((s) => all[s].name), slots.indexOf(current)) }
  const swap = (id) => { if (id === current || swapping > 0 || !slots.includes(id)) return; swapping = 0.3; next = id; reloading = 0; audio.play('click', { volume: 1.4 }) }
  const reload = () => { const g = all[current]; if (reloading > 0 || g.ammo >= g.magazine || g.left <= 0) return; reloading = g.reload; view.reload(g.reload); audio.play('reload', { pitch: 1.35 / g.reload }) }

  function shoot() {
    const g = all[current]
    g.ammo--; wait = 1 / g.rate; stats.shots++
    const spread = THREE.MathUtils.lerp(g.spread, g.aimSpread, player.aim) * (1 + bloom * 1.6) * (player.grounded ? 1 : 1.7) * (player.crouching ? 0.75 : 1) * (1 + clamp(player.speed / 9) * 0.6 * (1 - player.aim))
    bloom = Math.min(1, bloom + 0.16); heat = Math.min(1, heat + 0.1)
    right.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1)
    view.weapon.tip.getWorldPosition(tip)
    const hurt = new Map()
    for (let i = 0; i < g.pellets; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread
      dir.copy(player.forward).addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize()
      const hit = physics.raycast(player.eye, dir, g.range, { layers: ['world', 'prop', 'enemy'] })
      if (hit) end.copy(hit.point); else end.copy(player.eye).addScaledVector(dir, g.range)
      if (i < 4) fx.tracer(tip, end, theme.accent)
      if (!hit) continue
      if (hit.owner instanceof Mob) {
        const crit = hit.tag === 'head', far = clamp((hit.distance - g.range * 0.3) / (g.range * 0.7)), dmg = g.damage * power * stats.boost * (1 - far * (1 - g.keep)) * (crit ? head : 1), old = hurt.get(hit.owner)
        if (old) { old.dmg += dmg; old.crit ||= crit } else hurt.set(hit.owner, { dmg, crit, point: hit.point.clone() })
      } else if (hit.tag === 'fuel') fuel.hit(hit.owner)
      else { fx.impact(hit.point, hit.normal, { color: theme.ground }); if (i === 0) audio.play('impact', { at: hit.point }) }
    }
    if (hurt.size) stats.hits++
    for (const [mob, h] of hurt) mob.hurt(h.dmg, { from: player.position, point: h.point, crit: h.crit, knock: g.pellets > 1 ? 6 : 1.4 })
    fx.muzzle(tip, player.forward, theme.accent, (g.pellets > 1 ? 1.8 : 1) * (1 - player.aim * 0.55))
    shell.copy(tip).addScaledVector(player.forward, -0.5); fx.debris(shell, { color: '#e8b552', count: 1, size: 0.035, speed: 2.4, dir: right, life: 0.8 })
    audio.play(g.sound, { vary: 0.05 }); view.kick(g.pellets > 1 ? 2.2 : current === 'pistol' ? 1.4 : 0.85)
    player.recoil(g.kick * recoil * (1 - player.aim * 0.35), (Math.random() - 0.5) * g.kick * recoil * 0.9); fx.shake(g.pellets > 1 ? 0.16 : 0.035)
    show()
    if (g.ammo <= 0) time.after(0.18, reload)
  }

  equip('rifle')
  return {
    stats,
    get name() { return all[current].name },
    /** Ammo for the guns that need it. Returns false when everything is full. */
    addAmmo() { let any = false; for (const g of Object.values(all)) if (g.spare < Infinity && g.left < g.spare) { g.left = Math.min(g.spare, g.left + Math.ceil(g.spare * 0.5)); any = true } if (any) show(); return any },
    addShotgun() { if (!slots.includes('shotgun')) { slots.push('shotgun'); swap('shotgun'); return true } const g = all.shotgun; if (g.left >= g.spare) return false; g.left = g.spare; show(); return true },
    update(dt) {
      const g = all[current], on = player.enabled && !player.dead
      wait -= dt; bloom = damp(bloom, 0, 7, dt); heat = damp(heat, 0, 2, dt)
      if (swapping > 0) { const half = swapping > 0.15; swapping -= dt; if (half && swapping <= 0.15) { equip(next); view.kick(-0.6) } }
      if (reloading > 0) { reloading -= dt; if (reloading <= 0) { const take = Math.min(g.magazine - g.ammo, g.left); g.ammo += take; g.left -= take; show() } }
      const aiming = on && input.down('aim') && reloading <= 0 && !player.sprinting && swapping <= 0
      player.aim = damp(player.aim, aiming ? 1 : 0, 16, dt); player.aimFov = g.zoom
      if (on) {
        slots.forEach((s, i) => { if (input.pressed(`slot${i + 1}`)) swap(s) })
        const i = slots.indexOf(current)
        if (input.pressed('next')) swap(slots[(i + 1) % slots.length]); if (input.pressed('prev')) swap(slots[(i + slots.length - 1) % slots.length])
        if (input.pressed('reload')) reload()
        if ((g.auto ? input.down('fire') : input.pressed('fire')) && swapping <= 0) {
          if (g.ammo > 0 && wait <= 0) { reloading = 0; shoot() } else if (g.ammo <= 0) { if (g.left > 0) reload(); else if (input.pressed('fire')) { audio.play('empty'); swap('pistol') } }
        }
      }
      hud.spread((g.spread * 260 * (1 + bloom * 1.6) + clamp(player.speed / 9) * 7 + (player.grounded ? 3 : 10)) * (1 - player.aim)); hud.crosshair(player.aim > 0.7 ? 'dot' : 'cross')
      view.update(dt, { speed: player.speed, grounded: player.grounded, aim: player.aim, lookX: player.turned.x, lookY: player.turned.y, sliding: player.sliding, sprinting: player.sprinting })
    },
  }
}
