import { angleDelta, Hunter, hunterFire, HunterMove, hunterTracks, THREE } from '@ploot/engine'
import { FALL, KIND, liftOf, RIFLE } from './tune.js'

// The hunter as one sees him. walk.js says where he is, how fast and which way; the body of the engine follows on a rail and does the rest:
// feet that stay where they stand, weight over them, the rifle, kneeling, the bolt.

const V = new THREE.Vector3(), EYE = new THREE.Vector3()

export async function createHunter(ctx, scene) {
  const body = await Hunter.load(ctx), move = new HunterMove(body), rail = { x: 0, z: 0, v: 0, way: 0 }, aim = new THREE.Vector3(), look = new THREE.Vector3(), hand = new THREE.Vector3(), fire = hunterFire(ctx, body, move), tracks = hunterTracks(scene.deer.stir, body, move), print = move.onStep
  /** Whether bark is where the low rifle would be: across his body, the muzzle ahead of his left side. Only the picture asks. */
  const tight = () => { const { land } = scene, bark = (a, d) => land.near(move.root.x + Math.sin(move.face + a) * d, move.root.z + Math.cos(move.face + a) * d, 0.16, near).some((k) => land.trunks[k * 4 + 3] > 1), turn = angleDelta(move.face, man.face); for (const a of [0.3, 0.65, 1, 1.3]) if (bark(a, 0.6) || bark(a, 0.95)) return 1
    // While he turns: also everything the muzzle would sweep over on the way.
    if (Math.abs(turn) > 0.4) for (let q = 0.2; q <= 1; q += 0.2) if (bark(turn * q + 0.4, 0.6) || bark(turn * q + 0.4, 1)) return 1; return 0 }
  const near = [], mid = new THREE.Vector3(), turn = new THREE.Quaternion(), to = { x: 0, z: 0 }, load = { hand: 1, way: 0, t: 0, on: 1, to }; let held = null, trunk = null
  /** What is on his shoulders, or goes there: the engine keeps it there. */
  function burden(dt, alpha) {
    const b = man.beside, LIFT = liftOf(b?.m ?? man.load), job = b?.there && b.job !== 'take' ? b.job : '', t = job ? Math.max(0, b.t - b.at - (1 - alpha) / 60) : 0, m = job === 'lift' ? b.m : job === 'lay' ? (t < LIFT.lies ? b.m : null) : man.load
    load.hand = man.hand; load.way = job === 'lift' ? 1 : job === 'lay' ? -1 : 0; load.t = t; load.on = job === 'lift' ? LIFT.on : LIFT.lies; load.round = m?.kind === 'boar' ? 1 : 0; load.one = !!KIND[m?.kind]?.hand; if (job === 'lay') { to.x = b.home?.x ?? man.x + Math.sin(b.yaw) * LIFT.ahead; to.z = b.home?.z ?? man.z + Math.cos(b.yaw) * LIFT.ahead } return m
  }
  /** Before the animals of this picture. */
  function hold(m) {
    const beast = m && scene.deer.beast(m.herd.id, m.i); if (held && held !== beast) held.held(null); held = null; if (!beast?.pose || !beast.middle(mid, turn)) return
    const { land } = scene, list = land.near(man.x, man.z, 1.1, near); let best = -1, d = 9; for (const k of list) { const q = Math.hypot(land.trunks[k * 4] - man.x, land.trunks[k * 4 + 1] - man.z) - land.trunks[k * 4 + 2]; if (q < d) { d = q; best = k } } trunk = best < 0 ? null : [land.trunks[best * 4], land.trunks[best * 4 + 1], land.trunks[best * 4 + 2]]
    held = beast; beast.held(move.load.frame(move.want.load, mid, turn, move.fists, scene.ground, trunk))
  }
  const down = { t: 0, sits: FALL.sits, rise: FALL.rise, up: FALL.up }
  let man = null, bolt = 0, touching = null; move.haste = 1.4; move.keep = true; body.object.visible = false
  const me = {
    body, move, /** Called with every foot that comes down: x, z, speed. */ onStep: null, /** The bolt is worked. */ onBolt: null,
    begin(walker) { man = walker; held?.held(null); held = null; bolt = 0; touching = null; move.rail = null; move.want.stance = 'stand'; move.want.aim = null; move.place(man.x, man.z, man.face, scene.ground); body.body.settle(); body.rifle.loose(); body.object.visible = true },
    hide() { man = null; held = null; body.object.visible = false },
    fire() { fire.fire(); bolt = RIFLE.wait },
    /** bones(member): where his hand lies on the coat, or null. */
    frame(dt, alpha, bones) {
      if (!man) return
      const w = move.want, a = man.was, k = (p, q) => p + (q - p) * alpha; rail.x = k(a.x, man.x); rail.z = k(a.z, man.z); rail.v = k(a.v, man.v); rail.way = a.way + (man.way - a.way) * alpha; if (Math.hypot(rail.x - move.root.x, rail.z - move.root.z) > 2.5) me.begin(man); move.rail = rail
      const aiming = man.aiming && man.v < 1.3 && (!man.gap || man.anyway || man.up >= 1) && (man.up > 0.6 || Math.abs(angleDelta(move.face, man.yaw)) < 0.8), b = man.beside, m = burden(dt, alpha), LIFT = liftOf(b?.m ?? man.load); w.load = m ? load : null; w.fall = man.fall ? Object.assign(down, { t: Math.max(0, man.fall.t - (1 - alpha) / 60) }) : null; move.haste = b?.there && (b.job === 'lay' || b.rises) && b.job !== 'take' ? 1.05 / (b.rises ? (b.job === 'lift' ? LIFT.slowUp : 0.9) : LIFT.slowDown) : 1.4; w.speed = man.goal > 0 ? Math.max(man.goal, 0.25) : 0; w.style = man.load && !load.one ? 'haul' : man.runs || man.v > 2.4 ? 'run' : man.low > 0.4 && !b ? 'crouch' : aiming || man.up > 0.4 ? 'stalk' : man.v < 1 && man.goal < 1 ? 'slow' : 'walk'; w.way = rail.way; w.face = man.face
      w.stance = b?.there && !b.rises ? 'beside' : man.kneels ? 'kneel' : 'stand'; w.tuck = b || man.load ? 0 : tight(); w.ready = b ? 0 : aiming ? 1 : man.low > 0.5 ? 0.8 : man.runs ? 0.5 : 0.3
      const l = man.line(man.t); man.eyeAt(alpha, EYE); w.aim = aiming ? aim.copy(EYE).addScaledVector(l.dir, 60) : null; w.look = b?.there || man.runs ? null : look.copy(EYE).addScaledVector(l.dir, 30)
      if (b?.there && b.job === 'take') { const at = bones(b.m, V); if (at) { if (touching !== b) { touching = b; hand.copy(at) } w.touch = hand.copy(at) } } else { w.touch = null; touching = null }
      if (bolt > 0 && (bolt -= dt) <= 0) { move.cycle(); me.onBolt?.() }
      move.onStep = (x, z, speed, side) => { print(x, z, speed, side); me.onStep?.(x, z, speed) }
      move.step(dt); body.apply(dt, scene.ground); hold(m)
    },
    /** After the animals of this picture. */ tracks() { if (man) tracks() },
  }
  return me
}
