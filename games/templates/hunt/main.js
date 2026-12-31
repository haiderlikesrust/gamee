import { clamp, defineGame, impact, smooth, THREE } from '@ploot/engine'
import manifest from './manifest.json'
import { createBot } from './bot.js'
import { CAMP } from './camp.js'
import { createCamera } from './camera.js'
import { createControls, levelFor, settings } from './controls.js'
import { createHerds, family, herdsOf } from './herds.js'
import { antlerPoints, createHud, nameOf } from './hud.js'
import { createHunter } from './hunter.js'
import { createPlaces } from './places.js'
import { hangPosters } from './posters.js'
import { createRun } from './run.js'
import { createScene } from './scene.js'
import { blow } from './senses.js'
import { createSound } from './sound.js'
import { PAY, SKIN } from './tune.js'
import { unseen } from './unseen.js'

// Red deer, wild boars, a fox, wolves and a bear in an old forest at sunrise. One stalks, waits, and has one good shot. This file puts the parts together: run.js holds the
// hunt and everything that decides something, hunter.js, camera.js, scene.js, hud.js and sound.js only show it.

const view = { from: [1.5, 1.6, -4], look: [0, 1.1, 20], drift: 0, fov: 34, phone: { from: [0, 1.7, -2], look: [0, 1, 20], drift: 0, fov: 44 } }
const herds = herdsOf(), air = { x: 0, z: 1, wind: 0.5, yaw: 0 }, V = new THREE.Vector3(), B = new THREE.Vector3()
let scene, places, hunter, camera, posters, sound, controls, hud, run = null, title = null, bot = null, time = 0, wasUp = false

/** The graphics card builds its programs on the side. The bar shows how many are done, and the page stays awake. */
async function painted(ctx) {
  const list = () => ctx.renderer.three?.info?.programs ?? [], from = performance.now(); ctx.renderer.begin?.(ctx.scene, ctx.camera)
  for (;;) { const all = list(), done = all.filter((p) => !p.isReady || p.isReady()).length; if (done === all.length || performance.now() - from > 15000) break; await ctx.loading('Letting the light in', 0.7 + 0.28 * (done / all.length)); await new Promise((r) => setTimeout(r, 120)) }
}

export default defineGame({
  manifest, view,

  async setup(ctx) {
    if (ctx.unseen) ({ scene, places, hunter, camera, sound } = await unseen(ctx))
    else {
      scene = await createScene(ctx, herds, (text, share) => ctx.loading(text, share), { light: clamp(Math.round(ctx.num('light')), 0, 2) }); await ctx.loading('Lacing the boots', 0.6)
      places = createPlaces(scene.land); hunter = await createHunter(ctx, scene); camera = createCamera(ctx, scene, hunter); sound = createSound(ctx, scene); posters = hangPosters(ctx, scene)
      hunter.onStep = (x, z, speed) => sound.step(x, z, speed, run?.man.low > 0.5); hunter.onBolt = () => sound.bolt(); hunter.onHide = (what) => sound.hide(what); scene.deer.onStep = (kind, x, z, speed) => { if (kind === 'bear') { if (Math.hypot(x - ctx.camera.position.x, z - ctx.camera.position.z) < 60) sound.paw(x, z, speed) } else if (kind !== 'fox' && kind !== 'wolf' && Math.hypot(x - ctx.camera.position.x, z - ctx.camera.position.z) < 60) sound.hoof(x, z, speed) }
    }
    controls = createControls(ctx, { usual: usual(ctx) }); hud = createHud(ctx); grazing(ctx)
    if (!ctx.unseen) await painted(ctx)
  },

  startRun(ctx) {
    title = null; bot = null; wasUp = false; const wolves = clamp(Math.round(ctx.num('wolves')), 0, 6)
    run = createRun(ctx, { land: scene.land, places, level: levelFor(usual(ctx)), minutes: clamp(ctx.num('minutes'), 1, 15), tags: clamp(Math.round(ctx.num('tags')), 1, 8), rounds: clamp(Math.round(ctx.num('rounds')), 1, 40), attacks: ctx.num('attacks') >= 0.5, skinning: ctx.num('skinning') >= 0.5, shy: clamp(ctx.num('shy'), 0.2, 3), groups: Array.from({ length: clamp(Math.round(ctx.num('herds')), 1, 5) }, (_, i) => { const n = clamp(Math.round(ctx.num('size')), 1, 5); return i % 2 ? Math.max(1, n - 1) : family(n) }).concat(BOARS[clamp(Math.round(ctx.num('boars')), 0, 3)], Array.from({ length: clamp(Math.round(ctx.num('foxes')), 0, 2) }, () => ['fox']), wolves ? [Array(wolves).fill('wolf')] : [], Array.from({ length: clamp(Math.round(ctx.num('bears')), 0, 2) }, () => ['bear'])) })
    ctx.player = run.man; ctx.input.capture(!ctx.bot.active); herds.now = run.herds; scene.prints.clear(); scene.blood.clear(); scene.deer.blood = scene.stains.much = clamp(Math.round(ctx.num('blood')), 0, 2); scene.bones.show(scene.stains.much > 0); controls.begin(); hunter.begin(run.man); camera.follow(run.man); hud.begin(run); sound.begin(); listen(ctx)
    run.man.frame = (dt, alpha = 1) => picture(ctx, dt, alpha)
  },

  update(dt, ctx) {
    const { fire, use, skin } = controls.read(run.man, !!run.may()); if (fire) run.fire(); if (skin) run.use(true); else if (use) run.use(); run.step(dt)
    // Over the animal once it lies, and for somebody who follows it.
    for (const m of run.herds.all) if (m.hit?.lies && !m.wolves && !m.taken && m.at.since > 1.5) { const d = Math.hypot(m.at.x - run.man.x, m.at.z - run.man.z); if (d > 4 && !run.man.scoped) ctx.hud.marker(`stag${m.herd.id}${m.i}`, V.set(m.at.x, scene.land.height(m.at.x, m.at.z) + 1, m.at.z), { label: `Your ${nameOf(m)}, ${Math.round(d)} m`, color: '#ffc65c' }) }
    // A boar that has turned on him is never out of sight without a word.
    for (const m of run.herds.all) if (m.hit?.anger?.told) { const d = Math.hypot(m.at.x - run.man.x, m.at.z - run.man.z); ctx.hud.marker(`boar${m.herd.id}${m.i}`, V.set(m.at.x, scene.land.height(m.at.x, m.at.z) + 1.25 + d * 0.035, m.at.z), { label: m.hit.anger.comes ? 'It is coming' : `Wild boar, ${Math.round(d)} m`, color: '#ff6b45', icon: 'alert' }) }
    // Nor is a wolf or a bear.
    for (const m of run.herds.all) if (m.rage) { const d = Math.hypot(m.at.x - run.man.x, m.at.z - run.man.z); ctx.hud.marker(`wolf${m.herd.id}${m.i}`, V.set(m.at.x, scene.land.height(m.at.x, m.at.z) + (m.kind === 'bear' ? 1.6 + 0.75 * m.at.tall : 1.1) + d * 0.035, m.at.z), { label: m.rage.comes ? 'It is coming' : `${m.kind === 'bear' ? 'Bear' : 'Wolf'}, ${Math.round(d)} m`, color: '#ff6b45', icon: 'alert' }) }
    // What he has taken and left behind can still be fetched.
    if (!run.man.load && !run.man.scoped) for (const m of run.taken) if (!m.home && !m.skinned) { const d = Math.hypot(m.at.x - run.man.x, m.at.z - run.man.z); if (d > 4 && (d < 45 || run.tags <= 0)) ctx.hud.marker(`left${m.herd.id}${m.i}`, V.set(m.at.x, scene.land.height(m.at.x, m.at.z) + 0.8, m.at.z), { label: `${Math.round(d)} m`, color: '#f4f0e6' }) }
    if (run.man.load || run.man.hides.length) { const d = Math.hypot(CAMP.x - run.man.x, CAMP.z - run.man.z); if (d > 9 && (run.man.load || d < 45 || run.tags <= 0) && !run.man.scoped) ctx.hud.marker('camp', V.set(CAMP.x, scene.land.height(CAMP.x, CAMP.z) + 2.2, CAMP.z), { label: `Camp, ${Math.round(d)} m`, color: '#ffc65c' }) }
    controls.buttons(run.man, !!run.can(), USE[run.can()], !!run.may() && run.can() !== 'skin'); if (run.man.up > 0.02 !== wasUp) { wasUp = !wasUp; sound.raise(wasUp) }
  },

  /** Behind the title and behind the result. */
  idle(dt, ctx) {
    if (run && !ctx.hud.screen) { run.herds.step(dt, null, run.air); return }
    if (ctx.hud.screen === 'title' || !run) { if (!title) grazing(ctx) } else { sound.stop(); hud.end() }
    if (ctx.unseen) return; time += dt; if (title) title.step(dt, null, air); else run.herds.step(dt, null, run.air); herds.now.alpha = 1; scene.deer.frame(dt, time, ctx.camera)
  },

  endRun: () => (run ? { Taken: `${run.taken.length} of ${run.taken.length + run.tags + run.pending}`, ...(run.home.length && { 'In the camp': String(run.home.length) }), ...(run.best > 0 && { 'Longest shot': `${Math.round(run.best)} m` }), ...(run.taken.some((m) => m.kind === 'red') && { 'Best antlers': `${Math.max(...run.taken.filter((m) => m.kind === 'red').map(antlerPoints))} points` }) } : {}),

  bot(ctx) {
    if (!run) return; bot ??= createBot({ land: scene.land, places, skill: 0.9 }); const k = bot(run, 1 / 60), { man } = run, b = ctx.bot, s = man.scoped ? man.zoomed / 0.95 : 1
    b.move(k.x, k.y); b.look(-k.yaw / s, k.pitch / s); b.hold('sprint', k.run); b.hold('aim', k.aim); b.hold('breath', k.hold); if (k.crouch !== man.crouched && !man.beside) b.press('crouch'); if (k.fire) b.press('fire'); if (k.use) b.press('interact'); if (k.skin) b.press('skin')
  },
})
/** Who is where when there are so many wild boars. */
const BOARS = [[], [['boar']], [['boar'], ['boar']], [['boar', 'boar'], ['boar']]]
/** How a hide is, out of hideOf(). */
const HIDES = ['A torn', 'A good', 'A perfect']
/** What the button of a phone says. */
const USE = { take: 'Go', lift: 'Lift', lay: 'Lay', home: 'Lay', skin: 'Skin', hang: 'Lay' }
const usual = (ctx) => clamp(Math.round(ctx.num('level')), 0, 2)

function listen(ctx) {
  const r = run, big = (m) => m.kind === 'red' && antlerPoints(m) >= 14
  r.on('shot', () => { hunter.fire(); sound.shot() }).on('empty', () => { sound.empty(); hud.say('No cartridge left') }).on('goes', () => hud.say('', 0))
    .on('bites', (m, { leg, side }) => scene.blood.bite(m, leg ? 'leg' : 'neck', side)).on('kills', (m) => scene.blood.lies(m, true)).on('bays', (m) => sound.grunt(m, 1)).on('rushes', (m) => sound.grunt(m, 2)).on('howls', (m) => sound.howl(run.herds.list.find((h) => h === m.herd).members.filter((q) => !q.hit)))
    .on('flee', (m, why) => { if (m?.kind === 'wolf') return; if (why === 'wolves') { if (Math.hypot(m.at.x - run.man.x, m.at.z - run.man.z) < 100) hud.left(why, m.kind); return } ctx.moment('herd-fled'); if (m && why !== 'shot') m.kind === 'boar' ? sound.grunt(m, 0) : m.kind === 'bear' ? sound.huff(m, 0) : m.kind !== 'fox' && sound.snort(m); hud.left(why, m?.kind) })
    .on('hit', (m, zone, far, at, dir, w) => { sound.hit('beast', at); scene.blood.hit(m, zone, at, dir); scene.deer.beast(m.herd.id, m.i)?.struck(zone, V.set(m.hit.x, scene.land.height(m.hit.x, m.hit.z) + 1.4, m.hit.z)); if (zone === 'lungs') ctx.moment('clean-shot', Math.round(far)); if (far <= 20) ctx.moment('close-shot', Math.round(far)); if (far >= 80) ctx.moment('long-shot', Math.round(far)); if (w.words.includes('Unnoticed')) ctx.moment('unseen-shot') })
    .on('turns', (m) => { sound.grunt(m, 1); hud.say('It turns on you. Shoot again, or step aside when it comes', 3.4); ctx.moment('boar-turned') })
    .on('charges', (m) => { sound.grunt(m, 2); hud.say('It is coming! Step aside', 2.4) })
    .on('past', () => { hud.say('It ran past you', 2.4); ctx.moment('charge-dodged') })
    .on('rams', (m, side) => { hud.say('It knocked you down', 2.8); sound.knock(m); if (m.kind === 'wolf') sound.growl(m, 1); camera.jolt(side) }).on('shoves', (m) => sound.growl(m, 1))
    .on('grazed', (m, _far, at, dir) => { sound.hit('beast', at); if (dir) scene.blood.hit(m, 'leg', at, dir); sound.grunt(m, 1) })
    .on('stopped', (m, _far, at, dir) => { sound.hit('beast', at); if (dir) scene.blood.hit(m, m.hit.zone, at, dir); scene.deer.beast(m.herd.id, m.i)?.struck(m.hit.zone, V.set(run.man.x, scene.land.height(run.man.x, run.man.z) + 1.4, run.man.z)); hud.say('Stopped', 2); ctx.moment('charge-stopped') })
    .on('growls', (m, why) => { sound.growl(m, 0); hud.say(why === 'food' ? 'They guard their food. Walk away, or shoot' : 'A wolf turns on you. Shoot, or step aside when it comes', 3.4); ctx.moment('wolf-turned') })
    .on('rears', (m) => { sound.huff(m, 1); hud.say('A bear, and it knows you are here. Walk back slowly', 4); ctx.moment('bear-stands') })
    .on('huffs', (m) => sound.huff(m, 1)).on('swats', (m) => sound.huff(m, 2)).on('feints', (m) => { sound.huff(m, 2); hud.say('It runs at you to drive you off. Walk back', 3) }).on('holds', (m) => { sound.huff(m, 1); hud.say('Last warning. Walk back, or shoot', 3.4) })
    .on('springs', (m) => { if (m.kind === 'bear') { sound.huff(m, 2); ctx.moment('bear-charges') } else sound.growl(m, 1); hud.say('It is coming! Step aside', 2.4) })
    .on('misses', () => { hud.say('It ran past you', 2.4); ctx.moment('charge-dodged') })
    .on('scared', (m) => { const bear = m.kind === 'bear'; hud.say(`The shot drove the ${bear ? 'bear' : 'wolves'} off`, 2.8); if (!bear) ctx.moment('wolves-driven-off') })
    .on('lets', (m) => hud.say(m.kind === 'bear' ? 'The bear lets you go' : 'The wolves let you go', 2.8))
    .on('halts', () => { hud.say('Stopped', 2); ctx.moment('charge-stopped') })
    .on('miss', (what, at, dir) => { ctx.moment('missed'); if (what !== 'air') { sound.hit(what, at); if (!ctx.unseen) impact(ctx, { at, normal: what === 'wood' ? dir.multiplyScalar(-1) : undefined, kind: what === 'wood' ? 'wood' : 'dirt', mark: false, sound: false }) } hud.say(what === 'wood' ? 'A trunk was in the way' : 'Missed', 2.2) })
    .on('lies', (m, got) => { m.earned = got; scene.blood.lies(m); hud.points(got); sound.good(); ctx.moment('stag-down'); if (run.state === 'hunt') hud.say(m.hit.zone === 'lungs' || m.hit.zone === 'neck' ? 'It lies. Go to it' : 'It lies further on. Follow its prints', 3.4) })
    .on('taken', (m, got) => { hud.points(got); m.earned += got; hud.card(m, m.earned); sound.good(); ctx.moment('animal-taken', run.taken.length); if (m.kind === 'boar') ctx.moment('boar-taken'); if (m.kind === 'fox') ctx.moment('fox-taken'); if (m.kind === 'wolf') ctx.moment('wolf-taken'); if (m.kind === 'bear') { ctx.moment('bear-taken'); hud.say('Too heavy to carry. It counts in full where it lies', 5) } if (big(m)) ctx.moment('big-stag', antlerPoints(m)); if (run.tags <= 0 && !run.pending) ctx.moment('all-tags') })
    .on('lifts', () => { hud.say('', 0); sound.lift() }).on('up', (m) => { hud.up(); sound.weight(m, true); ctx.moment('animal-lifted') }).on('down', (m) => sound.weight(m, false))
    .on('home', (m, got) => { m.earned += got; hud.points(got); hud.home(); sound.good(); hud.say(got ? `In the camp: ${got} more` : 'In the camp', 3); ctx.moment('animal-home', run.home.length) })
    .on('hide', (m, how) => { hud.say(`${HIDES[how]} hide. In the camp it brings ${Math.round(PAY.hide[how] * 100)}% more points`, 4); ctx.moment('hide-taken', run.man.hides.length) })
    .on('stops', (m) => { if (m?.skin && !m.skinned) hud.say('You stopped. The rest of the hide can wait', 2.6) }).on('room', () => hud.say('There is no room to kneel here', 2.4))
    .on('hung', (m, got) => { m.earned += got; hud.points(got); sound.good(); hud.say(got ? `A hide in the camp: ${got} more` : 'A hide in the camp', 3); ctx.moment('hide-home', run.home.filter((q) => q.skinned).length) })
    .on('over', (why) => { settings.hunts++; controls.keep(); ctx.time.after(run.taken.length ? 1.2 : 0.6, () => { if (run === r) { run.state = 'over'; ctx.run.end({ title: why, hold: 0.8, slow: 0.4 }) } }) })
}

/** Once a picture. */
function picture(ctx, dt, alpha) {
  if (ctx.unseen || !run) return
  const pace = dt * ctx.time.scale, { man } = run; run.herds.alpha = alpha; time += pace
  // Prints appear as it runs.
  for (const m of run.herds.all) if (m.hit) { m.shown ??= 0; while (m.shown < m.hit.trail.length) { const p = m.hit.trail[m.shown++]; scene.blood.drip(m, p, m.shown); if (ctx.num('prints')) scene.prints.add(p.x, p.z, p.yaw) } }
  hunter.frame(pace, alpha, coat); camera.dim = hidden(man); const sight = man.scoped ? aimed(man) : null; camera.target = sight?.at ?? null; hud.sight = sight ? pointed(man) : null; camera.leap = run.wolves?.herd.members.find((m) => m.at.maul)?.at.maul ?? null; camera.stare = run.herds.all.find((m) => m.rage && !m.rage.comes)?.at ?? null; camera.comer = closest(man, run.herds.all); camera.threat = !!man.fall || !!camera.comer; camera.frame(dt, alpha); posters.clear(ctx.camera.position, man); scene.blood.frame(pace); ctx.camera.updateMatrixWorld(); scene.deer.frame(pace, time, ctx.camera); hunter.tracks(); sound.frame(dt, run.air.wind, run.herds); hud.frame(dt, man.yaw, man.scoped)
}
/** Without blood nobody sees how a hide comes off: the picture is dark meanwhile. */
function hidden(man) { const b = man.beside, c = b?.clock ?? 0; return scene.stains.much || !b?.there || b.job !== 'skin' ? 0 : 0.97 * smooth(clamp((c - SKIN.knife) / 0.45)) * (1 - smooth(clamp((c - SKIN.rolled - 0.1) / 0.4))) }
/** The animal nearest to the line of the barrel. */
function aimed(man) { const l = man.line(man.t).dir; let best = null, most = 0.985; for (const m of run.herds.all) { const dx = m.at.x - man.x, dz = m.at.z - man.z, d = Math.hypot(dx, dz) || 1, k = (dx * l.x + dz * l.z) / d; if (k > most) { most = k; best = m } } return best }
/** The nearest one that threatens him or comes, or null. */
function closest(man, all) { let is = null, far = Infinity; for (const m of all) if (m.rage || m.hit?.anger?.told) { const d = Math.hypot(m.at.x - man.x, m.at.z - man.z); if (d < far) { far = d; is = m.at } } return is }
/** The animal the barrel really points at, within a metre: the glass warns of a young one, and only of the one in the middle. */
function pointed(man) { const l = man.line(man.t).dir, flat = Math.hypot(l.x, l.z) || 1; let best = null, most = 1; for (const m of run.herds.all) { if (m.hit) continue; const dx = m.at.x - man.eye.x, dz = m.at.z - man.eye.z, far = (dx * l.x + dz * l.z) / flat; if (far < 1) continue; const off = Math.hypot(Math.abs(dx * l.z - dz * l.x) / flat, (man.eye.y + (l.y / flat) * far - scene.land.height(m.at.x, m.at.z) - 0.8 * m.size) * 1.3); if (off < most) { most = off; best = m } } return best }
/** Where a hand can lie on the coat of an animal that lies: over its shoulder. */
function coat(m, out) { const b = scene.deer.beast(m.herd.id, m.i); if (!b?.pose) return null; const s = m.at, y = scene.land.height(s.x, s.z), c = Math.cos(s.yaw), n = Math.sin(s.yaw), side = (run.man.x - s.x) * c - (run.man.z - s.z) * n > 0 ? 1 : -1, on = m.kind === 'fox' ? 0.02 : m.kind === 'boar' ? 0.12 : m.kind === 'bear' ? 0.28 : 0.35; B.set(s.x + n * on + c * side * 0.06, 0, s.z + c * on - n * side * 0.06); return out.set(B.x, Math.max(y + 0.3, scene.land.height(B.x, B.z) + 0.3), B.z) }

/** Behind the title a small family grazes in the clearing. */
function grazing(ctx) {
  run = null; const rng = { n: 7, next() { this.n = (this.n * 16807) % 2147483647; return this.n / 2147483647 }, range(a, b) { return a + (b - a) * this.next() }, chance(p) { return this.next() < p }, sign() { return this.next() < 0.5 ? -1 : 1 }, pick(l) { return l[Math.floor(this.next() * l.length)] } }
  title = createHerds({ land: scene.land, places, rng, groups: [['hind', 'red', 'hind', 'calf']], where: [{ x: 1, z: 19 }] }); title.list[0].next = 1e9; herds.now = title; blow(air, 0.6, 0); hud.end(); hunter.hide(); camera.off(); posters?.clear(ctx.camera.position, ctx.camera.position); sound.stop(); void ctx
  const h = scene.land.height, at = (p) => [p[0], h(p[0], p[2]) + p[1], p[2]]; view.from = at([1.5, 1.5, -5]); view.look = at([-1.5, 1.0, 20]); view.phone.from = at([0, 1.6, -2]); view.phone.look = at([0, 0.9, 20])
}
