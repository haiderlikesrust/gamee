import { angleDelta, clamp } from '@ploot/engine'
import { atBay } from './bay.js'
import { createAnger } from './anger.js'
import { ANGER, BAY, FOLLOW, HUNT, KIND, WOLF } from './tune.js'
import { act, drive, fan, inLine, takedown, tick } from './pack.js'
import { sees } from './places.js'
import { alarmed, sense } from './senses.js'

// The morning of a pack. It lies far from the way in, howls, goes one behind the other to a herd, against the wind, creeps up, and runs. Most times
// the deer are faster and the wolves stand and look after them. A wild boar they get nothing from either (bay.js). Now and then they pull one down (pack.js), eat, and go home. While they are
// at rest or on the run they are a herd like any other and herds.js moves them; only while they hunt this file does (herd.led).
// Everything is worked out in fixed steps out of the land, the run's own chance and the hunter. What nobody can see is decided by where
// he stands and looks in the run, never by a picture.

const found = {}, near = [], mid = (h) => { let x = 0, z = 0, n = 0; for (const m of h.members) if (!m.hit) { x += m.at.x; z += m.at.z; n++ } return n ? { x: x / n, z: z / n } : null }

/** herd: the wolves among the herds. say(what, member, more): 'howls', 'hunts', 'bites', 'kicked', 'kills', 'fails', and of a boar 'bays', 'rushes', 'leaves'; of the hunter what anger.js says. attacks: whether they may turn on him. safe(): he stands in his camp. remains(): bodies whose hide he has taken. */
export function createWolves({ land, places, rng, herds, herd, say = () => {}, attacks = true, safe = () => false, remains = () => [] }) {
  const home = { x: herd.x, z: herd.z }, lies = [], me = { herd, home, state: 'rests', /** Herd and animal they are after. */ after: null, prey: null, kills: 0, hunts: 0, held: null, /** What can be heard from afar. */ get loud() { return herd.led && (me.state === 'howls' || me.state === 'chase' || me.state === 'takes') }, step, breaks, frees, drops, angers }, anger = createAnger({ land, places, rng, say, safe })
  let t = 0, n = 0, wait = rng.range(...HUNT.first), long = 0, way = null, leg = 0, plan = 0, seen = 0, rush = 0, tires = 0, wins = false, pack = herd.members, goal = home, mad = 0, guards = false, fresh = 0
  herd.pack = me; herd.next = 1e9; for (const m of herd.members) m.gap = 0.8 + 0.5 * rng.next()
  const live = () => herd.members.filter((m) => !m.hit), far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), to = (s) => { me.state = s; t = 0 }
  /** From here on this file moves them, or herds.js again. */
  function leads(on) { herd.led = on; if (on) { pack = live(); pack[0].track = null; for (const m of pack) { m.path = m.to = null; m.spin = 0; m.state = 'calm' } return } for (const m of herd.members) if (!m.hit) { drops(m); m.path = m.to = null; m.turn = m.acc = 0; m.state = 'calm'; m.plan = 'look'; m.left = rng.range(1.5, 4); m.at.look = NaN } }
  /** It lets go. */
  function drops(m) { m.at.grip = m.at.maul = null; m.at.brace = 0 }
  /** Quiet again, for so many seconds. */
  function rests(seconds) { const p = pack[0]?.at ?? herd; leads(false); herd.x = p.x; herd.z = p.z; wait = seconds; me.after = me.prey = me.held = null; to('rests') }
  /** A deer they held runs on, or lies where it lies. */
  function frees(m = me.prey) { if (!m?.led) return; m.led = null; m.at.pulled = 0; m.at.kick = 9; if (m.hit) return; if (m.kind === 'boar') { m.path = null; m.turn = m.acc = 0; m.state = 'calm'; m.plan = 'look'; m.left = rng.range(4, 7); return } const p = away(m.at, pack[0].at); herds.sends(m, p.x, p.z) }
  /** Something has frightened them: whatever they are at is over. herds.js lets them run. */
  function breaks() { anger.scared(); if (herd.led) { frees(); const p = mid(herd); if (p) { herd.x = p.x; herd.z = p.z } leads(false) } wait = Math.max(wait, rng.range(...HUNT.again)); me.after = me.prey = me.held = me.food = null; to('rests') }
  /** He has shot at one of them. They run, and after a while they may come back, when at least two are left. */
  function angers() { if (!attacks || mad || anger.phase || anger.rests > 0 || anger.times >= ANGER.most || live().length < 2 || !rng.chance(ANGER.returns)) return; mad = rng.range(...ANGER.after) }
  function turnsOn(why, at) { mad = 0; me.food = null; if (!herd.led) leads(true); for (const m of pack) { drops(m); m.alarm = 0.3 } to('angry'); anger.begins(pack, why, at) }
  /** It is over: all of them leave, he who ran at him first. */
  function angry(dt, man) { if (anger.step(dt, man)) return; const a = nearest(man).m; herds.flee(herd, man.x, man.z, 'over', a); herds.sends(a, herd.x, herd.z); round(a, man) }
  /** Not through him: when he stands in its way it goes round him on the side it is on. */
  function round(m, man) { const p = m.path?.[0]; if (!p) return; const s = m.at, dx = p[0] - s.x, dz = p[1] - s.z, l = Math.hypot(dx, dz) || 1, on = ((man.x - s.x) * dx + (man.z - s.z) * dz) / l, off = ((man.x - s.x) * dz - (man.z - s.z) * dx) / l; if (on < -1 || on > l + 2 || Math.abs(off) > 4) return; const w = off > 0 ? -1 : 1; m.path.unshift([man.x + (dz / l) * w * 7, man.z - (dx / l) * w * 7]) }
  /** Along with somebody who carries an animal. */
  function follows(dt, man) { if (!anger.around(pack, man, FOLLOW.ring, dt, WOLF.trot * 1.3)) fresh += dt; if (!man.load && t > 5 || t > long || fresh > 40 || safe()) { way = null; goal = away(pack[0].at, man); to('home') } }
  /** An open place away from somebody. */
  function away(a, from) { const w = Math.atan2(a.x - from.x, a.z - from.z); let best = null, most = -1e9; for (const p of places.spots) { const d = far(p, a), k = Math.cos(angleDelta(w, Math.atan2(p.x - a.x, p.z - a.z))) * 60 - Math.abs(d - 80) * 0.5; if (d > 30 && k > most) { most = k; best = p } } return best ?? places.spot(a.x + Math.sin(w) * 60, a.z + Math.cos(w) * 60) }
  const nearest = (p, list = pack) => { let best = null, d = 1e9; for (const m of list) { const q = far(m.at, p); if (q < d) { d = q; best = m } } return { m: best, d } }

  /** Which herd, and off they go. It tells the wood first. */
  function begins(man) {
    const kind = live().length > 1 && rng.chance(BAY.often) && herds.alive().some((m) => m.kind === 'boar') ? 'boar' : 'red'
    let best = null, least = 1e9; for (const h of herds.list) { const p = h.kind === kind && !(h.runs > 0) && mid(h); if (!p) continue; const d = man ? far(p, man) : 70, k = far(p, herd) * 0.5 + Math.abs(d - 80) * 0.7 + (d < 55 ? 70 : 0) + rng.range(0, 25); if (k < least) { least = k; best = h } }
    if (!best) { wait = 20; return } me.after = best; leads(true); long = HUNT.howls; to('howls'); say('howls', pack[0])
  }
  function howls() {
    for (const [i, m] of pack.entries()) { const on = t > i * 0.9 + (i ? 0.7 : 0); m.at.speed = Math.max(0, m.at.speed - 0.05); act(m, on ? 'howl' : 'still') }
    if (t > long) to(me.after ? 'goes' : me.food ? 'scents' : 'home')
  }
  /** The body of an animal whose hide he has taken: they smell it from everywhere, once he is away from it. */
  function smells(man) { const l = remains().filter((m) => !m.scented && far(m.at, man) > HUNT.scents[1])[0]; if (!l) return false; l.scented = true; if (!rng.chance(HUNT.scents[0])) return false; me.after = null; me.food = l; leads(true); long = HUNT.howls; to('howls'); say('howls', pack[0]); return true }
  function scents(dt) {
    const m = me.food; if (t > 120) { me.food = null; return stands() } const there = walks(m.at.x, m.at.z, WOLF.trot, dt); if (!there && far(pack[0].at, m.at) > 4.5) return
    way = null; me.food = null; me.prey = m; me.held = takedown({ land, deer: m, wolves: pack, side: -(m.back ?? m.at.side ?? 1) || 1, lies: true }); lies.push({ m, fed: 0, step: 0 }); long = rng.range(...HUNT.feeds); guards = attacks && rng.chance(ANGER.guards); to('feeds')
  }
  /** One behind the other along the corners of a way over the land. true: there. */
  function walks(x, z, top, dt) { const a = pack[0].at; if (!way || (plan -= dt) <= 0) { plan = 6; way = places.way(a.x, a.z, x, z); leg = 0 } const p = way[leg], left = inLine(pack, p[0], p[1], top, dt, { land, gap: 2.4 }); if (left < 1.8 && leg < way.length - 1) leg++; else if (left < 0.9) { way = null; return true } return false }
  function goes(dt, air) {
    const p = mid(me.after); if (!p || me.after.runs > 0 || t > 110) return stands()
    // Against the wind: from where it carries nothing of them.
    if (far(pack[0].at, p) < HUNT.creeps) { way = null; seen = 0; rush = rng.range(...HUNT.rush); long = rng.range(...HUNT.waits); to('stalks'); return }
    const a = { x: p.x + air.x * 34, z: p.z + air.z * 34 }, r = Math.min(1, 104 / Math.hypot(a.x, a.z)), g = places.spot(a.x * r, a.z * r); if (walks(g.x, g.z, WOLF.trot, dt)) { seen = 0; rush = rng.range(...HUNT.rush); long = rng.range(...HUNT.waits); to('stalks') }
  }
  /** Beside each other now, low and slowly, until the first head comes up and a little longer. */
  function stalks(dt) {
    const p = mid(me.after); if (!p) return stands(); if (me.after.kind === 'boar') { if (me.after.runs > 0) return stands(); const q = me.after.lead, by = nearest(q.at); if (by.d < BAY.stands + 3) return bays(q); if (t > 45) return stands() } else if (me.after.runs > 0) return hunts(); const a = Math.atan2(p.x - pack[0].at.x, p.z - pack[0].at.z), c = Math.cos(a), s = Math.sin(a); let d = 1e9
    for (const [i, m] of pack.entries()) { const wide = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 4.2; const boar = me.after.kind === 'boar'; drive(m, p.x + c * wide - s * 3, p.z - s * wide - c * 3, (boar ? 1.6 : 0.92) + 0.16 * m.q, dt, { land, creep: !boar, push: 2, turn: 1.3, fear: 0.6 }) }
    for (const m of me.after.members) if (!m.hit) d = Math.min(d, nearest(m.at).d); if (me.after.kind === 'boar') return; if (me.after.alarm > 0.34) seen += dt; if (d < rush || seen > long || t > 45) hunts()
  }
  /** Around a boar. Another one that was with it goes its way. */
  function bays(q) { const a = nearest(q.at).m.at; if (me.after.members.length > 1) herds.flee(me.after, a.x, a.z, 'wolves'); q.led = me; q.path = q.to = null; q.state = 'calm'; q.alarm = 0.6; me.prey = q; me.held = atBay({ land, boar: q, wolves: pack, rng, say }); to('bay') }
  function bay(dt) { if (me.held.step(dt).phase !== 'over') return; frees(); me.held = null; way = null; goal = away(pack[0].at, me.prey.at); to('home') }
  /** They run. One of the deer it shall be: a young one or one that lags, never the strongest stag. Only now and then it may end well for them. */
  function hunts() {
    const h = me.after, a = pack[0].at; herds.flee(h, a.x, a.z, 'wolves'); me.hunts++; const grown = herds.alive().filter((m) => m.kind === 'red' || m.kind === 'hind').length
    wins = me.kills < HUNT.kills && pack.length > 1 && grown - 1 >= HUNT.leaves && rng.chance(HUNT.wins); let best = null, least = 1e9
    for (const m of h.members) { if (m.hit || (wins && (m.kind === 'calf' || (m.kind === 'red' && m.q > 0.62)))) continue; const k = nearest(m.at).d + (m.kind === 'red' ? 7 : m.kind === 'calf' ? -5 : m.leads ? 4 : 0) + rng.range(0, 5); if (k < least) { least = k; best = m } }
    if (!best) return stands(); me.prey = best; tires = rng.range(...HUNT.tires); long = 0; to('chase'); say('hunts', best)
  }
  /** Room to pull it down: nothing in the way where it is going. */
  const free = (s) => { for (let d = 0; d < HUNT.room[0]; d += 2) if (land.near(s.x + Math.sin(s.yaw) * d, s.z + Math.cos(s.yaw) * d, HUNT.room[1], near).length) return false; return true }
  function chase(dt, man) {
    const d = me.prey; if (d.hit) return stands(); const by = nearest(d.at)
    if (d.state === 'runs') { if (by.d < 30) d.ran = Math.min(d.ran, 3); if (wins && !long && t > 1.4) { long = 1; const p = opens(d.at, man); if (p) herds.sends(d, p.x, p.z) } if (!d.path) { const p = away(d.at, by.m.at); herds.sends(d, p.x, p.z) } }
    else if (d.state !== 'startled') { const p = away(d.at, by.m.at); herds.sends(d, p.x, p.z) }
    pack.sort((a, b) => far(a.at, d.at) - far(b.at, d.at)); const side = Math.cos(d.at.yaw) * (pack[0].at.x - d.at.x) - Math.sin(d.at.yaw) * (pack[0].at.z - d.at.z) > 0 ? 1 : -1; me.side = Math.abs(me.sides = (me.sides ?? 0) * 0.97 + side * 0.03) > 0.2 ? Math.sign(me.sides) : me.side ?? side
    fan(pack, d, dt, t, { land, close: wins ? 0.5 : 0.15, side: me.side })
    if (wins && t > 2.5 && by.d < HUNT.reach && d.at.speed > 6 && free(d.at)) { me.held = takedown({ land, deer: d, wolves: pack, side: me.side, say: tells }); d.led = me; d.path = null; to('takes'); return }
    if (t > (wins ? HUNT.longest : tires)) { say('fails', d); stands() }
  }
  /** An open place before it, where they can get at it. Rather one that is not at the other end of the wood. */
  function opens(s, man) { let best = null, least = 1e9; for (const p of places.spots) { const d = far(p, s), off = Math.abs(angleDelta(s.yaw, Math.atan2(p.x - s.x, p.z - s.z))); if (d < 24 || d > 95 || off > 1.4) continue; const k = off * 22 + (man ? Math.abs(far(p, man) - 55) * 0.4 : 0); if (k < least) { least = k; best = p } } return best }
  function tells(what, m, d) {
    if (what === 'grips') say('bites', d, { by: m, leg: m === me.held.pack[0].m, side: m === me.held.pack[0].m ? me.side : -me.side })
    else if (what === 'kicked') say('kicked', m)
    else if (what === 'down') { me.kills++; d.wolves = d.counted = true; d.alarm = 0; d.hit = { zone: 'wolves', x: d.at.x, z: d.at.z, t: 0, ran: 0, far: 0, stand: 0, lies: true, trail: [], at: { x: d.at.x, z: d.at.z, yaw: d.at.yaw }, anger: null }; lies.push({ m: d, fed: 0, step: 0 }); say('kills', d) }
  }
  function takes(dt) { me.held.step(dt); if (me.held.phase === 'chase' && t > 6) { frees(); say('fails', me.prey); return stands() } if (me.held.phase === 'eats') { long = rng.range(...HUNT.feeds); guards = attacks && rng.chance(ANGER.guards); to('feeds') } }
  function feeds(dt, man) { me.held.step(dt); if (guards && man && anger.rests <= 0 && anger.times < ANGER.most && pack.length > 1 && far(man, me.prey.at) < ANGER.food && !safe()) { const p = me.prey; frees(); me.held = null; turnsOn('food', p.at); return } const at = lies.at(-1); at.fed += (dt * Math.min(4, pack.length)) / 4; if (t < long) return; frees(); for (const m of pack) drops(m); me.held = null; way = null; goal = home; to('home') }
  /** Out of breath, and the deer are gone. */
  function stands() { for (const m of pack) drops(m); way = null; to('stands') }
  function pants(dt) { for (const m of pack) { const s = m.at; drive(m, s.x + Math.sin(s.yaw) * 6, s.z + Math.cos(s.yaw) * 6, t < 1.2 ? 1.6 : 0, dt, { land, push: 3.5, turn: 1 }); if (s.speed < 0.15) { act(m, 'alert'); if (me.prey) s.look = Math.atan2(me.prey.at.x - s.x, me.prey.at.z - s.z) } } if (t > 6.5) rests(rng.range(...HUNT.again)) }
  /** What lies there gets less, step by step, and only when the hunter cannot see it: too far, behind him, or behind trunks. */
  function eaten(man) { for (const l of lies) { const s = l.m.at, step = HUNT.eats.filter((q) => l.fed > q).length; if (step === l.step) continue; if (man && far(man, s) < 130 && Math.abs(angleDelta(man.yaw, Math.atan2(s.x - man.x, s.z - man.z))) < 1.1 && sees(land, man.x, 1.6, man.z, s.x, 0.7, s.z)) continue; l.step++; s.eaten = HUNT.left[l.step - 1] } }
  /** What the deer notice of them, and they of the hunter. */
  function senses(man, air) {
    // While one is hunted or lies there, no other deer stands beside it and watches.
    if (me.prey) for (const h of herds.list) { if (h.kind !== 'red') continue; let p = null; for (const m of h.members) if (m !== me.prey && !m.hit && m.state !== 'runs' && m.state !== 'startled') { const q = nearest(m.at); if (q.d > 27) continue; if (!p) { p = away(m.at, q.m.at); h.x = p.x; h.z = p.z } const g = places.spot(p.x + rng.range(-5, 5), p.z + rng.range(-5, 5)); herds.sends(m, g.x, g.z) } }
    for (const h of herds.list) { if (h === herd || h.kind === 'bear' || h.runs > 0) continue; for (const m of h.members) { if (m.hit || m.state !== 'calm') continue; const q = nearest(m.at); if (q.d > HUNT.seen || (me.state === 'howls' && q.d > 20)) continue; if (h.kind !== 'boar' && h !== me.after && q.d < 13) { herds.flee(h, q.m.at.x, q.m.at.z, 'wolves', m); break } if (m.alarm < 0.5 && (q.d < 14 || sees(land, m.at.x, 1.5, m.at.z, q.m.at.x, 0.7, q.m.at.z))) { m.alarm = 0.55; m.why = 'wolves' } if (m.alarm > 0.3) { m.alarm = Math.max(m.alarm, 0.5); m.toward = Math.atan2(q.m.at.x - m.at.x, q.m.at.z - m.at.z) } } }
    if (man) for (const m of pack) { const s = m.at, e = sense(land, { x: s.x, z: s.z, yaw: s.yaw, down: false, keen: KIND.wolf }, man, air, found); m.alarm = alarmed(m.alarm, e.all * (HUNT.heeds[me.state === 'feeds' && guards ? 'guards' : me.state] ?? 1), 0.2); if (m.alarm >= 1) { herds.flee(herd, man.x, man.z, e.why, m); return } }
  }
  function step(dt, man, air) {
    n++; t += dt; if (n % 30 === 7) eaten(man); if (n % 60 === 11 && wait > 14 && remains().some((m) => !m.scented)) wait = 14; if (anger.rests > 0) anger.rests -= dt
    if (mad && !herd.led && man && !(herd.runs > 0) && !safe() && (mad -= dt) <= 0) { mad = 0; if (live().length > 1 && live().every((m) => !m.led) && far(mid(herd), man) < 150) { turnsOn('shot'); return } }
    if (!man && me.state === 'angry') breaks()
    if (!herd.led) { if ((wait -= dt) <= 0 && man && !(herd.runs > 0) && herd.alarm < 0.35 && live().length && live().every((m) => m.state === 'calm')) { if (man.load && !mad && !safe() && far(herd, man) > FOLLOW.near[0] && far(herd, man) < FOLLOW.near[1] && rng.chance(FOLLOW.often)) { me.food = null; long = rng.range(...FOLLOW.long); fresh = 0; way = null; leads(true); to('follows') } else if (smells(man)) return; else if (me.kills && far(herd, home) > 25) { goal = home; leads(true); to('home') } else if (me.kills) { me.after = null; leads(true); long = HUNT.howls; to('howls'); say('howls', pack[0]) } else begins(man) } return }
    if (pack.some((m) => m.hit)) { pack = live(); if (!pack.length) { herd.led = false; frees(); return } }
    if (me.state !== 'takes' && me.state !== 'feeds' && me.state !== 'bay' && me.state !== 'angry' && me.state !== 'follows') for (const m of pack) tick(m, dt)
    if (me.state === 'howls') howls(); else if (me.state === 'goes') goes(dt, air); else if (me.state === 'scents') scents(dt); else if (me.state === 'stalks') stalks(dt); else if (me.state === 'chase') chase(dt, man); else if (me.state === 'takes') takes(dt); else if (me.state === 'bay') bay(dt); else if (me.state === 'feeds') feeds(dt, man); else if (me.state === 'angry') angry(dt, man); else if (me.state === 'follows') { if (man) follows(dt, man); else rests(20) } else if (me.state === 'stands') pants(dt)
    else if (me.state === 'home' && (walks(goal.x, goal.z, WOLF.trot, dt) || t > (goal === home ? 120 : 16))) rests(rng.range(...HUNT.again))
    if (herd.led) { const p = pack[0].at; herd.x = p.x; herd.z = p.z; if (n % 12 === 3) senses(man, air) }
  }
  return me
}
/** Where a pack lies: under trees, far from his way in and from the herds. */
export function lairOf({ land, places, rng, start, where }) {
  const all = []; for (let x = -88; x <= 88; x += 8) for (let z = -88; z <= 88; z += 8) { if (Math.hypot(x, z) > 90 || !places.isFree(x, z)) continue; const f = land.floor(x, z), d = Math.hypot(x - start.x, z - start.z); if (d > 95 && (f === 'needles' || f === 'thicket')) all.push({ x, z, k: Math.min(d, 130) * 0.4 + Math.min(70, ...where.filter(Boolean).map((p) => Math.hypot(p.x - x, p.z - z))) }) }
  all.sort((a, b) => b.k - a.k || a.x - b.x || a.z - b.z); const p = all.length ? rng.pick(all.slice(0, 6)) : { x: -60, z: 60 }; return { x: p.x, z: p.z }
}
