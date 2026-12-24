// Menus and displays of a realistic game: narrow letters, square corners, dark
// glass, thin marks. Only looks change, every element keeps its place and use.

const FACE = 'Bahnschrift,"DIN Alternate","Roboto Condensed","Arial Narrow","Segoe UI",sans-serif'
const CSS = /* css */ `
.cg{--ink:#e9e7e0;--ink2:#b7b5ac;--ink3:#8f8e86;--panel:rgba(16,17,16,.9);--chip:rgba(16,17,16,.6);--sunk:rgba(255,255,255,.075);--sunk2:rgba(255,255,255,.15);--bad:#e0705c;--good:#a9c08a;--shadow:none;--inv:#17191f!important;font-family:"Segoe UI Variable Text","Segoe UI",-apple-system,system-ui,sans-serif}
.cg h1,.cg h2,.cg .num,.cg button,.cg-big,.cg kbd,.cg-pill,.cg-tag,.cg-banner,.cg-wave,.cg-slots,.cg-hud small{font-family:${FACE};font-stretch:condensed}
.cg h1,.cg h2{text-transform:uppercase;letter-spacing:.02em;font-weight:600}
.cg button{border-radius:2px;font-weight:600;letter-spacing:.03em}.cg button.go{border-radius:2px;text-transform:uppercase}
.cg button.icon,.cg kbd,.cg-pill,.cg-tag,.cg-note,.cg-facts div,.cg-item,.cg-item i,.cg-item button,.cg-toasts div,.cg-barname{border-radius:2px}
.cg-card{border-radius:3px;backdrop-filter:blur(12px)}
.cg-load{background:#15171a;gap:16px}.cg .cg-load p{font:500 15px ${FACE};letter-spacing:.05em;color:#b7b5ac}.cg-load i{width:200px;height:2px;border-radius:0;background:rgba(255,255,255,.14)}.cg-load i:after{background:#e9e7e0}
.cg-load div{width:38px;height:38px;background:none;border:2px solid rgba(255,255,255,.22);border-top-color:#e9e7e0;animation-timing-function:linear}.cg-load div:after{display:none}
.cg-hud .cg-panel{background:none;border-radius:0;text-shadow:0 1px 2px rgba(0,0,0,.75),0 0 10px rgba(0,0,0,.35)}
.cg-hud small{color:#dcdad2;text-shadow:0 0 2px rgba(0,0,0,.9),0 0 8px rgba(0,0,0,.6)}.cg-hud .cg-pts{text-align:right}.cg-hud .cg-pts .num{font-size:25px;font-weight:500}
/* A bright sky behind white letters: the top of the picture gets a breath of shade, as under a visor. */
.cg-hud:before{content:"";position:absolute;inset:0 0 auto 0;height:132px;background:linear-gradient(rgba(8,9,10,.46),rgba(8,9,10,.2) 55%,rgba(8,9,10,0));pointer-events:none}
.cg-hud:after{content:"";position:absolute;inset:auto 0 0 0;height:150px;z-index:-1;background:linear-gradient(to top,rgba(8,9,10,.5),rgba(8,9,10,.22) 55%,rgba(8,9,10,0));pointer-events:none}
.cg-hud .cg-low{animation:none}.cg-hud .cg-low .num{color:#ff6a55}.cg-hud .cg-low .cg-life{--c:#f0503c!important}
/* Where a shot came from: a thin sickle around the middle, not a red cloud. sickle() draws it. */
.cg-hurt i{width:230px;height:46px;left:-115px;top:-23px;border-radius:0;background-size:100% 100%}
/* Signs in the world are small and flat, and step back while he looks through the sights. */
.cg-marks{opacity:calc(1 - var(--aim,0)*.82)}.cg-marks div{font:600 13px ${FACE};letter-spacing:.03em;gap:6px;text-shadow:0 0 2px rgba(0,0,0,.9),0 1px 5px rgba(0,0,0,.7)}.cg-marks div:not(.badge)>i{width:9px;height:9px;border-radius:0;background:none;box-shadow:inset 0 0 0 2px var(--c,var(--a)),0 0 3px rgba(0,0,0,.8)}
.cg-hp svg{display:none}.cg-hp .num{font-size:23px;font-weight:500;min-width:36px}
.cg-hud .cg-bar{height:4px;border-radius:0;background:rgba(0,0,0,.45)}.cg-hud .cg-bar i,.cg-hud .cg-bar u{border-radius:0}.cg-hud .cg-life{--c:#e4e2da!important}
.cg-ammo .num{font-size:39px;font-weight:500;letter-spacing:0}.cg-ammo .num+.num{font-size:19px}
.cg-slots div{border-radius:2px;font-weight:500;letter-spacing:.03em}.cg-slots div.on{box-shadow:inset 0 -2px 0 #e4e2da}
/* The names of the guns would lie on the gun itself. They come up when it changes and go again, the keys stay the same. */
@keyframes cg-gone{to{opacity:0}}.cg-slots div{animation:cg-gone .7s 3.2s forwards}
.cg-wave{font-size:18px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;padding:6px 14px;white-space:nowrap}.cg-hud .cg-wave .cg-bar{height:3px}
/* The page puts its own small button at the top centre, 96 by 32 pixels. */
@media (min-width:641px){.cg-tc{top:calc(max(var(--e),40px) + env(safe-area-inset-top))}}
.cg .cg-combo{background:none;color:var(--a);border-radius:0;padding:0 0 6px;font-size:27px;font-weight:500;font-family:${FACE};text-shadow:0 0 2px rgba(0,0,0,.95),0 1px 7px rgba(0,0,0,.8);min-width:52px;text-align:right}.cg .cg-combo i{height:3px;transform-origin:right}
.cg .cg-card:has(.cg-score) div:has(>.cg-score)>p:first-child{font:500 25px/1.15 ${FACE}!important;letter-spacing:.04em;text-transform:uppercase;color:#f1efe8}.cg .cg-card:has(.cg-score) .cg-facts:has(>:nth-child(4):last-child){grid-template-columns:1fr 1fr}
@media (max-height:520px){.cg .cg-card:has(.cg-score) div:has(>.cg-score)>p:first-child{font-size:18px!important}.cg .cg-card:has(.cg-score) .cg-facts:has(>:nth-child(4):last-child){grid-template-columns:repeat(4,1fr)}}
.cg .cg-toasts div{background:rgba(16,17,16,.72);color:#e9e7e0;box-shadow:inset 3px 0 0 #b7b5ac;font-weight:500;padding:9px 16px}.cg .cg-toasts div.good{background:rgba(16,17,16,.72);box-shadow:inset 3px 0 0 var(--a)}.cg .cg-toasts div.bad{background:rgba(16,17,16,.72);box-shadow:inset 3px 0 0 var(--bad)}
.cg-cross b{box-shadow:0 0 2px rgba(0,0,0,.6);background:rgba(255,255,255,.86);border-radius:0}.cg-cross b:nth-child(1){width:2px;height:2px;left:-1px;top:-1px;border-radius:0}
.cg-cross b:nth-child(2),.cg-cross b:nth-child(3){width:2px;left:-1px}.cg-cross b:nth-child(4),.cg-cross b:nth-child(5){height:2px;top:-1px}
.cg-hit b{width:1.6px;left:-.8px;height:8px;top:-4px;border-radius:0;box-shadow:0 0 2px rgba(0,0,0,.75)}.cg-hit b:nth-child(1){transform:rotate(45deg) translateY(-10px)}.cg-hit b:nth-child(2){transform:rotate(135deg) translateY(-10px)}.cg-hit b:nth-child(3){transform:rotate(225deg) translateY(-10px)}.cg-hit b:nth-child(4){transform:rotate(315deg) translateY(-10px)}
.cg-banner b{font-size:clamp(24px,4.6vmin,42px);letter-spacing:.07em;font-weight:500;text-transform:uppercase}.cg-banner span{font-size:16px;font-weight:500}.cg-banner{text-shadow:0 0 3px rgba(0,0,0,.75),0 2px 14px rgba(0,0,0,.7);padding:16px 0 18px;background:radial-gradient(closest-side,rgba(8,9,10,.5),rgba(8,9,10,.24) 55%,rgba(8,9,10,0));width:min(640px,92vw)}
.cg-prompt{background:rgba(16,17,16,.66);border-radius:2px;box-shadow:none;font-size:15px;font-weight:500;padding:6px 12px 6px 6px}
.cg-map{border-radius:3px;box-shadow:none}
.cg .cg-pad{background:rgba(14,15,14,.34);color:#f1efe8;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.38);text-shadow:0 1px 2px rgba(0,0,0,.6);border-radius:50%}.cg .cg-pad.on{background:rgba(255,255,255,.3)}.cg .cg-pad.big{background:rgba(14,15,14,.34);color:#fff;box-shadow:inset 0 0 0 2px var(--a)}
.cg-stick{background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.35)}.cg-stick i{background:rgba(255,255,255,.55);box-shadow:none}
`
/** The red sickle as a picture. A gradient with a mask made the browser build slow shaders in the middle of a fight, a picture needs none. */
function sickle() {
  const W = 460, H = 92, c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return ''
  const d = g.createImageData(W, H), ramp = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)))
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const r = Math.hypot((x + 0.5) / 2 - 115, (y + 0.5) / 2 - 152) / 150, w = (x + 0.5) / W, i = (y * W + x) * 4
    d.data[i] = 226; d.data[i + 1] = 44; d.data[i + 2] = 30
    d.data[i + 3] = 250 * ramp(r, 0.865, 0.93) ** 1.6 * (1 - ramp(r, 0.93, 0.99)) * ramp(w, 0.06, 0.32) * (1 - ramp(w, 0.68, 0.94))
  }
  g.putImageData(d, 0, 0)
  return `.cg-hurt i{background-image:url(${c.toDataURL()})}`
}
let there = false
export function hudStyle() {
  if (there || typeof document === 'undefined') return
  there = true
  const s = document.createElement('style'); s.textContent = CSS + sickle(); document.head.appendChild(s)
}

/** What a fight puts on the screen for the first time: text, shadows, masks, bars. */
const TEXT = 'Take the yard 0123456789', FILL: Record<string, string> = {
  '.cg-marks': `<div style="transform:translate3d(300px,200px,0)"><i></i><span>24 m</span><u class="cg-bar"><i></i></u></div>`, '.cg-boss span': TEXT, '.cg-wave span': TEXT, '.cg-combo span': 'x2.5', '.cg-lives': '+1',
  '.cg-more': '+1 life', '.cg-am small': 'Carbine', '.cg-slots': '<div class="on"><kbd>1</kbd>Carbine</div><div><kbd>2</kbd>Shotgun</div>', '.cg-prompt': `<kbd>E</kbd>${TEXT}`, '.cg-stats': '<div class="cg-panel"><small>Grenades</small><div class="num">3</div></div>', '.cg-banner b': TEXT, '.cg-banner span': TEXT,
}
/**
 * The browser draws letters, shadows and masks with small shaders of its own and builds each one when it turns up for the first time. The graphics card can do
 * nothing else meanwhile: the first shot that hit the player held the whole game for an eighth of a second. So the display is drawn once while the game loads, too faint to see.
 */
export function warmHud(root: HTMLElement) {
  const hud = root.querySelector('.cg-hud'), toasts = root.querySelector('.cg-toasts')
  if (!hud || !toasts) return
  const box = document.createElement('div'), twin = hud.cloneNode(true) as HTMLElement, notes = toasts.cloneNode(false) as HTMLElement
  box.ariaHidden = 'true'; box.style.cssText = 'position:absolute;inset:0;z-index:99;opacity:.012;pointer-events:none;contain:strict'
  for (const [k, v] of Object.entries(FILL)) { const e = twin.querySelector(k); if (e) e.innerHTML = v }
  for (const e of twin.querySelectorAll<HTMLElement>('[hidden]')) if (!e.matches('canvas,.cg-practice,.cg-lock')) e.hidden = false
  twin.classList.add('on'); notes.innerHTML = `<div>${TEXT}</div><div class="good">${TEXT}</div><div class="bad">${TEXT}</div>`; notes.removeAttribute('aria-live')
  twin.querySelectorAll<HTMLElement>('.cg-hurt i').forEach((e, i) => { e.style.cssText = `opacity:${1 - i * 0.3};transform:rotate(${0.7 + i * 1.9}rad) translateY(-160px)` })
  twin.querySelectorAll<HTMLElement>('.cg-nums b').forEach((e, i) => { e.textContent = String(100 + i); e.style.cssText = `opacity:.8;transform:translate3d(${80 + i * 40}px,120px,0) scale(1.2)` })
  for (const k of ['.cg-hit', '.cg-banner']) { const e = twin.querySelector<HTMLElement>(k); if (e) e.style.opacity = '.9' }
  box.append(twin, notes); root.append(box)
  // Ten pictures and half a second are enough to have everything on the screen once.
  let n = 0; const from = performance.now(), wait = () => { if (++n > 10 && performance.now() - from > 500) box.remove(); else requestAnimationFrame(wait) }
  requestAnimationFrame(wait)
}
