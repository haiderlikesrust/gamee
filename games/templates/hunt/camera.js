import { angleDelta, clamp, RifleGlass, smooth, THREE } from '@ploot/engine'

// Behind his right shoulder, or the left one where a trunk is in the way, close enough to be there and far enough to see how he walks. It never goes through a trunk or into the
// ground. When the rifle is up the picture changes to the glass: then the camera is his eye, and its middle is the line of the bullet.

const V = new THREE.Vector3(), W = new THREE.Vector3(), O3 = new THREE.Vector3(), O = new THREE.Vector2(), Q = new THREE.Quaternion(), FULL = 0.9
const AROUND = [0.5, -0.5, 0.95, -0.95], BACK = 2.45, SIDE = 0.56, OUT = 1.05, FOV = 54, /** Metres beside his middle at which one sees past him. */ PAST = 0.72

export function createCamera(ctx, scene, hunter) {
  const { camera, renderer } = ctx, glass = new RifleGlass(renderer.canvas.parentElement), at = new THREE.Vector3(), hip = new THREE.Vector3(), spot = { at: new THREE.Vector3(), radius: 1.6 }
  let near = 0, wary = 0, clear = 0, gaze = 0, jolt = 0, joltSide = 1, joltT = 0, man = null, far = BACK, high = 1.5, zoom = 0, fast = 0, scoped = false, fresh = true, dark = 0, lead = 0, bob = 0, heavy = 0, /** He works with both hands at something before him: the picture comes round to his side and closer, so that one sees it. */ craft = 0, /** From where he looked when he began to where he works. */ work = { yaw: 0, pitch: 0, by: 0, back: 0 }, at0 = null, hand = SIDE, swing = SIDE, since = 0, round = 0, turn = 0
  /** The picture jumps: nothing of the last one may stay in it. */
  const cut = () => { renderer.cut = 4; if (renderer.shadow) renderer.shadow.stale = true }
  const veil = document.createElement('div'); veil.style.cssText = 'position:absolute;inset:0;background:#050506;opacity:0;pointer-events:none'; renderer.canvas.parentElement.append(veil)
  // The tube of the glass is painted now, and again when the window has another size, so that nothing stops when he aims.
  const paint = () => glass.ready(renderer.canvas.clientWidth, renderer.canvas.clientHeight); paint()
  /** How much room there is behind this shoulder, 0 to 1, and half of that where a trunk would stand between it and him. h: 1 right, -1 left. */
  const free = (s, c, cp, sp, side, back, h) => { V.set(hip.x - c * side * h, hip.y, hip.z + s * side * h); const a = Math.min(1, scene.land.trunk(hip, at.copy(V).sub(hip).setLength(side + 0.25).add(hip)) / (side + 0.25)); W.set(V.x - s * cp * back, V.y - sp * back, V.z - c * cp * back); return a < 0.98 ? a * 0.4 : Math.min(1, scene.land.trunk(V, W) / back) * (scene.land.trunk(hip, W) < hip.distanceTo(W) * 0.98 ? 0.5 : 1) }
  const me = {
    get scoped() { return scoped }, cut, /** The animal in the glass gets the sharp shadows. */ target: null, /** Something is after him: the picture goes wider around his shoulder, so that he does not hide what comes straight at him. */ threat: false, /** Where that one is: the picture goes as far to the side as it takes to see past him. */ comer: null, /** Where the one stands that warns him: the picture draws in on it a little, as eyes do. */ stare: null, /** A wolf that leaps at him: closer and lower, until he has it off. */ leap: null, /** 0 to 1: the picture goes dark, for what a game without blood does not show. */ dim: 0,
    /** He is knocked over: the picture gets the blow too, and comes to rest. */ jolt(side) { jolt = 1; joltT = 0; joltSide = side },
    follow(walker) { jolt = near = wary = craft = clear = me.dim = 0; me.threat = false; me.comer = null; me.leap = me.stare = null; gaze = 0; man = walker; fresh = true; scoped = false; hand = swing = SIDE; since = 0; far = BACK; zoom = fast = dark = lead = round = turn = 0 },
    off() { man = null; scoped = false; glass.show(0); veil.style.opacity = '0'; renderer.post.glass = 0; if (renderer.shadow) renderer.shadow.focus = null; hunter.body.object.visible = false },
    frame(dt, alpha) {
      if (!man) return
      const now = man.scoped; if (now !== scoped) { scoped = now; dark = 1; cut() } if (dark > 0) dark = Math.max(0, dark - dt / 0.16); const shut = Math.max(0.85 * dark * dark, me.dim); veil.style.opacity = shut > 0 ? shut.toFixed(2) : '0'
      renderer.post.glass = scoped ? 1 : 0; hunter.body.object.visible = !scoped; if (scoped) return eye(alpha); glass.show(0); if (!man.wish.aim) paint()
      const a = man.was, x = a.x + (man.x - a.x) * alpha, z = a.z + (man.z - a.z) * alpha, low = Math.max(smooth(man.low) * 0.22, smooth(man.knee) * 0.64, man.down * 0.72), b = man.beside?.there ? 1 : 0, k = (r) => (fresh ? 1 : 1 - Math.exp(-dt * r))
      zoom += (smooth(man.up) - zoom) * k(12); fast += (clamp((man.v - 2) / 1.6) - fast) * k(2.5); lead += (b - lead) * k(2); heavy += ((man.load || (b && (man.beside.job === 'lift' || man.beside.job === 'lay')) ? 1 : 0) - heavy) * k(1.8); craft += ((b && !man.beside.rises && (man.beside.job === 'skin' || man.beside.job === 'hang') ? 1 : 0) - craft) * k(1.7); if (!b) at0 = null; else if (!at0) at0 = { yaw: angleDelta(man.yaw, man.beside.yaw), pitch: (man.beside.job === 'hang' ? -0.3 : -0.12) - man.pitch, by: man.beside.job === 'hang' ? -1.85 : 0.95, back: man.beside.job === 'hang' ? 0.35 : 1.25 }; if (at0) Object.assign(work, at0)
      const o1 = me.stare, sees = o1 && Math.cos(Math.atan2(o1.x - x, o1.z - z) - man.yaw) > 0.85; gaze += ((sees ? 1 : 0) - gaze) * k(sees ? 1.6 : 2.6)
      wary += ((me.threat ? 1 : 0) - wary) * k(me.threat ? 3.4 : 1.2); const u = me.leap, holds = u && u.how !== 2 && u.at > -0.42 && u.free < 0.2; near += ((holds ? 1 : 0) - near) * k(holds ? 6.5 : 1.7); const calm = wary * (1 - zoom), ground = scene.land.height(x, z), want = ground + 1.52 - low - 0.16 * near * (1 - man.down); high = fresh ? want : high + (want - high) * k(9); bob += dt * man.v * 2.1
      turn += (round * (1 - zoom) - turn) * k(3.2); hip.set(x, high, z); const yaw = man.yaw + lead * 0.75 + turn + (work.by + work.yaw) * craft, pitch = man.pitch - lead * 0.22 + (work.pitch - 0.1) * craft, s = Math.sin(yaw), c = Math.cos(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), back = BACK - 1.05 * zoom + 0.35 * fast + 0.5 * lead + 0.45 * smooth(man.low) * (1 - zoom) + 1.0 * heavy + 0.7 * man.down + 0.5 * calm - 1.05 * near - work.back * craft
      // Something comes at him: how far beside him the picture must stand on that side, so that he does not hide it.
      const c1 = me.comer, on = c1 ? (c1.x - x) * s + (c1.z - z) * c : 0, off = c1 ? (c1.z - z) * s - (c1.x - x) * c : 0, past = (h) => (on > 0.4 && on < 16 && (Math.abs(h) + 0.42) * on + off * Math.sign(h) * back > -PAST * (back + on) ? clamp((PAST * (back + on) - off * Math.sign(h) * back) / Math.max(1.1, on), 0, 2.3) : 0), hides = (h) => 0.45 * clamp((past(h) - 1) / 1.2)
      // Which shoulder: it changes over when the other one has clearly more room, and comes back to the right when that has been free for a while.
      // With a trunk right behind him it stands further out, beside that trunk.
      since += dt; if (since > 0.4 || fresh) {
        const at1 = hand, mine = free(s, c, cp, sp, Math.abs(hand), back, Math.sign(hand)) - hides(hand); let best = mine + (Math.abs(at1) === SIDE ? 0.2 : 0.1)
        if (mine < 0.75 || (at1 !== SIDE && since > 1.4)) for (const h of [SIDE, -SIDE, OUT, -OUT]) { const f = h === at1 ? 0 : free(s, c, cp, sp, Math.abs(h), back, Math.sign(h)) - hides(h) + (h === SIDE && at1 !== SIDE ? 0.13 : 0); if (f > best) { best = f; hand = h } } if (hand !== at1) since = 0
        // No room behind either shoulder: it goes round him a little, to the side where there is some, and looks half back to where he goes.
        const roomy = (r) => { const n = Math.sin(yaw - turn + r), m = Math.cos(yaw - turn + r); return free(n, m, cp, sp, Math.abs(hand), back, Math.sign(hand)) }, here = roomy(round)
        if (round && roomy(0) > 0.7) { round = 0; since = 0 } else if (here < 0.55) { let most = here + 0.15; for (const r of AROUND) { const f = roomy(r) - Math.abs(r) * 0.12; if (f > most) { most = f; round = r; since = 0 } } }
      }
      swing = fresh ? hand : swing + (hand - swing) * k(4.5); { const more = Math.max(0, past(swing) - Math.abs(swing) - 0.42 * calm) * (1 - zoom) * (1 - near); clear += (more - clear) * k(more > clear ? 6 : 1.6) } const side = Math.abs(swing) * (1 - 0.2 * zoom) + 0.45 * heavy + 0.42 * calm + near * (0.8 - 0.5 * man.down) - 0.3 * craft + clear, over = Math.sign(swing) || 1
      // First to the side of his head, then back from there: both only as far as there is room.
      V.set(hip.x - c * side * over, hip.y, hip.z + s * side * over); let room = scene.land.trunk(hip, V); if (room < side + 0.2) V.lerpVectors(hip, V, clamp((room - 0.2) / side, 0, 1))
      W.set(V.x - s * cp * back, V.y - sp * back + 0.16 * (1 - zoom) + 0.18 * heavy + 0.3 * calm, V.z - c * cp * back); const long = V.distanceTo(W); room = Math.min(long, scene.land.trunk(V, at.copy(W).sub(V).setLength(long + 0.3).add(V)) - 0.25); room = Math.max(0.35, room); far = room < far ? far + (room - far) * k(26) : far + (room - far) * k(5.5)
      // Pressed against him by a trunk behind, it rises over his shoulder and he is not drawn while it would be in his coat.
      at.lerpVectors(V, W, clamp(far / long)); at.y += 0.45 * clamp((1.3 - far) / 0.9); if (far < 0.8 && !b) hunter.body.object.visible = false; const floor = scene.land.height(at.x, at.z) + 0.32; if (at.y < floor) at.y = floor
      camera.position.copy(at); camera.position.y += Math.sin(bob * 2) * 0.006 * clamp(man.v / 2); camera.rotation.set(0, 0, 0); /* So far beside him it looks back a little, or he would leave the picture. */ const to = yaw - turn * 0.45 + 0.13 * clear * over; W.set(Math.sin(to) * cp, sp - 0.03 - 0.05 * calm, Math.cos(to) * cp); if (near > 0.01) { O3.set(x + Math.sin(man.face) * 0.2, ground + 1.15 - 0.8 * man.down, z + Math.cos(man.face) * 0.2).sub(camera.position).normalize(); W.lerp(O3, 0.62 * near).normalize() } camera.lookAt(W.add(camera.position)); if (jolt > 0.01) { joltT += dt; jolt *= Math.exp(-dt * 4.2); camera.rotateZ(joltSide * 0.075 * jolt * Math.cos(joltT * 15)); camera.rotateX(0.05 * jolt * Math.sin(joltT * 21)) } lens(FOV - 13 * zoom + 5 * fast - 10 * calm - 13 * gaze * (1 - zoom) - 7 * craft, 0.08); fresh = false
      hunter.body.see(camera, renderer.height); if (renderer.shadow) { spot.at.copy(hunter.body.pose.hips.at).y -= 0.1; spot.radius = 1.6; renderer.shadow.focus = spot }
    },
  }
  /** Through the glass. */
  function eye(alpha) {
    const l = man.line(man.t - (1 - alpha) / 60); man.eyeAt(alpha, camera.position); camera.lookAt(W.copy(camera.position).add(l.dir)); lens((man.zoomed * 180) / Math.PI / FULL, 0.3); hunter.move.scope(V, Q, O); const c = renderer.canvas; glass.show(1, c.clientWidth, c.clientHeight, O.x, O.y)
    if (renderer.shadow) { const t = me.target; if (t) { spot.at.set(t.x, scene.land.height(t.x, t.z) + 0.85, t.z); spot.radius = 2.2; renderer.shadow.focus = spot } else renderer.shadow.focus = null } fresh = true
  }
  function lens(fov, near) { if (Math.abs(camera.fov - fov) > 0.01 || camera.near !== near) { camera.fov = fov; camera.near = near; camera.far = 900; camera.updateProjectionMatrix() } }
  return me
}
