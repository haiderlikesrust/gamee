import { clamp, THREE } from '@ploot/engine'
import { presses } from './controls.js'

// What stands on the picture during a race: place and lap, times, the others, the map, speed, height and power, the lamps, names over planes.
// Points stand below the place, and what a stretch has just paid stands beside them for a moment.
// Words change a few times a second, needles and names once a picture.

const CSS = `
.rl{position:absolute;inset:0;font-size:clamp(12px,1.85vmin,25px);color:#fff;font-weight:650;line-height:1.1;font-variant-numeric:tabular-nums;--x:max(24px,calc((100vw - 238vh)/2));--y:22px;text-shadow:0 1px 3px rgba(0,0,0,.45),0 0 14px rgba(0,0,0,.25)}
.rl>*{position:absolute}.rl [hidden]{display:none!important}
.rl-tl{left:calc(var(--x) + env(safe-area-inset-left));top:calc(var(--y) + env(safe-area-inset-top));display:grid;gap:.7em}
.rl-place{display:flex;align-items:flex-end;gap:1.1em}.rl-place div{display:grid;gap:.15em}.rl-place small{font-size:.92em;font-weight:600;opacity:.85}.rl-place b{font-size:3.3em;line-height:.86;font-weight:800;letter-spacing:-.03em}.rl-place i{font-style:normal;font-size:1.35em;font-weight:700;opacity:.82;margin-left:.12em;letter-spacing:0}
.rl-list{display:grid;gap:2px;font-size:1em;font-weight:600;width:15.5em;text-shadow:none}.rl-list div{display:grid;grid-template-columns:1.5em .28em 1fr auto;gap:.55em;align-items:center;background:rgba(15,17,22,.52);padding:.33em .7em .33em .45em}.rl-list div:first-child{border-radius:.5em .5em 0 0}.rl-list div:last-child{border-radius:0 0 .5em .5em}.rl-list em{font-style:normal;text-align:right;opacity:.9}.rl-list u{height:1.05em;border-radius:2px;background:var(--c)}.rl-list span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-list s{text-decoration:none;opacity:.86}.rl-list .me{background:#ffcf4a;color:#17191f;font-weight:750}
.rl-tc{left:50%;top:calc(var(--y) + env(safe-area-inset-top));transform:translateX(-50%);display:grid;justify-items:center;gap:.25em;text-align:center}.rl-time{font-size:2em;font-weight:750}.rl-tc p{margin:0;font-size:1em;font-weight:600;opacity:.92;white-space:nowrap;color:#fff}
.rl-lamps{left:50%;top:calc(var(--y) + env(safe-area-inset-top));transform:translateX(-50%);display:flex;gap:.7em;padding:.75em .95em;border-radius:1.4em;background:rgba(12,13,16,.78);transition:opacity .35s}.rl-lamps i{width:2.5em;height:2.5em;border-radius:50%;background:#2c1412;box-shadow:inset 0 0 0 2px #0006}.rl-lamps i.on{background:radial-gradient(circle at 45% 40%,#ff8a70,#f2261c 55%,#b8130d);box-shadow:0 0 1.4em #ff3a24b0}.rl-lamps.go i{background:radial-gradient(circle at 45% 40%,#a8ffb4,#2fd158 55%,#1b9a3d);box-shadow:0 0 1.4em #2fd158a0}
.rl-map{right:calc(var(--x) + env(safe-area-inset-right));top:calc(var(--y) + env(safe-area-inset-top));width:11.5em;height:11.5em}
.rl-br{right:calc(var(--x) + env(safe-area-inset-right));bottom:calc(var(--y) + env(safe-area-inset-bottom));display:grid;justify-items:end;gap:.55em}.rl-speed{display:flex;align-items:flex-end;gap:.85em}.rl-speed b{font-size:4.7em;line-height:.78;font-weight:800;letter-spacing:-.035em;min-width:1.72em;text-align:right}.rl-speed small{display:block;font-size:1em;font-weight:600;opacity:.88}.rl-speed div{display:grid;justify-items:center;gap:.25em}.rl-high{display:flex;align-items:baseline;gap:.35em;margin-right:.6em}.rl-gear{font-size:2.3em;line-height:.95;font-weight:800;min-width:1.7em;text-align:right}
.rl.free .rl-tl,.rl.free .rl-tc,.rl.free .rl-lamps{display:none}
.rl-revs{width:17.5em;height:.72em;display:flex;gap:.18em}.rl-revs i{flex:1;background:rgba(255,255,255,.24);border-radius:1px;transform:skewX(-14deg)}.rl-revs i.on{background:#fff}.rl-revs i.hot.on{background:#ffcf4a}.rl-revs i.top.on{background:#ff4a36}.rl-revs.flash i.on{background:#ff4a36}
.rl-note{left:50%;top:33%;transform:translateX(-50%);font-size:1.75em;font-weight:750;padding:.4em .85em;border-radius:.6em;background:#c62a1c;text-shadow:none;white-space:nowrap}
.rl-note.soft{background:rgba(15,17,22,.72);font-size:1.5em;font-weight:680;top:auto;bottom:12%}
.rl-go{left:50%;top:44%;transform:translate(-50%,-50%);font-size:clamp(96px,23vmin,230px);font-weight:850;line-height:1;letter-spacing:-.04em;color:#fff;text-shadow:0 6px 34px rgba(0,0,0,.5),0 2px 4px rgba(0,0,0,.45);opacity:0;pointer-events:none}.rl-dark{inset:0;background:#08090c;opacity:0;pointer-events:none}.rl-dark b{position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);font-size:2em;font-weight:700;text-shadow:none}
.rl-late{left:50%;top:calc(var(--y) + 5.6em);transform:translateX(-50%);font-weight:700;background:rgba(15,17,22,.6);padding:.35em .8em;border-radius:.5em;white-space:nowrap}
.rl-tag{left:0;top:0;font-size:.95em;font-weight:650;white-space:nowrap;will-change:transform;opacity:0;padding-bottom:.35em;border-bottom:2px solid var(--c)}
.rl-near{display:none}
.rl-level{display:flex;gap:4px;padding:4px;border-radius:16px;background:var(--sunk)}.cg .rl-level button{flex:1;min-height:42px;border-radius:12px;background:transparent;padding:0 8px}.cg .rl-level button[aria-pressed=true]{background:var(--ink);color:var(--inv)}
.cg.touch .rl{--x:14px;--y:12px;font-size:clamp(12px,3.2vmin,15px)}.cg.touch .rl-tl{left:calc(68px + env(safe-area-inset-left))}.cg.touch .rl-list{display:none}.cg.touch .rl-near{display:grid;gap:.2em;font-weight:600}
.cg.touch .rl-place b{font-size:2.6em}.cg.touch .rl-map{width:92px;height:92px}.cg.touch .rl-br{right:auto;left:50%;transform:translateX(-50%);bottom:calc(14px + env(safe-area-inset-bottom));justify-items:center}.cg.touch .rl-speed b{font-size:3.1em}.cg.touch .rl-speed small{font-size:.9em}.cg.touch .rl-gear{font-size:1.7em}.cg.touch .rl-revs{width:11em;height:.55em}
@media (max-aspect-ratio:1/1){.cg.touch .rl-lamps{top:calc(118px + env(safe-area-inset-top))}.cg.touch .rl-br{bottom:calc(208px + env(safe-area-inset-bottom))}.cg.touch .rl-tc{top:calc(118px + env(safe-area-inset-top))}.rl-list{width:12.5em}.cg.touch .rl-late{top:calc(12em + env(safe-area-inset-top))}}
/* Upright and short: the speed over the plane, not on it. */
@media (max-aspect-ratio:1/1) and (max-height:740px){.cg.touch .rl-br{bottom:auto;top:calc(150px + env(safe-area-inset-top))}.cg.touch .rl-speed b{font-size:2.5em}}
/* Little height: the name of the game needs the place where the coins stand. */
@media (max-height:440px){.cg.touch:has(>.cg-title) .cg-top .cg-pill{display:none}}
.cg-hud.under .rl-tag,.cg-hud.under .rl-note,.cg-hud.under .rl-lamps{visibility:hidden}
.cg-hud .cg-pts{display:none!important}
.rl-pts{display:flex;align-items:baseline;gap:.5em;font-weight:700}.rl-pts b{font-size:1.5em;font-weight:800;letter-spacing:-.02em}.rl-pts small{font-size:.92em;font-weight:600;opacity:.85}.rl-pts em{font-style:normal;font-size:1.05em;font-weight:750;color:#ffcf4a;background:rgba(18,20,24,.62);border-radius:6px;padding:1px 7px;opacity:0;white-space:nowrap}
/* This game sells nothing yet, so there is no shop to open. */
.cg-screen [data-a="shop"]{display:none!important}
.rl-table{display:grid;gap:3px;width:100%;font-variant-numeric:tabular-nums;font-size:16px;font-weight:600;text-align:left}.rl-table div{display:grid;grid-template-columns:28px 5px minmax(0,1fr) auto;gap:11px;align-items:center;padding:7px 14px 7px 10px;border-radius:9px;background:var(--sunk)}.rl-table div.me{background:var(--a);color:var(--ai)}.rl-table u{height:18px;border-radius:2px;background:var(--c)}.rl-table em{font-style:normal;text-align:right}.rl-table span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-table s{text-decoration:none}
/* Points and eight places have to fit without scrolling. */
.cg .cg-score.rl-sum{font-size:clamp(40px,7.5vmin,64px)}
@media (max-height:760px){.rl-table div{padding:4px 12px 4px 9px;font-size:14.5px}.cg .cg-score.rl-sum{font-size:38px}}
.rl-best{margin:0;font-size:15.5px}
`
export const clock = (t) => { const c = Math.max(0, Math.round(t * 100)); return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}` }
export const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']
const gap = (s) => (s >= 60 ? `+${clock(s).slice(0, -3)}` : `+${s.toFixed(1)}`)
const P = new THREE.Vector3(), SEGMENTS = 22, TAGS = 3

export function createHud(ctx, scene) {
  const { hud } = ctx, home = hud.root.querySelector('.cg-hud'), style = document.createElement('style'); style.textContent = CSS; document.head.append(style)
  const root = document.createElement('div'); root.className = 'rl'; root.hidden = true
  root.innerHTML = `<div class="rl-tl"><div class="rl-place"><div><small>Place</small><span><b data-e="place"></b><i data-e="of"></i></span></div><div><small>Lap</small><span><b data-e="lap"></b><i data-e="laps"></i></span></div></div><div class="rl-pts" data-e="pts" hidden><small>${esc(ctx.manifest.scoring.label)}</small><b data-e="sum"></b><em data-e="got"></em></div><div class="rl-list" data-e="list"></div><div class="rl-near" data-e="near"></div></div>
<div class="rl-tc"><div class="rl-time" data-e="time"></div><p data-e="last"></p></div><div class="rl-lamps" data-e="lamps" hidden>${'<i></i>'.repeat(5)}</div><canvas class="rl-map" data-e="map"></canvas>
<div class="rl-br"><div class="rl-revs" data-e="revs">${Array.from({ length: SEGMENTS }, (_, i) => `<i class="${i > SEGMENTS - 4 ? 'top' : i > SEGMENTS - 9 ? 'hot' : ''}"></i>`).join('')}</div><div class="rl-speed"><span class="rl-high"><span class="rl-gear" data-e="gear"></span><small>m high</small></span><b data-e="speed"></b><small>km/h</small></div></div>
<div class="rl-note" data-e="note" hidden></div><div class="rl-go" data-e="go"></div><div class="rl-dark" data-e="dark"><b data-e="word"></b></div><div class="rl-late" data-e="late" hidden></div>`
  const tags = Array.from({ length: TAGS }, () => { const e = document.createElement('div'); e.className = 'rl-tag'; root.append(e); return { e, who: null, a: 0 } }); home.append(root)
  const el = {}; for (const e of root.querySelectorAll('[data-e]')) el[e.dataset.e] = e
  const said = {}, put = (k, v) => { if (said[k] !== v) { said[k] = v; el[k].textContent = v } }, segs = [...el.revs.children], lampsIn = [...el.lamps.children]
  let race = null, paint = null, paid = 0, news = 0, slow = 0, edge = 0, foot = 0, mapT = 0, lit = -1, lamps = -1, gone = 0, big = 0, long = 1, hint = '', black = -1, told = '', telling = 0
  // Asked for in every picture, sizes make the browser lay the whole page out again each time. So they are read only when one has changed.
  let W = 0, H = 0; const map = chart(el.map, scene.course), sizes = new ResizeObserver(() => { W = root.clientWidth; H = root.clientHeight; map.wide(el.map.clientWidth); const box = el.list.getBoundingClientRect(), top = root.getBoundingClientRect(); edge = box.right - top.left; foot = box.bottom - top.top }); for (const e of [root, el.map, el.list, el.list.parentElement]) sizes.observe(e)

  const api = {
    root,
    /** paint(entry): its colour. */
    begin(r, colour) { race = r; root.classList.toggle('free', !!r.free); paint = colour; paid = news = 0; el.pts.hidden = true; el.got.style.opacity = '0'; slow = mapT = 0; lamps = -1; gone = 0; root.hidden = false; for (const k in said) delete said[k]; el.lamps.hidden = true; el.lamps.style.opacity = '1'; el.note.hidden = true; big = 0; el.go.style.opacity = '0'; hint = ''; for (const t of tags) { t.who = null; t.a = 0; t.e.style.opacity = '0' } },
    end() { root.hidden = true },
    /** One word in the middle, that everybody sees. */
    shout(text, seconds) { el.go.textContent = text; big = long = seconds },
    /** Points that were paid just now, and for what in a word or two. Nothing is shown in a race that pays none. */
    points(got, why = '') { if (!(got > 0)) return; paid += got; news = 2.6; el.pts.hidden = false; put('sum', Math.round(paid).toLocaleString('en-US')); put('got', `+${Math.round(got).toLocaleString('en-US')}${why ? ` ${why}` : ''}`) },
    /** One line below the middle for so many seconds. */
    say(text, seconds) { told = text; telling = seconds },
    /** What to press, or nothing. */
    hint(text) { hint = text },
    /** Once a picture, after the camera stands. */
    frame(dt, camera, cars) {
      if (!race) return; const me = race.own ?? race.order()[0]; if (!me) return; const c = me.craft
      if (big > 0) { big = Math.max(0, big - dt); const u = 1 - big / long; el.go.style.opacity = clamp(Math.min(u * 14, (big / long) * 3.2)).toFixed(2); el.go.style.transform = `translate(-50%,-50%) scale(${(1.16 - 0.16 * clamp(u * 7)).toFixed(3)})` }
      if (telling > 0) telling -= dt
      if (news > 0) { news = Math.max(0, news - dt); el.got.style.opacity = clamp(Math.min((2.6 - news) * 8, news * 3)).toFixed(2) }
      const b = Math.round(race.dark * 100); if (b !== black) { black = b; el.dark.style.opacity = String(b / 100) }
      clocks(me); const v = Math.round(c.velocity.length() * 3.6); if ((slow -= dt) <= 0) { slow = 0.1; words(me) }
      put('speed', String(v)); put('gear', String(Math.max(0, Math.round(c.fly.height - (c.wheels ? 1.1 : 0))))); put('word', race.free ? 'Back in the air' : 'Back to the course')
      const n = Math.round(clamp(c.weak > 0 ? 0.2 : c.fly.work) * SEGMENTS); if (n !== lit) { lit = n; segs.forEach((e, i) => e.classList.toggle('on', i < n)) } el.revs.classList.toggle('flash', c.weak > 0)
      if (race.lights !== lamps) { const was = lamps; lamps = race.lights; lampsIn.forEach((e, i) => e.classList.toggle('on', i < lamps)); el.time.style.visibility = race.t < 0.9 ? 'hidden' : ''; if (race.state === 'lights' || race.state === 'grid') { el.lamps.hidden = false; el.lamps.classList.remove('go') } else if (was > 0) { el.lamps.classList.add('go'); gone = 0.9 } }
      if (gone > 0 && (gone -= dt) < 0.4) { el.lamps.style.opacity = '0'; if (gone <= 0) { el.lamps.hidden = true; el.time.style.visibility = '' } }
      if ((mapT -= dt) <= 0) { mapT = 1 / 30; map.draw(race, paint) }
      names(dt, camera, cars, me)
    },
  }
  /** Hundredths run with every picture. */
  function clocks(me) { put('time', clock(me.time || Math.max(0, race.t - me.since))) }
  function words(me) {
    const list = race.order(), done = !!me.time
    put('place', String(me.place)); put('of', `/${list.length}`); put('lap', String(me.lap)); put('laps', `/${race.laps}`)
    put('last', done ? 'Total time' : me.last ? `Last ${clock(me.last)}${me.laps.length > 1 ? `, best ${clock(me.best)}` : ''}` : '')
    const back = presses(ctx.input.device).back, say = done ? '' : race.wrong ? `Wrong way, ${back}` : race.soon ? `Back to the course in a second, or ${back}` : telling > 0 ? told : hint; el.note.hidden = !say; el.note.classList.toggle('soft', !race.wrong); if (say) put('note', say); const left = race.left; el.late.hidden = left === null || left === undefined || done; if (!el.late.hidden) put('late', `${Math.ceil(left)} seconds left`)
    if (ctx.input.touch) { const i = list.indexOf(me), a = list[i - 1], b = list[i + 1]; put('near', race.t < 2 ? '' : a ? `${a.name} ${me.gap.toFixed(1)} s ahead` : b ? `${b.name} ${b.gap.toFixed(1)} s behind` : ''); return }
    let html = ''; for (const e of shown(list, me)) { const say = race.t < 1 ? '' : e.time ? clock(e.time) : e === me ? '' : e.place < me.place ? `-${apart(e, me, list).toFixed(1)}` : gap(apart(me, e, list)); html += `<div class="${e === me ? 'me' : ''}" style="--c:${paint(e)}"><s>${e.place}</s><u></u><span>${esc(e.name)}</span><em>${say}</em></div>` }
    if (said.html !== html) { said.html = html; el.list.innerHTML = html }
  }
  /** Where the window is low the list is short: the first one, and who is beside the player. */
  function shown(list, me) {
    if (H >= 840 || list.length < 5) return list
    const from = clamp(list.indexOf(me) - 1, 0, list.length - 3), near = list.slice(from, from + 3); if (from) near.unshift(list[0]); else near.push(list[3]); return near
  }
  /** Seconds between two planes, added up from one to the next. */
  function apart(a, b, list) { let s = 0; for (let i = list.indexOf(a) + 1; i <= list.indexOf(b); i++) s += list[i].gap || 0; return s }
  /** Names stand over the nearest planes in front, where they are drawn. */
  function names(dt, camera, cars, me) {
    const near = cars.on.filter((c) => !c.own && c.craft && c.far < 420 && c.far > 22).sort((a, b) => a.far - b.far), wanted = []
    for (const c of near) { if (wanted.length === TAGS) break; P.copy(c.hero.object.position); P.y += 3.4; P.project(camera); if (P.z > 1 || Math.abs(P.x) > 0.94 || Math.abs(P.y) > 0.8) continue; const x = ((P.x + 1) / 2) * W; if (wanted.some((w) => Math.abs(w[1] - x) < Math.max(128, W * 0.09)) || (x < edge + 70 && ((1 - P.y) / 2) * H < foot + 30)) continue; wanted.push([c, x, ((1 - P.y) / 2) * H]) }
    for (const t of tags) if (t.who && !wanted.some((w) => w[0] === t.who)) { t.a = Math.max(0, t.a - dt * 6); if (!t.a) t.who = null }
    for (const w of wanted) { let t = tags.find((q) => q.who === w[0]); if (!t) { t = tags.find((q) => !q.who); if (!t) continue; t.who = w[0]; const e = race.cars.find((q) => q.craft === w[0].craft); t.e.textContent = e?.name ?? ''; t.e.style.setProperty('--c', e ? paint(e) : '#fff'); t.w = t.e.offsetWidth; t.h = t.e.offsetHeight } t.a = Math.min(1, t.a + dt * 5); t.e.style.transform = `translate(${(w[1] - t.w / 2).toFixed(1)}px,${(w[2] - t.h).toFixed(1)}px)` }
    for (const t of tags) t.e.style.opacity = t.who ? (t.a * clamp((430 - t.who.far) / 60, 0, 1) * 0.95).toFixed(2) : '0'; void me
  }
  return api
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** The whole lap from above, north up. The course is drawn once, the dots go over it. */
function chart(canvas, course) {
  const { xs, zs, count } = course; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < count; i++) { x0 = Math.min(x0, xs[i]); x1 = Math.max(x1, xs[i]); z0 = Math.min(z0, zs[i]); z1 = Math.max(z1, zs[i]) }
  const back = document.createElement('canvas'), g = canvas.getContext('2d'), b = back.getContext('2d'); let size = 0, wide = 0, k = 1, X = (v) => v, Z = X
  const fit = () => {
    const n = Math.round(wide * Math.min(2, devicePixelRatio || 1)); if (!n || n === size) return size > 0; size = canvas.width = canvas.height = back.width = back.height = n
    const pad = n * 0.07; k = (n - 2 * pad) / Math.max(x1 - x0, z1 - z0); const ox = (n - (x1 - x0) * k) / 2, oz = (n - (z1 - z0) * k) / 2; X = (x) => ox + (x - x0) * k; Z = (z) => oz + (z - z0) * k
    b.lineJoin = 'round'; b.beginPath(); for (let i = 0; i < count; i += 4) b[i ? 'lineTo' : 'moveTo'](X(xs[i]), Z(zs[i])); b.closePath(); b.strokeStyle = 'rgba(12,14,18,.5)'; b.lineWidth = n * 0.07; b.stroke(); b.strokeStyle = 'rgba(255,255,255,.8)'; b.lineWidth = n * 0.012; b.stroke(); for (const g of course.gates) for (const s of [1, -1]) { b.beginPath(); b.arc(X(g.at.x + Math.cos(g.yaw) * g.half * s), Z(g.at.z - Math.sin(g.yaw) * g.half * s), n * 0.013, 0, 7); b.fillStyle = s > 0 ? '#f0563c' : '#ffcf4a'; b.fill() }
    const y = course.yaws[0], l = n * 0.035; b.beginPath(); b.moveTo(X(xs[0]) + Math.cos(y) * l, Z(zs[0]) - Math.sin(y) * l); b.lineTo(X(xs[0]) - Math.cos(y) * l, Z(zs[0]) + Math.sin(y) * l); b.lineWidth = n * 0.02; b.strokeStyle = '#ffcf4a'; b.stroke(); return true
  }
  const dot = (e, r, c) => { const p = e.craft.model.object.position; g.beginPath(); g.arc(clamp(X(p.x), r, size - r), clamp(Z(p.z), r, size - r), r, 0, 7); g.fillStyle = c; g.fill(); g.lineWidth = size * 0.009; g.strokeStyle = 'rgba(12,14,18,.85)'; g.stroke() }
  return { wide(n) { wide = n }, draw(race, paint) { if (!fit()) return; g.clearRect(0, 0, size, size); g.drawImage(back, 0, 0); for (const e of race.order()) if (!e.me) dot(e, size * 0.026, paint(e)); if (race.own) dot(race.own, size * 0.04, paint(race.own)) } }
}

/** After the race the card of the engine shows who came when, and its button says what it does. */
export function resultPage(ctx, rowsOf) {
  const screen = ctx.hud.root.querySelector('.cg-screen'); if (!screen || typeof MutationObserver === 'undefined') return
  new MutationObserver(() => {
    if (screen.getAttribute('aria-label') !== 'Run finished' && !screen.querySelector('.cg-score')) return
    const card = screen.querySelector('.cg-card'), data = rowsOf(); if (!card || card.dataset.race || !card.querySelector('.cg-score') || !data) return
    card.dataset.race = '1'; const top = card.querySelector('.cg-score'), more = top.nextElementSibling; card.querySelector('.cg-facts')?.remove()
    const t = document.createElement('div'); t.className = 'rl-table'; t.innerHTML = data.rows.map((r) => `<div class="${r.me ? 'me' : ''}" style="--c:${r.color}"><s>${r.place}</s><u></u><span>${esc(r.name)}</span><em>${r.time === null ? 'Not home' : r.place === 1 ? clock(r.time) : gap(r.behind)}</em></div>`).join(''); // What was earned stands first, in the words of every other game, and the places below it.
    if (ctx.run.score > 0) { top.classList.add('rl-sum'); (more ?? top).after(t) } else { more?.remove(); top.replaceWith(t) }
    if (data.best) { const p = document.createElement('p'); p.className = 'rl-best'; p.textContent = `Your best lap ${clock(data.best)}`; t.after(p) }
    const go = card.querySelector('.go'); if (go) { const text = [...go.childNodes].reverse().find((n) => n.nodeType === 3 && n.textContent.trim()); if (text) text.textContent = 'Race again'; else go.textContent = 'Race again' }
  }).observe(screen, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label'] })
}
