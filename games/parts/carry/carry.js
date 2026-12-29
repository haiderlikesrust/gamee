import { edges, surface, THREE } from '@ploot/engine'

// A goal for the shooter: fetch a heavy case and bring it to a place. Whoever comes close picks it up and is slower
// with it. A hard hit, a lost life or going down leaves it on the ground there, and anybody can pick it up again.
//
//   { kind: 'carry', name: 'case', say: 'Bring the case back to the tent', done: 'The case is safe', from: [-28, -20], at: [0, 40], par: 70, men: [...] }
//
// from is where it lies and at where it goes, both [x, z]. thing is another word for the case. It pays like every other
// stage. With others the host counts who has it, and every screen shows the same.

/** Metres to pick it up and to hand it in, share of the health that is a hard hit when it is lost at once, seconds nobody can pick it up after that. */
const REACH = 1.8, HOME = 3.5, HARD = 0.3, REST = 1.2, NOBODY = -1

export const carry = {
  done: (s) => !!s.load?.given,
  label: (s, g) => `${held(s) ? s.say : `Get the ${s.thing ?? 'case'}`} · ${Math.round(g.left())} m`,
  share: (s, g) => (held(s) ? 0.5 : 0) + Math.max(0, 1 - g.left() / s.far) * 0.5,
  step(s, g, dt) {
    const c = (s.load ??= begin(s, g)), { room } = g.ctx, q = holder(g.ctx, c), told = room.state.carry
    if (g.leads && !c.given) {
      c.wait -= dt
      if (!held(s)) { const who = c.wait > 0 ? null : room.seats.find((o) => stands(o) && flat(o.player.position, c.at) < REACH && Math.abs(o.player.position.y - c.at.y) < 1.6); if (who) hand(s, g, who.n) } else if (!q || lost(g.ctx, c, q, dt)) drop(s, g)
      else { follow(g.ctx, c, q); c.given = flat(q.position, c.to) < HOME }
      if (room.together) room.state.carry = [g.n, g.i, c.who, ...(held(s) ? [] : [c.at.x, c.at.y, c.at.z].map((v) => Math.round(v * 100) / 100))]
    } else if (!g.leads) {
      if (told?.[0] === g.n && told[1] === g.i) { if (told[2] === NOBODY) c.at.set(told[3], told[4], told[5]); if (told[2] !== c.who) hand(s, g, told[2]) }
      if (q) follow(g.ctx, c, q)
    }
    // Only for whoever brings it, once, on his own screen.
    if (c.who === room.me.n && !c.rung && flat(g.ctx.player.position, c.to) < HOME) { c.rung = true; free(g.ctx, c); g.ctx.moment('case-delivered', s.name) }
    show(g.ctx, c)
  },
}

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), held = (s) => !!s.load && s.load.who !== NOBODY
/** A person who is on his feet. Computers fight, they carry nothing. */
const stands = (o) => !o.bot && !o.out && !(o.down >= 0) && !!o.player && !o.player.dead
const holder = (ctx, c) => { const o = ctx.room.seats.find((x) => x.n === c.who); return o && stands(o) ? o.player : null }

function begin(s, g) {
  if (!s.from || !s.at) throw new Error(`Stage "${s.name}" of the kind carry needs from: [x, z], where the case lies, and at: [x, z], where it goes`)
  const { ctx } = g, ground = ([x, z]) => new THREE.Vector3(x, Math.max(0, ctx.physics.groundAt(x, z, 1.4)), z)
  const c = { who: NOBODY, at: ground(s.from), to: ground(s.at), object: box(), given: false, rung: false, wait: 0, pain: 0, health: 1, lives: 0, pace: null, turn: 0.5 }
  ctx.scene.add(c.object); ctx.smooth(c.object); ctx.run.own({ dispose: () => c.object.removeFromParent() })
  s.at = [c.at.x, c.at.z]; s.far = Math.max(1, g.left())
  // However the stage ends, he gets his speed back and the case stands where it belongs.
  const stop = ctx.time.every(0.1, () => { if (g.stage === s) return; stop(); free(ctx, c); if (c.who !== NOBODY) { c.at.copy(c.to); c.who = NOBODY } show(ctx, c) })
  return c
}

/** It changes hands, NOBODY puts it down. Everybody hears it on his own screen. */
function hand(s, g, who) {
  const { ctx } = g, { room, hud, audio } = ctx, c = s.load, me = room.me.n, was = c.who, thing = s.thing ?? 'case'
  c.who = who; c.pain = 0; c.lives = ctx.run.lives
  const q = holder(ctx, c); if (q) c.health = q.health / q.maxHealth
  if (who === me && !c.rung) { const p = ctx.player, slow = ctx.num('carrySlow'); c.pace = [p.walk, p.sprint]; p.walk *= slow; p.sprint *= slow; audio.play('pickup'); hud.toast(`You have the ${thing}. A hard hit makes you drop it`, { tone: 'good', seconds: 3 }) } else if (was === me) { free(ctx, c); audio.play('land'); hud.toast(`You dropped the ${thing}`, { tone: 'bad' }) } else hud.toast(who === NOBODY ? `The ${thing} is on the ground` : `${room.seats.find((o) => o.n === who)?.name} has the ${thing}`)
  s.at = who === NOBODY ? [c.at.x, c.at.z] : [c.to.x, c.to.z]; s.far = Math.max(1, g.left())
}
function drop(s, g) { const c = s.load; c.at.y = Math.max(0, g.ctx.physics.groundAt(c.at.x, c.at.z, c.at.y + 0.6)); c.wait = REST; hand(s, g, NOBODY) }
/** Hit hard, a life lost, or suddenly somewhere else. */
function lost(ctx, c, q, dt) {
  const now = q.health / q.maxHealth
  c.pain = Math.max(0, c.pain - HARD * dt) + Math.max(0, c.health - now); c.health = now
  return c.pain >= HARD || (q === ctx.player && ctx.run.lives < c.lives) || flat(q.position, c.at) > 6
}
const follow = (ctx, c, q) => { c.at.copy(q.position); if (q === ctx.player) c.lives = ctx.run.lives }
const free = (ctx, c) => { if (c.pace && ctx.player) [ctx.player.walk, ctx.player.sprint] = c.pace; c.pace = null }

/** In the left hand of whoever has it, or flat on the ground. */
function show(ctx, c) {
  const q = holder(ctx, c), o = c.object
  if (!q || c.rung) { const at = c.rung ? c.to : c.at; o.position.set(at.x, at.y + 0.1, at.z); o.rotation.set(0, c.turn, Math.PI / 2); return }
  const own = q === ctx.player, ahead = own ? 0.62 : 0.05, side = own ? 0.4 : 0.36, sin = Math.sin(q.yaw), cos = Math.cos(q.yaw)
  c.turn = q.yaw
  o.position.set(q.position.x + sin * ahead + cos * side, own ? q.eye.y - 0.62 : q.position.y + 0.5, q.position.z + cos * ahead - sin * side); o.rotation.set(0, q.yaw, 0)
}
/** 54 cm long, with a handle and two bands. Looks along its long side. */
function box() {
  const o = new THREE.Group(), part = (size, y, z, name, tint) => { const m = new THREE.Mesh(edges(new THREE.BoxGeometry(...size)), surface(name, { tint, space: 'object', base: false })); m.position.set(0, y, z); m.castShadow = m.receiveShadow = true; o.add(m) }
  part([0.2, 0.36, 0.54], 0, 0, 'metal-painted', '#5b6047')
  for (const z of [-0.17, 0.17]) part([0.212, 0.372, 0.03], 0, z, 'metal-bare', '#6a675f')
  part([0.03, 0.025, 0.2], 0.225, 0, 'rubber', '#2a2a28')
  return o
}
