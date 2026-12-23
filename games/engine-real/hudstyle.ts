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
.cg-load div{width:38px;height:38px;background:none;border:2px solid rgba(255,255,255,.22);border-top-color:#e9e7e0;animation-timing-function:linear}.cg-load div:after{display:none}
.cg-hud .cg-panel{background:none;border-radius:0;text-shadow:0 1px 2px rgba(0,0,0,.75),0 0 10px rgba(0,0,0,.35)}
.cg-hud .cg-pts{text-align:right}.cg-hud .cg-pts .num{font-size:25px;font-weight:500}
.cg-hp svg{display:none}.cg-hp .num{font-size:23px;font-weight:500;min-width:36px}
.cg-hud .cg-bar{height:4px;border-radius:0;background:rgba(0,0,0,.45)}.cg-hud .cg-bar i,.cg-hud .cg-bar u{border-radius:0}.cg-hud .cg-life{--c:#e4e2da!important}
.cg-ammo .num{font-size:39px;font-weight:500;letter-spacing:0}.cg-ammo .num+.num{font-size:19px}
.cg-slots div{border-radius:2px;font-weight:500;letter-spacing:.03em}.cg-slots div.on{box-shadow:inset 0 -2px 0 #e4e2da}
.cg-wave{font-size:15px;font-weight:500;letter-spacing:.05em;text-transform:uppercase}
.cg-cross b{box-shadow:0 0 2px rgba(0,0,0,.6);background:rgba(255,255,255,.86);border-radius:0}.cg-cross b:nth-child(1){width:2px;height:2px;left:-1px;top:-1px;border-radius:0}
.cg-cross b:nth-child(2),.cg-cross b:nth-child(3){width:2px;left:-1px}.cg-cross b:nth-child(4),.cg-cross b:nth-child(5){height:2px;top:-1px}
.cg-hit b{width:1.6px;left:-.8px;height:8px;top:-4px;border-radius:0;box-shadow:0 0 2px rgba(0,0,0,.75)}.cg-hit b:nth-child(1){transform:rotate(45deg) translateY(-10px)}.cg-hit b:nth-child(2){transform:rotate(135deg) translateY(-10px)}.cg-hit b:nth-child(3){transform:rotate(225deg) translateY(-10px)}.cg-hit b:nth-child(4){transform:rotate(315deg) translateY(-10px)}
.cg-banner b{font-size:clamp(24px,4.6vmin,42px);letter-spacing:.07em;font-weight:500;text-transform:uppercase}.cg-banner span{font-size:16px;font-weight:500}
.cg-map{border-radius:3px;box-shadow:none}
.cg .cg-pad{background:rgba(14,15,14,.34);color:#f1efe8;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.38);text-shadow:0 1px 2px rgba(0,0,0,.6);border-radius:50%}.cg .cg-pad.on{background:rgba(255,255,255,.3)}.cg .cg-pad.big{background:rgba(14,15,14,.34);color:#fff;box-shadow:inset 0 0 0 2px var(--a)}
.cg-stick{background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.35)}.cg-stick i{background:rgba(255,255,255,.55);box-shadow:none}
`
let there = false
export function hudStyle() {
  if (there || typeof document === 'undefined') return
  there = true
  const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s)
}
