import { alarm, blastFx, edges, surface, THREE } from '@ploot/engine'

// A goal for the shooter: place a charge and get away before it goes off. It is placed by staying beside the mark for
// three seconds, then the clock runs and the marker shows where to go. The blast hits everybody near it, also the player.
//
//   { kind: 'charge', name: 'road block', say: 'Place the charge at the road block', done: 'It went off', at: [0, -11.8], away: [0, 12], par: 60, men: [...] }
//
// at is where it is placed, away where it is safe, both [x, z]. It pays like every other stage. With others the host
// counts the seconds, every screen shows the blast, and each player's own screen says whether it caught him.

/** Metres to place it, seconds to place it, metres the blast reaches, damage in the middle to men and to players, seconds the picture of it stays the goal. */
const NEAR = 2.4, PLACE = 3, REACH = 10, MEN = 260, OWN = 95, WATCH = 1.6
const PLACING = 0, TICKING = 1, GONE = 2, NOBODY = -1

export const charge = {
  done: (s) => s.load?.phase === GONE && s.load.left <= 0,
  label(s, g) { const c = s.load; return c?.phase === TICKING ? `Get away from the charge · ${Math.ceil(c.left)} s` : c?.phase === GONE ? s.done : c?.near ? `Placing the charge · ${Math.ceil(c.left)} s` : `${s.say} · ${Math.round(g.left())} m` },
  share: (s, g) => { const c = s.load; return !c ? 0 : c.phase === PLACING ? Math.max(0, 1 - g.left() / s.far) * 0.3 + (1 - c.left / PLACE) * 0.3 : c.phase === TICKING ? 0.6 + 0.4 * (1 - c.left / g.ctx.num('chargeFuse')) : 1 },
  step(s, g, dt) {
    const c = (s.load ??= begin(s, g)), { ctx } = g, { room } = ctx, told = room.state.charge, was = Math.ceil(c.left)
    const by = room.seats.find((o) => stands(o) && Math.hypot(o.player.position.x - c.at.x, o.player.position.z - c.at.z) < NEAR && Math.abs(o.player.position.y - c.at.y) < 1.6)
    c.near = !!by
    if (g.leads) {
      if (c.phase !== PLACING || by) c.left -= dt
      if (c.left <= 0 && c.phase !== GONE) turn(s, g, c.phase + 1, c.phase === PLACING ? by.n : c.who)
      if (room.together) room.state.charge = [g.n, g.i, c.phase, c.who, Math.max(0, Math.ceil(c.left))]
    } else if (told?.[0] === g.n && told[1] === g.i) {
      // The seconds between two messages are counted here.
      if (told[2] !== c.phase) turn(s, g, told[2], told[3])
      if (told[4] !== c.told) { c.told = told[4]; c.left = told[4] } else if (c.phase !== PLACING || by) c.left = Math.max(told[4] - 1, c.left - dt)
    }
    if (c.phase === TICKING && Math.ceil(c.left) !== was) ctx.audio.play('tick', { at: c.at, volume: c.left < 3 ? 1.4 : 0.9 })
    c.lamp.visible = c.phase === TICKING && c.left % 1 > (c.left < 3 ? 0.5 : 0.8)
  },
}

/** A person who is on his feet. Computers fight, they place nothing. */
const stands = (o) => !o.bot && !o.out && !(o.down >= 0) && !!o.player && !o.player.dead

function begin(s, g) {
  if (!s.at || !s.away || Math.hypot(s.at[0] - s.away[0], s.at[1] - s.away[1]) < REACH + 2) throw new Error(`Stage "${s.name}" of the kind charge needs at: [x, z], where it is placed, and away: [x, z], a safe place at least ${REACH + 2} metres from it`)
  const { ctx } = g, at = new THREE.Vector3(s.at[0], Math.max(0, ctx.physics.groundAt(s.at[0], s.at[1], 1.4)), s.at[1]), { object, lamp } = pack()
  object.position.copy(at); object.visible = false; ctx.scene.add(object); ctx.run.own({ dispose: () => object.removeFromParent() })
  return { phase: PLACING, left: PLACE, who: NOBODY, near: false, told: -1, at, object, lamp }
}

/** The next part of it: it lies there and ticks, or it goes off. */
function turn(s, g, phase, who) {
  const c = s.load, { ctx } = g, { room, hud, audio } = ctx
  c.phase = phase; c.who = who; c.object.visible = phase === TICKING
  if (phase === TICKING) { c.left = ctx.num('chargeFuse'); s.at = s.away; s.far = Math.max(1, g.left()); audio.play('reload'); hud.banner('The charge is set', `Get at least ${REACH} metres away`, 2.2); return }
  c.left = WATCH
  const from = c.at.clone().setY(c.at.y + 0.5), p = ctx.player, seat = room.seats.find((o) => o.n === who), far = p.eye.distanceTo(from)
  alarm(ctx, c.at, 60, 'player'); blastFx(ctx, { at: c.at, size: 'vehicle', dust: '#857c70' })
  // One screen says what it does to the men, the one of whoever has placed it. So he gets the points.
  const mine = who === room.me.n
  if (mine || (g.leads && (!seat || seat.bot || seat.gone))) ctx.mobs.blast(from, REACH, MEN, { knock: 8, cause: 'charge' })
  if (!p.dead && far < REACH && ctx.physics.sees(from, p.eye)) p.hurt(OWN * (1 - far / REACH), { from: c.at, knock: 5 })
  if (mine) ctx.moment('charge-blown', s.name)
}

/** Three blocks with a strap and a lamp that blinks. */
function pack() {
  const object = new THREE.Group(), part = (size, at, name, tint) => { const m = new THREE.Mesh(edges(new THREE.BoxGeometry(...size)), surface(name, { tint, space: 'object', base: false })); m.position.set(...at); m.castShadow = m.receiveShadow = true; object.add(m); return m }
  for (const x of [-0.13, 0, 0.13]) part([0.12, 0.09, 0.3], [x, 0.045, 0], 'canvas', '#7d7458')
  part([0.4, 0.1, 0.05], [0, 0.05, 0.06], 'fabric', '#34342e'); part([0.12, 0.045, 0.1], [0, 0.112, -0.05], 'plastic', '#2c2c2a')
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff3b24' })); lamp.position.set(0.03, 0.142, -0.05); object.add(lamp)
  return { object, lamp }
}
