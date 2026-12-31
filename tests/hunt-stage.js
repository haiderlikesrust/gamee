// The smallest world a hunt can live in: the real wood, the real rules, no picture. Bundled by hunt-kit.ts.
import { creature, Rng, THREE, readLand } from '@ploot/engine'
import { makeSure } from '../games/engine/sure'
import { createPlaces, outOf, sees } from '../games/templates/hunt/places.js'
import { createHunter } from '../games/templates/hunt/hunter.js'
import { createRun } from '../games/templates/hunt/run.js'
import { createHerds, family } from '../games/templates/hunt/herds.js'
import { createBot } from '../games/templates/hunt/bot.js'
import { alarmed, sense, WHY } from '../games/templates/hunt/senses.js'
import { atBay } from '../games/templates/hunt/bay.js'
import { createShots, meets } from '../games/templates/hunt/shot.js'
import { worthOf } from '../games/templates/hunt/points.js'
import { Walker } from '../games/templates/hunt/walk.js'
import { BED, CAMP, placeOf, SOLID } from '../games/templates/hunt/camp.js'
import { hideAt, hideOf } from '../games/templates/hunt/skin.js'
import * as TUNE from '../games/templates/hunt/tune.js'

makeSure()
export { atBay, hideAt, hideOf, creature, BED, CAMP, placeOf, SOLID, alarmed, createBot, createHerds, createPlaces, createRun, createShots, family, meets, outOf, Rng, sees, sense, THREE, TUNE, Walker, WHY, worthOf }
export const D = 1 / 60
let land = null, places = null
export const useLand = (bytes) => { land = readLand(bytes); places = createPlaces(land); return { land, places } }
export const wood = () => ({ land, places })
/** ctx as far as a hunt needs it. */
export function world(seed = 1) { let score = 0; const run = { active: true, boost: () => 1, add(n) { score += n; return n }, get score() { return score } }; return { scene: { add() {} }, renderer: { quality: 1 }, fx: { setLowHealth() {} }, room: { watched: false }, physics: { add: () => ({ move() {}, remove() {} }) }, run, player: null, rng: new Rng(seed), time: { now: 0 } } }
/** A hunt. step(keys): keys as the bot gives them. */
export function hunt({ seed = 1, level = 1, minutes = 5, tags = 3, rounds = 10, shy = 1, groups = [family(3), 2, family(3)], attacks = true, skinning = true, ctx = world(seed) } = {}) {
  const run = createRun(ctx, { land, places, level, minutes, tags, rounds, shy, groups, attacks, skinning }), heard = []; for (const k of ['flee', 'shot', 'hit', 'miss', 'lies', 'taken', 'goes', 'lifts', 'up', 'down', 'home', 'over', 'empty', 'turns', 'charges', 'rams', 'past', 'stopped', 'grazed', 'howls', 'hunts', 'bites', 'kills', 'fails', 'bays', 'rushes', 'leaves', 'growls', 'springs', 'misses', 'shoves', 'scared', 'lets', 'halts', 'cuts', 'hide', 'stops', 'room', 'hung', 'rears', 'huffs', 'feints', 'swats', 'thuds', 'holds']) run.on(k, (...a) => heard.push([k, run.time, ...a]))
  return { run, ctx, heard, man: run.man, step(k = {}) {
    const m = run.man, w = m.wish; w.x = k.x ?? 0; w.y = k.y ?? 0; w.run = !!k.run; w.aim = !!k.aim; w.hold = !!k.hold; if (k.crouch !== undefined) m.crouched = k.crouch; if (k.yaw) m.yaw += k.yaw; if (k.pitch) m.pitch += k.pitch
    m.tick(D); if (k.fire) run.fire(); if (k.use || k.skin) run.use(!!k.skin); run.step(D); ctx.time.now += D
  } }
}
/** A hunt in which one animal is really seen: it lies, he takes it. look() after every step draws both, 60 pictures a second. */
export async function seen(h, m) {
  const beast = creature(m.kind, m.seed, m.q), ground = (x, z) => land.height(x, z), scene = { deer: { stir: {}, beast: () => beast }, stains: { much: 1 }, land, ground }, hunter = await createHunter(h.ctx, scene), at = new THREE.Vector3(), turn = new THREE.Quaternion(), head = new THREE.Vector3(); hunter.begin(h.man)
  return { beast, hunter, body: hunter.body, move: hunter.move, look() { hunter.frame(D, 1, () => null); beast.step(D, m.at, ground); const lies = beast.middle(at, turn); return { lies, at, turn, up: new THREE.Vector3(0, 1, 0).applyQuaternion(turn), ahead: new THREE.Vector3(0, 0, 1).applyQuaternion(turn), left: new THREE.Vector3(1, 0, 0).applyQuaternion(turn), nose: beast.head(m.at, ground), neck: hunter.body.body.on('neck', head.set(0, 1.5, 0), head) } } }
}
