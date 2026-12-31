import { angleDelta, clamp } from '@ploot/engine'
import { CAMP } from './camp.js'
import { presses, settings } from './controls.js'
import { WHY } from './senses.js'
import { hideOf } from './skin.js'
import { PAY, RESTS } from './tune.js'

// What stands on the picture: time, tags, cartridges and points, a band with the points of the compass where herds and wind stand, how
// alarmed the nearest herd is and why, the breath in the glass, and what a stag was worth. As little as a hunt allows.

const CSS = `
.hu{position:absolute;inset:0;font-size:clamp(12px,1.85vmin,25px);color:#f4f0e6;font-weight:620;line-height:1.15;font-variant-numeric:tabular-nums;--x:max(24px,calc((100vw - 238vh)/2));--y:22px;text-shadow:0 1px 3px rgba(0,0,0,.6),0 0 14px rgba(0,0,0,.35);pointer-events:none}
.hu>*{position:absolute}.hu [hidden]{display:none!important}
.hu-tl{left:calc(var(--x) + env(safe-area-inset-left));top:calc(var(--y) + env(safe-area-inset-top));display:grid;gap:.45em}.hu-pts{display:flex;align-items:baseline;gap:.5em}.hu-pts b{font-size:2em;font-weight:780;letter-spacing:-.02em;line-height:1}.hu-pts small{font-size:.95em;opacity:.8}
.hu-tags{display:flex;gap:.42em}.hu-tags i{width:1.15em;height:1.7em;border-radius:.2em .2em .32em .32em;background:rgba(10,11,9,.42);box-shadow:inset 0 0 0 .1em rgba(244,240,230,.55);position:relative}.hu-tags i::before{content:'';position:absolute;left:50%;top:.24em;width:.26em;height:.26em;margin-left:-.13em;border-radius:50%;background:rgba(244,240,230,.6)}.hu-tags i.on{background:#e0a640;box-shadow:none}.hu-tags i.on::before{background:rgba(20,18,12,.6)}
.hu-br{right:calc(var(--x) + env(safe-area-inset-right));bottom:calc(var(--y) + env(safe-area-inset-bottom));display:flex;align-items:flex-end;gap:.6em;text-align:right}.hu-br b{font-size:2.5em;font-weight:780;line-height:.85;letter-spacing:-.03em}.hu-br small{font-size:.95em;opacity:.8}.hu-br b.low{color:#ffb060}
.hu-tc{left:50%;top:calc(var(--y) + env(safe-area-inset-top));transform:translateX(-50%);display:grid;justify-items:center;gap:.35em}.hu-tc::before{content:'';position:absolute;inset:-2.2em -3em -1.6em;background:radial-gradient(closest-side,rgba(12,13,9,.62),rgba(12,13,9,.34) 55%,transparent);z-index:-1}.hu.glass .hu-tc::before{display:none}.hu-time{font-size:1.35em;font-weight:730}.hu-time.late{color:#ffb060}
.hu-way{position:relative;width:26em;height:2.1em;overflow:hidden;-webkit-mask:linear-gradient(90deg,transparent,#000 22%,#000 78%,transparent);mask:linear-gradient(90deg,transparent,#000 22%,#000 78%,transparent)}.hu-way::after{content:'';position:absolute;left:50%;top:0;width:.14em;height:.5em;margin-left:-.07em;background:#f4f0e6}
.hu-way span{position:absolute;left:0;top:.55em;font-size:.92em;font-weight:680;opacity:.8;will-change:transform}.hu-way span.t{width:.1em;height:.45em;background:#f4f0e6;opacity:.45;top:.75em}.hu-way svg{position:absolute;left:0;top:.35em;width:1.7em;height:1.7em;will-change:transform;filter:drop-shadow(0 1px 2px rgba(0,0,0,.8))}
.hu-wind{display:flex;align-items:center;gap:.5em;font-size:.95em;font-weight:620}.hu-wind svg{width:1.35em;height:1.35em;will-change:transform}.hu-wind.bad{color:#ffb060}
.hu-herd{left:50%;bottom:calc(var(--y) + 2.6em + env(safe-area-inset-bottom));transform:translateX(-50%);display:grid;justify-items:center;gap:.4em;transition:opacity .4s}.hu-herd b{font-size:1.1em;font-weight:700}.hu-herd u{display:block;width:11em;height:.34em;border-radius:.2em;background:rgba(10,11,9,.5);overflow:hidden}.hu-herd u i{display:block;height:100%;width:100%;transform-origin:0 50%;background:#f4f0e6}.hu-herd.warm u i{background:#ffb84d}.hu-herd.hot u i{background:#ff6a45}
.hu-note{left:50%;bottom:calc(var(--y) + 6.6em + env(safe-area-inset-bottom));transform:translateX(-50%);font-size:1.08em;font-weight:640;padding:.45em .95em;border-radius:.55em;background:rgba(14,15,12,.66);text-shadow:none;white-space:nowrap}
.hu-breath{left:50%;bottom:7.5vh;transform:translateX(-50%);display:grid;justify-items:center;gap:.35em;font-size:.95em}.hu-breath u{display:block;width:9em;height:.3em;border-radius:.2em;background:rgba(244,240,230,.22);overflow:hidden}.hu-breath u i{display:block;height:100%;background:#f4f0e6;transform-origin:0 50%}
.hu-breath .young{color:#ffb060;font-size:1.15em;font-weight:700}
.hu-card{right:calc(var(--x) + env(safe-area-inset-right));top:26%;width:17em;background:rgba(16,17,13,.72);border-radius:.7em;padding:1em 1.15em 1.1em;text-shadow:none;opacity:0;transform:translateX(1.4em);transition:opacity .35s,transform .35s}.hu-card.on{opacity:1;transform:none}.hu-card h3{margin:0 0 .15em;font-size:1.3em;font-weight:760}.hu-card p{margin:0 0 .55em;opacity:.82}.hu-card ul{margin:0;padding:0;list-style:none;display:grid;gap:.2em}.hu-card strong{display:block;margin-top:.5em;font-size:1.7em;font-weight:790;color:#ffc65c;letter-spacing:-.02em}
.hu.glass .hu-tl,.hu.glass .hu-way,.hu.glass .hu-herd{visibility:hidden}.hu.glass .hu-note{bottom:21vh}.hu.glass .hu-tl,.hu.glass .hu-way{transition:none}
.hu-level{display:flex;gap:4px;padding:4px;border-radius:16px;background:var(--sunk)}.cg .hu-level button{flex:1;min-height:42px;border-radius:12px;background:transparent;padding:0 8px}.cg .hu-level button[aria-pressed=true]{background:var(--ink);color:var(--inv)}
.cg-hud .cg-pts{display:none!important}
.cg.touch .hu{--x:14px;--y:12px;font-size:clamp(12px,3.2vmin,15px)}.cg.touch .hu-tl{left:calc(68px + env(safe-area-inset-left))}.cg.touch .hu-br{right:auto;left:calc(68px + env(safe-area-inset-left));bottom:auto;top:calc(86px + env(safe-area-inset-top))}.cg.touch .hu-way{width:17em}.cg.touch .hu-card{top:16%;width:14em}
@media (max-aspect-ratio:1/1){.cg.touch .hu-tc{top:calc(118px + env(safe-area-inset-top))}.cg.touch .hu-herd{bottom:calc(230px + env(safe-area-inset-bottom))}.cg.touch .hu-note{bottom:calc(290px + env(safe-area-inset-bottom));white-space:normal;width:78vw;text-align:center}}
/* This game sells nothing yet, so there is no shop to open. */
.cg-screen [data-a="shop"]{display:none!important}
.cg-hud.under .hu-note,.cg-hud.under .hu-card{visibility:hidden}
`
const ANTLER = '<path d="M12 21v-5M12 16c-3 0-5-2-5.600-5.500M12 16c3 0 5-2 5.600-5.500M7.200 12.500C4.800 11.500 3.700 9 4 5.500M16.800 12.500c2.400-1 3.500-3.500 3.200-7M6.500 10.300C7.700 8.600 7.900 6 7.300 3.500M17.500 10.300c-1.200-1.700-1.400-4.300-.8-6.800M4.600 8.800 2.500 7M19.400 8.800 21.500 7" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round"/>', ARROW = '<path d="M12 21V4M5.500 10.500 12 3.500l6.500 7" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round"/>'
const TUSK = '<path d="M3 14.500c1.500-4.500 5-7.500 9.500-7.500 4 0 7.500 2.200 8.500 6l-2 1v3.500M7 13v4.500M3 14.500l-1 1.800M8 7.800 7 4.500l3.200 2.700M4.200 15.200c.2-1.300.9-2 1.900-2.200" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round"/>'
const FOX = '<path d="M4 3.500 6 10.500 12 20l6-9.500 2-7-5 3.200a9 9 0 0 0-6 0ZM9.500 11.500v.200M14.500 11.500v.200M11 17h2" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round"/>'
const WOLF = '<path d="M4.500 3 6 9.500l-2 3.500 4.500 2 1.800 5h3.400l1.800-5 4.500-2-2-3.500L19.500 3l-4.800 3.800a10 10 0 0 0-5.400 0ZM8.800 11.300l1.500.8M15.200 11.300l-1.500.8M10.800 17.500h2.400" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round"/>'
const BEAR = '<path d="M6.800 8.200A2.700 2.700 0 1 1 4 5.200c.3-1.500 3.600-1.800 4.300-.2a9.500 9.500 0 0 1 7.400 0c.7-1.600 4-1.300 4.300.2a2.700 2.700 0 0 1-2.800 3c1.600 3 1.500 6.300-.7 8.800-1.200 1.400-2.600 3-4.500 3s-3.300-1.600-4.500-3c-2.200-2.500-2.300-5.800-.7-8.800ZM9 11v.300M15 11v.300M10.300 14.600h3.400L12 16.300Z" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round"/>'
const TENT = '<path d="M3.500 20 12 5l8.500 15M9 20l3-5.500L15 20M10.700 2.800 12 5l1.300-2.200" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round"/>'
const svg = (d, c = '') => `<svg viewBox="0 0 24 24" class="${c}" aria-hidden="true">${d}</svg>`, mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`, num = (n) => Math.round(n).toLocaleString('en-US')
/** How wide the band sees, and the names on it. World: +z is north, yaw grows to the left. */
const WIDE = 2.1, NAMES = [['N', 0], ['W', Math.PI / 2], ['S', Math.PI], ['E', -Math.PI / 2]], REACH = 130
/** Points of the antlers, as hunters count them. */
export const antlerPoints = (m) => 6 + 2 * Math.round(m.q * 5)
/** What it is called: yours, and on its card. */
export const nameOf = (m) => ({ hind: 'hind', calf: 'young deer', boar: 'boar', fox: 'fox', wolf: 'wolf', bear: 'bear' })[m.kind] ?? 'stag'
const titleOf = (m) => ({ hind: m.leads ? 'The leading hind' : 'Hind', calf: 'Young deer', boar: m.q > 0.7 ? 'Old wild boar' : 'Wild boar', fox: 'Red fox', wolf: 'Grey wolf', bear: m.q > 0.7 ? 'Old brown bear' : 'Brown bear' })[m.kind] ?? `${antlerPoints(m)} point stag`
export const ZONES = { lungs: 'Clean shot through the lungs', neck: 'Neck shot', body: 'Body shot', leg: 'Leg shot' }

export function createHud(ctx) {
  const { hud } = ctx, home = hud.root.querySelector('.cg-hud'), style = document.createElement('style'); style.textContent = CSS; document.head.append(style)
  const root = document.createElement('div'); root.className = 'hu'; root.hidden = true
  root.innerHTML = `<div class="hu-tl"><div class="hu-pts"><b data-e="sum">0</b><small>${ctx.manifest.scoring.label.toLowerCase()}</small></div><div class="hu-tags" data-e="tags"></div></div>
<div class="hu-tc"><div class="hu-time" data-e="time"></div><div class="hu-way" data-e="way">${NAMES.map(([n]) => `<span>${n}</span>`).join('')}${'<span class="t"></span>'.repeat(8)}${svg(ANTLER, 'h').repeat(5)}${svg(TUSK, 'h').repeat(3)}${svg(FOX, 'h').repeat(2)}${svg(BEAR, 'h').repeat(2)}${svg(WOLF, 'h')}${svg(TENT, 'c')}</div><div class="hu-wind" data-e="wind">${svg(ARROW)}<span data-e="blows"></span></div></div>
<div class="hu-br"><div><b data-e="rounds"></b> <small>cartridges</small></div></div><div class="hu-herd" data-e="herd"><b data-e="mood"></b><u><i data-e="alarm"></i></u></div><div class="hu-note" data-e="note" hidden></div><div class="hu-breath" data-e="breath" hidden><u><i data-e="air"></i></u><span data-e="hold"></span></div><div class="hu-card" data-e="card"></div>`
  home.append(root); const el = {}; for (const e of root.querySelectorAll('[data-e]')) el[e.dataset.e] = e
  const said = {}, put = (k, v) => { if (said[k] !== v) { said[k] = v; el[k].textContent = v } }, bits = [...el.way.children], names = bits.slice(0, 4), ticks = bits.slice(4, 12), herds = bits.slice(12, 24), wolf = bits[24], camp = bits[25], arrow = el.wind.firstElementChild
  let run = null, slow = 0, told = '', telling = 0, card = 0, sum = 0, show = 0, gone = 0, why = '', since = 0
  const me = { /** The animal in the glass. */ sight: null,
    begin(r) { run = r; for (const k in said) delete said[k]; root.hidden = false; told = why = ''; telling = card = gone = 0; sum = show = 0; slow = 0; el.card.classList.remove('on'); el.tags.innerHTML = '<i></i>'.repeat(r.tags) },
    end() { root.hidden = true; run = null },
    /** One line for so many seconds. */ say(text, seconds = 2.6) { told = text; telling = seconds },
    /** A herd has left, and why. */ left(cause) { gone = 4; why = cause },
    points(got) { sum += got },
    /** It lies on his shoulders. */ up() { since = run.time }, /** It lies in the camp. */ home() { el.card.classList.remove('on'); card = 0 },
    /** What it was worth, beside the picture. */
    card(m, got) { const w = m.worth; el.card.innerHTML = `<h3>${titleOf(m)}</h3><p>${ZONES[m.hit.zone]}, ${Math.round(w.far)} m</p><ul>${w.words.filter((t) => t !== 'Clean shot').map((t) => `<li>${t}</li>`).join('')}</ul><strong>${num(got)}</strong>`; el.card.classList.add('on'); card = 5.5 },
    /** Once a picture, after the camera. */
    frame(dt, yaw, scoped) {
      if (!run) return; const { man, air } = run
      root.classList.toggle('glass', scoped); if (telling > 0) telling -= dt; if (gone > 0) gone -= dt; if (card > 0 && (card -= dt) <= 0) el.card.classList.remove('on')
      if (show !== sum) { show = Math.min(sum, show + Math.max(1, (sum - show) * Math.min(1, dt * 7))); put('sum', num(show)) }
      const w = el.way.clientWidth || 300, place = (e, a) => { const off = -angleDelta(yaw, a) / WIDE + 0.5, on = off > -0.05 && off < 1.05; e.style.visibility = on ? '' : 'hidden'; if (on) e.style.transform = `translate(calc(${(off * w).toFixed(1)}px - 50%),0)` }
      names.forEach((e, i) => place(e, NAMES[i][1])); ticks.forEach((e, i) => place(e, (Math.floor(i / 2) * Math.PI) / 2 + ((i % 2 ? 1 : 2) * Math.PI) / 6))
      const of = (k) => run.herds.list.filter((h) => h.kind === k), deer = of('red'), boars = of('boar'), foxes = of('fox'), bears = of('bear')
      herds.forEach((e, i) => { const h = i < 5 ? deer[i] : i < 8 ? boars[i - 5] : i < 10 ? foxes[i - 8] : bears[i - 10], at = h && mid(h), d = at ? Math.hypot(at.x - man.x, at.z - man.z) : 1e9; if (d > REACH * 1.25) { e.style.visibility = 'hidden'; return } place(e, Math.atan2(at.x - man.x, at.z - man.z)); e.style.opacity = clamp(1.25 - d / REACH, 0.25, 1).toFixed(2); e.style.color = h.runs > 0 ? '#ff8a5e' : h.alarm > 0.35 ? '#ffb84d' : '#f4f0e6' })
      // Wolves stand on the band only while they can be heard: when they howl and when they run.
      const pack = run.wolves?.loud ? mid(run.wolves.herd) : null; if (pack) { place(wolf, Math.atan2(pack.x - man.x, pack.z - man.z)); wolf.style.color = run.wolves.state === 'howls' ? '#cfd8dc' : '#ff8a5e' } else wolf.style.visibility = 'hidden'
      place(camp, Math.atan2(CAMP.x - man.x, CAMP.z - man.z)); { const has = man.load || man.hides.length; camp.style.color = has ? '#ffc65c' : '#f4f0e6'; camp.style.opacity = has ? '1' : '0.7' }
      arrow.style.transform = `rotate(${(yaw - air.yaw).toFixed(3)}rad)`
      if (!el.breath.hidden || scoped) { el.breath.hidden = !scoped; el.air.style.transform = `scaleX(${man.breath.toFixed(3)})`; el.air.style.background = man.gasp > 0 ? '#ff8a5e' : '#f4f0e6'; el.hold.classList.toggle('young', me.sight?.kind === 'calf'); put('hold', man.wait > 0.4 ? 'Loading' : me.sight?.kind === 'calf' ? 'A young one. Leave it, it is worth nothing' : man.gasp > 0 ? 'Out of breath' : man.held > 0.3 ? 'Holding' : ctx.input.device === 'pad' ? 'A: hold your breath' : ctx.input.device === 'touch' ? 'Hold Breath' : 'Space: hold your breath') }
      if ((slow -= dt) > 0) return; slow = 0.1
      const left = run.left(); put('time', mmss(Math.ceil(left))); el.time.classList.toggle('late', left < 31); put('rounds', String(run.rounds)); el.rounds.classList.toggle('low', run.rounds < 3); [...el.tags.children].forEach((e, i) => e.classList.toggle('on', i < run.taken.length))
      const near = closest(), h = near?.h, toThem = near && Math.cos(angleDelta(air.yaw, near.a)); el.wind.classList.toggle('bad', !!near && toThem > 0.8 && near.d < 110); put('blows', !near || near.d > 110 ? 'Wind' : toThem > 0.8 ? 'Wind blows to them' : toThem < -0.3 ? 'Wind in your face' : 'Wind from the side')
      // While a boar, a wolf or a bear is after him nothing else is said, not even in the glass.
      const wild = run.herds.all.find((m) => m.rage), bear = wild?.kind === 'bear', beast = wild?.rage, mad = run.herds.all.find((m) => m.hit?.anger?.told && !m.hit.anger.hit)?.hit.anger ?? beast, a = mad ? 1 : h ? (h.runs > 0 ? 1 : h.alarm) : 0, mood = mad ? (mad === beast ? (bear ? (mad.comes ? 'The bear is coming' : mad.stage === 'stands' ? 'A bear stands up' : 'The bear warns you') : mad.comes ? 'The wolf is coming' : 'An angry wolf') : mad.comes ? 'The boar is coming' : 'An angry boar') : run.man.fall ? '' : gone > 0 ? WHY[why] ?? 'They are gone' : !h || near.d > 125 ? '' : h.runs > 0 ? 'They are running' : a > 0.7 ? 'They have noticed something' : a > 0.35 ? 'Heads up. Stand still' : a > 0.05 ? 'Listening' : 'Calm'
      el.herd.style.opacity = mood ? '1' : '0'; if (mood) { put('mood', mood); el.alarm.style.transform = `scaleX(${(gone > 0 ? 1 : clamp(a)).toFixed(2)})`; el.herd.classList.toggle('hot', gone > 0 || a > 0.7); el.herd.classList.toggle('warm', a > 0.35 && a <= 0.7 && !(gone > 0)) }
      const say = telling > 0 ? told : mad ? (mad.comes ? 'Step aside' : bear ? 'Walk back slowly, or shoot' : mad === beast ? 'Shoot, or step aside when it comes' : 'Shoot again, or step aside when it comes') : hint(near); el.note.hidden = !say || (scoped && !mad); if (say) put('note', say)
    },
  }
  const mid = (h) => { let x = 0, z = 0, n = 0; for (const m of h.members) if (!m.hit) { x += m.at.x; z += m.at.z; n++ } return n ? { x: x / n, z: z / n } : null }
  function closest() { let best = null; for (const h of run.herds.list) { const at = h.kind !== 'wolf' && mid(h); if (!at) continue; const d = Math.hypot(at.x - run.man.x, at.z - run.man.z); if (!best || d < best.d) best = { h, d, a: Math.atan2(at.x - run.man.x, at.z - run.man.z) } } return best }
  /** What to do next, for the first hunts. */
  function hint(near) {
    const { man } = run, p = presses(ctx.input.device); const can = run.can(), it = can === 'skin' ? null : run.may(), touch = ctx.input.device === 'touch'
    // Two ways to go on with an animal, and what each of them brings.
    if (can === 'hang') return `${p.use}: lay your ${man.hides.length > 1 ? 'hides' : 'hide'} down in the camp`; if (can === 'skin' && !man.beside) return `${p.use}: go on with the hide`
    if (it && !run.rests && (!man.beside || man.beside.t - man.beside.at > 1.6)) { const how = hideOf(it), hide = `its ${['torn', 'good', 'perfect'][how]} hide, light, ${Math.round(PAY.hide[how] * 100)}% more`; if (can === 'take') return touch ? `Go to your ${nameOf(it)}, or take its hide with Skin` : `${p.use}: go to your ${nameOf(it)}. Hold ${p.use}: take its hide`; return `${touch ? 'Lift' : p.use}: carry it to the camp, ${Math.round(PAY.home * 100)}% more. ${touch ? 'Skin' : `Hold ${p.use}`}: ${hide}` }
    if (can === 'home') return `${p.use}: lay it down in the camp`; if (can === 'lift' && !man.beside && !run.rests) return `${p.use}: lift your ${nameOf(run.near ?? {})}`
    if (run.rests > 2) return `Carry it to the camp, or rest here to end the hunt: ${Math.ceil(RESTS - run.rests)}`; if (man.beside && can === 'lift' && man.beside.t - man.beside.at > 1.6) return `${p.use}: ${man.beside.m.kind === 'fox' ? 'pick it up' : 'take it on your shoulders'}`; if (can === 'take') return `${p.use}: go to your ${nameOf(run.near ?? {})}`; if (man.load && man.load.worth?.worth && run.time - since < 7) return `Bring it to the camp for ${Math.round(PAY.home * 100)}% more points. ${p.use} lays it down`; if (man.load) return ''; if (man.edge) return 'The hunting ground ends here'; if (settings.hunts > 1 || man.beside) return ''
    if (run.time < 9) return p.walk; if (run.time < 17) return 'The signs above show where animals are'; if (!near || near.h.runs > 0) return ''
    if (man.up > 0.5) return p.shoot; if (near.d < 48 && near.h.alarm < 0.6) return `${p.aim} to aim`; if (near.d < 80 && !man.crouched) return `${p.low} to crouch. Go slowly, keep trunks between you`; return ''
  }
  return me
}
