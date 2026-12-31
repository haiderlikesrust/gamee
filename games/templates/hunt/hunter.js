import { angleDelta, Hides, Hunter, hunterFire, HunterMove, hunterTracks, THREE } from '@ploot/engine'
import { hideAt } from './skin.js'
import { FALL, KIND, liftOf, MAUL, RIFLE, SKIN } from './tune.js'

// The hunter as one sees him. walk.js says where he is, how fast and which way; the body of the engine follows on a rail and does the rest:
// feet that stay where they stand, weight over them, the rifle, kneeling, the bolt.

const V = new THREE.Vector3(), EYE = new THREE.Vector3()

export async function createHunter(ctx, scene) {
  const body = await Hunter.load(ctx), move = new HunterMove(body), rail = { x: 0, z: 0, v: 0, way: 0 }, aim = new THREE.Vector3(), look = new THREE.Vector3(), hand = new THREE.Vector3(), fire = hunterFire(ctx, body, move), tracks = hunterTracks(scene.deer.stir, body, move), print = move.onStep
  /** Whether bark is where the low rifle would be: across his body, the muzzle ahead of his left side. Only the picture asks. */
  const tight = () => { const { land } = scene, bark = (a, d) => land.near(move.root.x + Math.sin(move.face + a) * d, move.root.z + Math.cos(move.face + a) * d, 0.16, near).some((k) => land.trunks[k * 4 + 3] > 1), turn = angleDelta(move.face, man.face); for (const a of [0.3, 0.65, 1, 1.3]) if (bark(a, 0.6) || bark(a, 0.95)) return 1
    // While he turns: also everything the muzzle would sweep over on the way.
    if (Math.abs(turn) > 0.4) for (let q = 0.2; q <= 1; q += 0.2) if (bark(turn * q + 0.4, 0.6) || bark(turn * q + 0.4, 1)) return 1; return 0 }
  const near = [], mid = new THREE.Vector3(), turn = new THREE.Quaternion(), to = { x: 0, z: 0 }, load = { hand: 1, way: 0, t: 0, on: 1, to }, hides = new Hides(ctx, body, move, SKIN, scene.ground), at = { job: 'skin', key: null, body: null, c: 0, peel: 0, to: null }, half = [], hung = []; let held = null, trunk = null
  /** What is on his shoulders, or goes there: the engine keeps it there. */
  function burden(dt, alpha) {
    const b = man.beside, LIFT = liftOf(b?.m ?? man.load), job = b?.there && (b.job === 'lift' || b.job === 'lay') ? b.job : '', t = job ? Math.max(0, b.t - b.at - (1 - alpha) / 60) : 0, m = job === 'lift' ? b.m : job === 'lay' ? (t < LIFT.lies ? b.m : null) : man.load
    load.hand = man.hand; load.way = job === 'lift' ? 1 : job === 'lay' ? -1 : 0; load.t = t; load.on = job === 'lift' ? LIFT.on : LIFT.lies; load.round = m?.kind === 'boar' ? 1 : 0; load.one = !!KIND[m?.kind]?.hand; if (job === 'lay') { to.x = b.home?.x ?? man.x + Math.sin(b.yaw) * LIFT.ahead; to.z = b.home?.z ?? man.z + Math.cos(b.yaw) * LIFT.ahead } return m
  }
  /** The hide he takes, those at his pack and those in the camp. */
  function pelts(dt, alpha) {
    const b = man.beside, on = b?.there && (b.job === 'skin' || b.job === 'hang'), of = (m) => scene.deer.beast(m.herd.id, m.i); const run = man.hunt; hides.bare = !scene.stains?.much
    if (on) { const m = b.job === 'skin' ? b.m : (man.hides[0] ?? b.m); at.job = b.job; at.key = m; at.body = b.job === 'skin' ? of(m) : null; at.c = Math.max(0, (b.clock ?? 0) - (1 - alpha) / 60); at.peel = m.at.peel ?? 0; if (b.job === 'hang') { if (!man.hides.length) at.key = at; at.to = hideAt(run.home.filter((q) => q.skinned).length) } }
    half.length = 0; for (const m of run.taken) if (m.skin && !m.skinned && !m.home && !m.up) half.push({ key: m, body: of(m), peel: m.at.peel ?? 0 })
    if (hung.of !== run || hung.n !== run.home.length) { hung.of = run; hung.n = run.home.length; hung.length = 0; for (const m of run.home) if (m.hung) hung.push({ key: m, to: m.hung }) } hides.frame(dt, on ? at : null, man.hides, half)
  }
  /** An animal never falls as the rules think, so he does not stand quite where they say: on his way to a hide he comes to the belly as it really lies, and goes back to his line as he walks away. */
  const off = { x: 0, z: 0, yaw: 0, left: 0, of: null, on: false }, goal = { x: 0, z: 0, yaw: 0 }, spot = new THREE.Vector3()
  function shift(dt) {
    const b = man.beside, x0 = off.x, z0 = off.z, skins = b?.job === 'skin'; if (!skins) off.of = null
    if (skins && off.of !== b) {
      const body = scene.deer.beast(b.m.herd.id, b.m.i); off.of = b; off.on = false; off.left = Infinity
      for (const k of [0, -0.12, 0.12, -0.24]) if (hides.where(b.m, body, k, goal)) { if (Math.hypot(goal.x - b.goal.x, goal.z - b.goal.z) > 1.7) break; if (scene.land.near(goal.x, goal.z, 0.42, near).length) continue; off.on = true; spot.set(goal.x, 0, goal.z); goal.x -= b.goal.x; goal.z -= b.goal.z; goal.yaw = angleDelta(b.yaw, goal.yaw); break }
    }
    if (skins && off.on) { let left = 0, x = man.x, z = man.z; for (const p of b.there ? [] : b.way) { left += Math.hypot(p.x - x, p.z - z); x = p.x; z = p.z } const k = b.there ? 1 - Math.exp(-dt * 7) : off.left < 1e9 && off.left > 0.02 ? Math.min(dt * 5, Math.max(0, 1 - (left / off.left) ** 1.6)) : 0; if (b.there || left < off.left) { off.left = left; const ex = (goal.x - off.x) * k, ez = (goal.z - off.z) * k, much = Math.min(1, (1.3 * dt) / Math.max(1e-6, Math.hypot(ex, ez))); off.x += ex * much; off.z += ez * much; off.yaw += (goal.yaw - off.yaw) * k } }
    else if (man.v > 0.1) { const k = Math.exp((-dt * man.v) / 0.7); off.x *= k; off.z *= k; off.yaw *= k }
    rail.x += off.x; rail.z += off.z; const dx = off.x - x0, dz = off.z - z0; if (dt > 0 && man.v > 0.1 && (dx || dz)) { const vx = Math.sin(rail.way) * rail.v + dx / dt, vz = Math.cos(rail.way) * rail.v + dz / dt; rail.v = Math.min(2, Math.hypot(vx, vz)); if (rail.v > 0.1) rail.way = Math.atan2(vx, vz) }
    move.want.spot = skins && off.on && b.there ? spot : null
  }
  /** Before the animals of this picture. */
  function hold(m) {
    const beast = m && scene.deer.beast(m.herd.id, m.i); if (held && held !== beast) held.held(null); held = null; if (!beast?.pose || !beast.middle(mid, turn)) return
    const { land } = scene, list = land.near(man.x, man.z, 1.1, near); let best = -1, d = 9; for (const k of list) { const q = Math.hypot(land.trunks[k * 4] - man.x, land.trunks[k * 4 + 1] - man.z) - land.trunks[k * 4 + 2]; if (q < d) { d = q; best = k } } trunk = best < 0 ? null : [land.trunks[best * 4], land.trunks[best * 4 + 1], land.trunks[best * 4 + 2]]
    held = beast; beast.held(move.load.frame(move.want.load, mid, turn, move.fists, scene.ground, trunk))
  }
  /** The wolf that leaps at him: it gets the places on him that its paws and teeth are at, and what lies on the ground flies. */
  let fell = 0; const wolfHead = new THREE.Vector3()
  const comer = () => man.hunt?.wolves?.herd.members.find((m) => m.at.maul) ?? null
  let slid = 0
  function mauled(m) {
    { const f = man.fall; if (!f?.hard) slid = 0; else if (slid < 6 && f.t > 0.42 + slid * 0.055) { slid++; for (const w of [-0.5, 0, 0.5]) scene.deer.stir.skid(man.x + Math.sin(f.way + 1.57) * w * 0.5 + Math.sin(f.way) * 0.5, man.z + Math.cos(f.way + 1.57) * w * 0.5 + Math.cos(f.way) * 0.5, f.way + w, 5.5 - slid * 0.6) } }
    const u = m?.at.maul, beast = m && scene.deer.beast(m.herd.id, m.i), stir = scene.deer.stir; if (!u) { fell = 0; return } if (!beast) return; const s = m.at, side = Math.abs(Math.cos(s.yaw) * (man.x - s.x) - Math.sin(s.yaw) * (man.z - s.z)); beast.clutch = u.how === 1 || (!u.how && side < 0.5) ? move.clutched() : null
    const f = move.face, throws = (n, x, z, way, v) => { for (let i = 0; i < n; i++) stir.skid(x + Math.sin(way + 1.57) * (i / n - 0.5) * 0.7, z + Math.cos(way + 1.57) * (i / n - 0.5) * 0.7, way + (i / n - 0.5) * 1.6, v) }
    if (u.how === 1) { if (fell < 1 && u.at > 0.26) { fell = 1; throws(6, man.x - Math.sin(f) * 0.6, man.z - Math.cos(f) * 0.6, f + Math.PI, 5) } if (fell < 2 && u.at > 0.42) { fell = 2; throws(4, man.x - Math.sin(f) * 1.1, man.z - Math.cos(f) * 1.1, f + Math.PI, 3.5) } if (fell < 3 && u.free > MAUL.thrown[1] - 0.05) { fell = 3; throws(3, s.x, s.z, s.yaw, 4) } }
    else if (u.how === 2 && u.at > 0.2 + fell * 0.07 && fell < 5) { fell++; throws(2, s.x - Math.sin(s.yaw) * 0.3, s.z - Math.cos(s.yaw) * 0.3, s.yaw, 5) }
  }
  const down = { t: 0, sits: FALL.sits, rise: FALL.rise, up: FALL.up }
  let man = null, bolt = 0, touching = null; move.haste = 1.4; move.keep = true; body.object.visible = false
  const me = {
    body, move, /** 'cut', 'pull', 'roll', 'stow': what his hands do at a hide. */ set onHide(f) { hides.onDo = f }, /** Called with every foot that comes down: x, z, speed. */ onStep: null, /** The bolt is worked. */ onBolt: null,
    begin(walker, same = false) { man = walker; if (!same) { hides.begin(); hung.of = null } held?.held(null); held = null; bolt = 0; touching = null; move.rail = null; move.want.stance = 'stand'; move.want.aim = null; move.place(man.x, man.z, man.face, scene.ground); body.body.settle(); body.rifle.loose(); body.object.visible = true },
    hide() { man = null; held = null; hides.begin(); body.object.visible = false },
    fire() { fire.fire(); bolt = RIFLE.wait },
    /** bones(member): where his hand lies on the coat, or null. */
    frame(dt, alpha, bones) {
      if (!man) return
      const w = move.want, a = man.was, k = (p, q) => p + (q - p) * alpha; rail.x = k(a.x, man.x); rail.z = k(a.z, man.z); rail.v = k(a.v, man.v); rail.way = a.way + (man.way - a.way) * alpha; if (dt > 0) shift(dt); const wolf = comer(), leap = wolf?.at.maul; if (Math.hypot(rail.x - move.root.x, rail.z - move.root.z) > 2.5) me.begin(man, true); move.rail = rail; pelts(dt, alpha)
      const aiming = man.aiming && man.v < 1.3 && (!man.gap || man.anyway || man.up >= 1) && (man.up > 0.6 || Math.abs(angleDelta(move.face, man.yaw)) < 0.8), b = man.beside, m = burden(dt, alpha), LIFT = liftOf(b?.m ?? man.load); w.load = m ? load : null; w.fall = man.fall ? Object.assign(down, { t: Math.max(0, man.fall.t - (1 - alpha) / 60), under: man.fall.under ? MAUL.holds : 0, hard: man.fall.hard, side: man.fall.side }) : null; move.haste = b?.there && (b.job === 'lay' || b.rises) && b.job !== 'take' ? 1.05 / (b.rises ? (b.job === 'lift' ? LIFT.slowUp : 0.9) : LIFT.slowDown) : 1.4; w.speed = man.goal > 0 ? Math.max(man.goal, 0.25) : 0; w.style = man.load && !load.one ? 'haul' : man.runs || man.v > 2.4 ? 'run' : man.low > 0.4 && !b ? 'crouch' : aiming || man.up > 0.4 ? 'stalk' : man.v < 1 && man.goal < 1 ? 'slow' : 'walk'; w.way = rail.way; w.face = man.face + off.yaw
      w.stance = b?.there && !b.rises ? 'beside' : man.kneels ? 'kneel' : 'stand'; w.tuck = b || man.load ? 0 : tight(); w.ready = b ? 0 : aiming ? 1 : man.low > 0.5 ? 0.8 : man.runs ? 0.5 : 0.3
      const l = man.line(man.t); man.eyeAt(alpha, EYE); w.aim = aiming ? aim.copy(EYE).addScaledVector(l.dir, 60) : null; w.guard = !!leap && !man.load && !b && leap.how !== 2 && leap.at > -0.3 && leap.free < 0; w.look = man.fall?.under && wolf ? wolfHead.set(wolf.at.x, scene.land.height(wolf.at.x, wolf.at.z) + 0.8, wolf.at.z) : b?.there || man.runs ? null : look.copy(EYE).addScaledVector(l.dir, 30)
      if (b?.there && b.job === 'take') { const at = bones(b.m, V); if (at) { if (touching !== b) { touching = b; hand.copy(at) } w.touch = hand.copy(at) } } else { w.touch = null; touching = null }
      if (bolt > 0 && (bolt -= dt) <= 0) { move.cycle(); me.onBolt?.() }
      move.onStep = (x, z, speed, side) => { print(x, z, speed, side); me.onStep?.(x, z, speed) }
      move.step(dt); body.apply(dt, scene.ground); hides.after(hung); hold(m); mauled(wolf)
    },
    /** After the animals of this picture. */ tracks() { if (man) tracks() },
  }
  return me
}
